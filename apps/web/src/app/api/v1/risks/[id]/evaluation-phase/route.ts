import { db, riskEvaluationLog } from "@grc/db";
import { phaseTransitionSchema, validatePhaseTransition } from "@grc/shared";
import { requireModule, getRolesInOrg } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// PATCH /api/v1/risks/:id/evaluation-phase — Transition evaluation phase
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "control_owner",
    "process_owner",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id: riskId } = await params;
  const body = phaseTransitionSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // Fetch current risk with extended fields via raw SQL
  const result = await db.execute(
    sql`SELECT id, owner_id, risk_category, inherent_likelihood, inherent_impact,
               residual_likelihood, residual_impact,
               COALESCE(evaluation_phase, 'assignment') as evaluation_phase
        FROM risk
        WHERE id = ${riskId} AND org_id = ${ctx.orgId} AND deleted_at IS NULL
        LIMIT 1`,
  );

  const currentRisk = result[0];
  if (!currentRisk) {
    return Response.json({ error: "Risk not found" }, { status: 404 });
  }

  const currentPhase = String(currentRisk.evaluation_phase ?? "assignment");
  // [OP-513] All roles in THIS organisation. roles[0] was the first role
  // across every organisation: a risk_manager elsewhere could approve here,
  // a risk_manager here whose first row was another role could not.
  const userRoles = getRolesInOrg(ctx.session, ctx.orgId);

  // Validate transition
  const riskData: Record<string, unknown> = {
    owner_id: currentRisk.owner_id,
    risk_category: currentRisk.risk_category,
    inherent_likelihood: currentRisk.inherent_likelihood,
    inherent_impact: currentRisk.inherent_impact,
    residual_likelihood: currentRisk.residual_likelihood,
    residual_impact: currentRisk.residual_impact,
  };

  const validation = validatePhaseTransition(
    currentPhase,
    body.data.newPhase,
    riskData,
    userRoles,
  );

  if (!validation.valid) {
    return Response.json(
      {
        error: "Phase transition not allowed",
        detailCode: "invalid_transition",
        missingFields: validation.missingFields,
      },
      { status: 422 },
    );
  }

  // Execute transition
  const updated = await withAuditContext(ctx, async (tx) => {
    // Update risk phase via raw SQL (column added by migration 843)
    await tx.execute(
      sql`UPDATE risk SET evaluation_phase = ${body.data.newPhase}::evaluation_phase,
                          updated_at = NOW(), updated_by = ${ctx.userId}
          WHERE id = ${riskId} AND org_id = ${ctx.orgId}`,
    );

    // Log the transition
    await tx.insert(riskEvaluationLog).values({
      riskId,
      orgId: ctx.orgId,
      oldPhase: currentPhase,
      newPhase: body.data.newPhase,
      transitionedBy: ctx.userId,
      justification: body.data.justification ?? null,
    });

    return { id: riskId, evaluationPhase: body.data.newPhase };
  });

  return Response.json({ data: updated });
});
