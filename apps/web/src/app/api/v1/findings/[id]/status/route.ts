import { db, finding, workItem, notification } from "@grc/db";
import {
  findingStatusTransitionSchema,
  VALID_FINDING_TRANSITIONS,
} from "@grc/shared";
import { eq, and, isNull } from "drizzle-orm";
import { requireModule, getRolesInOrg } from "@grc/auth";
import { withAuth, withAuditContext } from "@/lib/api";
import { emitEntityStatusChanged } from "@/lib/entity-events";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// Map finding status to work item status
const FINDING_TO_WORK_ITEM_STATUS: Record<string, string> = {
  identified: "draft",
  in_remediation: "in_treatment",
  remediated: "in_review",
  verified: "in_approval",
  accepted: "management_approved",
  closed: "completed",
};

// PUT /api/v1/findings/:id/status — Status transition
//
// #RBAC-AUDIT-FIX: role list aligned with POST /findings. process_owner
// and ciso could raise a finding but couldn't transition it through
// remediation. Adding them here closes the workflow asymmetry the
// post-Wave-25 RBAC audit flagged.
const INDEPENDENT_TARGETS = new Set(["verified", "accepted", "closed"]);
const INDEPENDENT_ROLES = new Set(["admin", "risk_manager", "auditor", "ciso"]);

export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "auditor",
    "control_owner",
    "process_owner",
    "ciso",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const [existing] = await db
    .select()
    .from(finding)
    .where(
      and(
        eq(finding.id, id),
        eq(finding.orgId, ctx.orgId),
        isNull(finding.deletedAt),
      ),
    );

  if (!existing) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const body = findingStatusTransitionSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const targetStatus = body.data.status;
  const currentStatus = existing.status;

  // Validate transition
  const allowed = VALID_FINDING_TRANSITIONS[currentStatus];
  if (!allowed || !allowed.includes(targetStatus)) {
    return Response.json(
      {
        error: `Invalid transition from '${currentStatus}' to '${targetStatus}'. Allowed: ${(allowed ?? []).join(", ")}`,
      },
      { status: 422 },
    );
  }

  // [OP-513] Verifying a remediation, accepting the risk of a finding and
  // closing it are second- or third-line decisions. The first line (control
  // and process owners) remediates; it verified, accepted and closed its own
  // findings because the role list above admits it for every transition.
  if (
    INDEPENDENT_TARGETS.has(targetStatus) &&
    !getRolesInOrg(ctx.session, ctx.orgId).some((r) => INDEPENDENT_ROLES.has(r))
  ) {
    return Response.json(
      {
        error: `Moving a finding to '${targetStatus}' needs a second- or third-line role`,
        code: "finding_needs_independent_role",
        detailCode: "finding_needs_independent_role",
      },
      { status: 403 },
    );
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const updateValues: Record<string, unknown> = {
      status: targetStatus,
      updatedBy: ctx.userId,
      updatedAt: new Date(),
    };

    // Set timestamps for specific transitions
    if (targetStatus === "remediated") {
      updateValues.remediatedAt = new Date();
    }
    if (targetStatus === "verified") {
      updateValues.verifiedAt = new Date();
      updateValues.verifiedBy = ctx.userId;
    }

    const [row] = await tx
      .update(finding)
      .set(updateValues)
      .where(
        and(
          eq(finding.id, id),
          eq(finding.orgId, ctx.orgId),
          isNull(finding.deletedAt),
        ),
      )
      .returning();

    // Sync work item status
    if (existing.workItemId) {
      const wiStatus = FINDING_TO_WORK_ITEM_STATUS[targetStatus];
      if (wiStatus) {
        await tx
          .update(workItem)
          .set({
            status: wiStatus as typeof workItem.$inferSelect.status,
            updatedBy: ctx.userId,
            updatedAt: new Date(),
            ...(targetStatus === "closed"
              ? { completedAt: new Date(), completedBy: ctx.userId }
              : {}),
          })
          .where(eq(workItem.id, existing.workItemId));
      }
    }

    // Notify owner
    if (existing.ownerId && existing.ownerId !== ctx.userId) {
      await tx.insert(notification).values({
        userId: existing.ownerId,
        orgId: ctx.orgId,
        type: "status_change",
        entityType: "finding",
        entityId: id,
        title: `Finding status changed: ${existing.title}`,
        message: `Status changed from '${currentStatus}' to '${targetStatus}'.`,
        channel: "both",
        templateKey: "finding_status_changed",
        templateData: {
          findingId: id,
          findingTitle: existing.title,
          fromStatus: currentStatus,
          toStatus: targetStatus,
          // [OP-448] Resolved in the reader's language (app and mail).
          bodyKey: "finding_status_changed",
          bodyParams: {
            findingTitle: existing.title,
            fromStatus: currentStatus,
            toStatus: targetStatus,
          },
        },
        createdBy: ctx.userId,
      });
    }

    return row;
  });

  if (!updated) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  // Webhook fan-out (best-effort, after commit — never fails the request)
  emitEntityStatusChanged({
    orgId: ctx.orgId,
    entityType: "finding",
    entityId: id,
    userId: ctx.userId,
    oldStatus: currentStatus,
    newStatus: targetStatus,
    data: { title: existing.title },
  });

  return Response.json({ data: updated });
});
