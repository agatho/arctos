// PATCH /api/v1/risks/:id/acceptance/:acceptanceId/revoke
//
// Revoke a previously-recorded risk acceptance. The revoke flow does NOT
// run authority enforcement — the audit chain demands that revocations
// stay possible even if the matrix changes after acceptance. Anyone with
// risk-management write rights can revoke; the risk itself is moved back
// to status=identified so it re-enters the assessment lane.

import { db, risk, riskAcceptance } from "@grc/db";
import {
  revokeRiskAcceptanceSchema,
  validateRiskAcceptanceTransition,
  isRiskAcceptanceStatus,
} from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string; acceptanceId: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "ciso");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id: riskId, acceptanceId } = await params;

  const body = revokeRiskAcceptanceSchema.safeParse(
    await req.json().catch(() => ({})),
  );
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [existing] = await db
    .select()
    .from(riskAcceptance)
    .where(
      and(
        eq(riskAcceptance.id, acceptanceId),
        eq(riskAcceptance.riskId, riskId),
        eq(riskAcceptance.orgId, ctx.orgId),
      ),
    );

  if (!existing) {
    return Response.json(
      { error: "Acceptance record not found" },
      { status: 404 },
    );
  }

  if (existing.revokedAt) {
    return Response.json(
      { error: "Acceptance already revoked", revokedAt: existing.revokedAt },
      { status: 409 },
    );
  }

  // State-machine guard: only `active` acceptances can be revoked —
  // an expired acceptance is already void, revoking it would falsify
  // the audit trail.
  if (isRiskAcceptanceStatus(existing.status)) {
    const transition = validateRiskAcceptanceTransition({
      from: existing.status,
      to: "revoked",
    });
    if (!transition.ok) {
      return Response.json(
        {
          error: `Cannot revoke acceptance: ${transition.reason}`,
          detailCode: "status_precondition",
        },
        { status: 409 },
      );
    }
  }

  const result = await withAuditContext(
    ctx,
    async (tx) => {
      const [revoked] = await tx
        .update(riskAcceptance)
        .set({
          status: "revoked",
          revokedAt: new Date(),
          revokedBy: ctx.userId,
          revokeReason: body.data.reason,
          updatedAt: new Date(),
        })
        .where(eq(riskAcceptance.id, acceptanceId))
        .returning();

      // Pull the risk back into the assessment lane. Without this the
      // risk would stay in status=accepted even though there is no
      // active acceptance row — a contradictory state the rest of the
      // app would treat as still accepted.
      await tx
        .update(risk)
        .set({
          status: "identified",
          updatedBy: ctx.userId,
          updatedAt: new Date(),
        })
        .where(and(eq(risk.id, riskId), isNull(risk.deletedAt)));

      return revoked;
    },
    {
      actionDetail: `Revoked acceptance ${acceptanceId} for risk ${riskId}`,
      reason: body.data.reason,
    },
  );

  return Response.json({ data: result });
});
