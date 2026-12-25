import { db, evidenceRequest, notification } from "@grc/db";
import { requireModule } from "@grc/auth";
import { normalizeEvidenceRequestStatus } from "@grc/shared";
import { and, eq, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { catalogueNotification } from "@/lib/notification-text";
import { requireUuidParam } from "@/lib/param-validation";
import { hasOrgRole } from "@/lib/evidence-requests";

// [OP-472] POST /api/v1/evidence-requests/:id/remind — nudge the assignee of
// an unanswered request. Counted in `reminder_count` / `last_reminder`, and
// limited to one reminder per hour so the button cannot flood an inbox.

type IdCtx = { params: Promise<{ id: string }> };

const REMINDER_COOLDOWN_MS = 60 * 60 * 1000;

export const POST = withErrorHandler<IdCtx>(async function POST(
  req,
  { params },
) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "control_owner",
    "compliance_officer",
    "ciso",
  );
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
  if (existing.requestedBy !== ctx.userId && !hasOrgRole(ctx, "admin")) {
    return Response.json(
      {
        error: "Only the requester or an admin can send a reminder",
        detailCode: "not_record_owner",
      },
      { status: 403 },
    );
  }
  const status = normalizeEvidenceRequestStatus(existing.status);
  if (status !== "open" && status !== "rejected") {
    return Response.json(
      {
        error: `No reminder for a request in status '${status}'`,
        detailCode: "status_precondition",
      },
      { status: 422 },
    );
  }
  const now = new Date();
  if (
    existing.lastReminder &&
    now.getTime() - existing.lastReminder.getTime() < REMINDER_COOLDOWN_MS
  ) {
    return Response.json(
      {
        error: "A reminder was sent less than an hour ago",
        detailCode: "reminder_too_soon",
      },
      { status: 429 },
    );
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(evidenceRequest)
      .set({
        reminderCount: sql`coalesce(${evidenceRequest.reminderCount}, 0) + 1`,
        lastReminder: now,
      })
      .where(
        and(eq(evidenceRequest.id, id), eq(evidenceRequest.orgId, ctx.orgId)),
      )
      .returning();

    // [OP-497] Same catalogue entry for the stored text; no "Due: -".
    const text = existing.dueDate
      ? catalogueNotification("evidence_request_reminder", {
          requestTitle: existing.title,
          dueDate: existing.dueDate,
        })
      : catalogueNotification("evidence_request_reminder_undated", {
          requestTitle: existing.title,
        });
    await tx.insert(notification).values({
      userId: existing.requestedFrom,
      orgId: ctx.orgId,
      type: "deadline_approaching",
      entityType: "evidence_request",
      entityId: id,
      title: text.title,
      message: text.message,
      channel: "both",
      templateKey: "evidence_request_reminder",
      templateData: {
        evidenceRequestId: id,
        requestTitle: existing.title,
        dueDate: existing.dueDate,
        bodyKey: text.bodyKey,
        bodyParams: text.bodyParams,
      },
      createdBy: ctx.userId,
    });
    return row;
  });

  return Response.json({ data: updated });
});
