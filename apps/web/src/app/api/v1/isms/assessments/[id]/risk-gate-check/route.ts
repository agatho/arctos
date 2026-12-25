// GET /api/v1/isms/assessments/[id]/risk-gate-check
//
// Sprint 1.3 gate G3 check. Live stats per run:
//   - How many risk_scenario evals are in the run?
//   - How many have a decision != 'pending'?
//   - How many have a residual score?
//
// Returns the gate G3 blocker array.

import { db, assessmentRun, assessmentRiskEval } from "@grc/db";
import { requireModule } from "@grc/auth";
import { validateGate3RiskAssessment, type RiskEvalStats } from "@grc/shared";
import { and, eq, ne, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

export const GET = withErrorHandler(async function GET(
  _req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const [run] = await db
    .select()
    .from(assessmentRun)
    .where(and(eq(assessmentRun.id, id), eq(assessmentRun.orgId, ctx.orgId)));
  if (!run) {
    return Response.json(
      { error: "Assessment run not found" },
      { status: 404 },
    );
  }

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(assessmentRiskEval)
    .where(
      and(
        eq(assessmentRiskEval.assessmentRunId, id),
        eq(assessmentRiskEval.orgId, ctx.orgId),
      ),
    );

  const [{ decided }] = await db
    .select({ decided: sql<number>`count(*)::int` })
    .from(assessmentRiskEval)
    .where(
      and(
        eq(assessmentRiskEval.assessmentRunId, id),
        eq(assessmentRiskEval.orgId, ctx.orgId),
        ne(assessmentRiskEval.decision, "pending"),
      ),
    );

  const [{ scored }] = await db
    .select({ scored: sql<number>`count(*)::int` })
    .from(assessmentRiskEval)
    .where(
      and(
        eq(assessmentRiskEval.assessmentRunId, id),
        eq(assessmentRiskEval.orgId, ctx.orgId),
        sql`${assessmentRiskEval.residualLikelihood} IS NOT NULL`,
        sql`${assessmentRiskEval.residualImpact} IS NOT NULL`,
      ),
    );

  const stats: RiskEvalStats = {
    totalRiskEvals: total ?? 0,
    decided: decided ?? 0,
    scored: scored ?? 0,
  };

  const blockers = validateGate3RiskAssessment(stats);

  return Response.json({
    data: {
      assessmentRunId: run.id,
      stats,
      decisionCoverage:
        stats.totalRiskEvals > 0
          ? Math.round((stats.decided / stats.totalRiskEvals) * 100)
          : 0,
      scoreCoverage:
        stats.totalRiskEvals > 0
          ? Math.round((stats.scored / stats.totalRiskEvals) * 100)
          : 0,
      blockers,
      passed: blockers.filter((b) => b.severity === "error").length === 0,
    },
  });
});
