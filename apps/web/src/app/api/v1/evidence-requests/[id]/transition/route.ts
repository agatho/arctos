import { db, evidenceRequest, evidence, notification } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  canTransitionEvidenceRequest,
  EVIDENCE_REQUEST_TRANSITIONS,
  evidenceRequestTransitionSchema,
  normalizeEvidenceRequestStatus,
} from "@grc/shared";
import { and, eq, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { catalogueNotification } from "@/lib/notification-text";
import { requireUuidParam } from "@/lib/param-validation";
import { hasOrgRole } from "@/lib/evidence-requests";

// [OP-472] POST /api/v1/evidence-requests/:id/transition
//
//   submitted          — the assignee answers (evidence and/or a note)
//   accepted, rejected — the requester (or an admin/auditor) reviews
//   cancelled          — the requester (or an admin) withdraws
//
// The transition table lives in @grc/shared (EVIDENCE_REQUEST_TRANSITIONS);
// who may take which step is decided here, against the stored row.

type IdCtx = { params: Promise<{ id: string }> };

export const POST = withErrorHandler<IdCtx>(async function POST(
  req,
  { params },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [existing] = await db
    .select()
    .from(evidenceRequest)
    .where(
      and(eq(evidenceRequest.id, id), eq(evidenceRequest.orgId, ctx.orgId)),
    );
  if (!existing) {
    return Response.json(
      { error: "Evidence request not found" },
      { status: 404 },
    );
  }

  const body = evidenceRequestTransitionSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const { status: target, responseNote, evidenceId } = body.data;
  const current = normalizeEvidenceRequestStatus(existing.status);

  if (!canTransitionEvidenceRequest(current, target)) {
    return Response.json(
      {
        error: `Invalid transition from '${current}' to '${target}'. Allowed: ${EVIDENCE_REQUEST_TRANSITIONS[current].join(", ") || "none"}`,
      },
      { status: 422 },
    );
  }

  const isRequester = existing.requestedBy === ctx.userId;
  const isAssignee = existing.requestedFrom === ctx.userId;
  const allowed =
    target === "submitted"
      ? isAssignee || hasOrgRole(ctx, "admin")
      : target === "cancelled"
        ? isRequester || hasOrgRole(ctx, "admin")
        : // accepted | rejected — the four-eyes step: never by the assignee
          !isAssignee && (isRequester || hasOrgRole(ctx, "admin", "auditor"));
  if (!allowed) {
    return Response.json(
      {
        error:
          target === "submitted"
            ? "Only the assignee can submit evidence for this request"
            : target === "cancelled"
              ? "Only the requester can cancel this request"
              : "Only the requester or an auditor other than the assignee can review this submission",
      },
      { status: 403 },
    );
  }

  if (evidenceId) {
    const [ev] = await db
      .select({ id: evidence.id })
      .from(evidence)
      .where(
        and(
          eq(evidence.id, evidenceId),
          eq(evidence.orgId, ctx.orgId),
          isNull(evidence.deletedAt),
        ),
      );
    if (!ev) {
      return Response.json(
        {
          error: "evidenceId does not refer to evidence of this organization",
          detailCode: "related_not_in_org",
        },
        { status: 422 },
      );
    }
  }

  const now = new Date();
  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [row] = await tx
        .update(evidenceRequest)
        .set({
          status: target,
          ...(target === "submitted"
            ? {
                respondedAt: now,
                responseNote: responseNote ?? null,
                ...(evidenceId ? { evidenceId } : {}),
              }
            : responseNote !== undefined
              ? { responseNote }
              : {}),
        })
        .where(
          and(eq(evidenceRequest.id, id), eq(evidenceRequest.orgId, ctx.orgId)),
        )
        .returning();

      // Tell the other side of the exchange.
      const recipient =
        target === "submitted" ? existing.requestedBy : existing.requestedFrom;
      if (recipient && recipient !== ctx.userId) {
        // [OP-497] The stored text comes from the catalogue entry the reader
        // sees (it was an English sentence naming the raw status).
        const text = catalogueNotification(
          target === "submitted"
            ? "evidence_request_submitted"
            : target === "accepted"
              ? "evidence_request_accepted"
              : target === "rejected"
                ? "evidence_request_rejected"
                : "evidence_request_cancelled",
          { requestTitle: existing.title, note: responseNote ?? "-" },
        );
        await tx.insert(notification).values({
          userId: recipient,
          orgId: ctx.orgId,
          type: target === "submitted" ? "approval_request" : "status_change",
          entityType: "evidence_request",
          entityId: id,
          title: text.title,
          message: text.message,
          channel: "both",
          templateKey:
            target === "submitted"
              ? "evidence_request_submitted"
              : target === "accepted"
                ? "evidence_request_accepted"
                : target === "rejected"
                  ? "evidence_request_rejected"
                  : "evidence_request_cancelled",
          templateData: {
            evidenceRequestId: id,
            requestTitle: existing.title,
            fromStatus: current,
            toStatus: target,
            bodyKey: text.bodyKey,
            bodyParams: text.bodyParams,
          },
          createdBy: ctx.userId,
        });
      }
      return row;
    },
    { actionDetail: `Evidence request ${current} -> ${target}` },
  );

  return Response.json({ data: updated });
});
