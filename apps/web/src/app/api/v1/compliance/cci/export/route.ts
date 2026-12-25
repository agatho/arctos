import { db, complianceCultureSnapshot } from "@grc/db";
import { eq, and, isNull, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { getTopImprovementAreas, CCI_FACTOR_KEYS } from "@grc/shared";
import type { CCIFactorScores, CCIRawMetrics, CCIFactorKey } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/compliance/cci/export — the latest organisation-wide CCI
// snapshot as a JSON report (factors, raw metrics, top improvement areas).
//
// [OP-367] This route was called `export-pdf` with the comment "returns JSON
// summary for now"; the page saved its answer as a .json file. The name now
// says what it returns.
export const POST = withErrorHandler(async function POST(_req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "auditor");
  if (ctx instanceof Response) return ctx;

  // Get latest org-wide snapshot
  const [latest] = await db
    .select()
    .from(complianceCultureSnapshot)
    .where(
      and(
        eq(complianceCultureSnapshot.orgId, ctx.orgId),
        isNull(complianceCultureSnapshot.orgEntityId),
      ),
    )
    .orderBy(desc(complianceCultureSnapshot.period))
    .limit(1);

  if (!latest) {
    return Response.json(
      { error: "No CCI data available for export" },
      { status: 404 },
    );
  }

  const factorScores = latest.factorScores as CCIFactorScores;
  const rawMetrics = latest.rawMetrics as CCIRawMetrics;
  const improvementAreas = getTopImprovementAreas(factorScores, 3);

  const factorLabels: Record<CCIFactorKey, string> = {
    task_compliance: "Task Compliance",
    policy_ack_rate: "Policy Acknowledgment Rate",
    training_completion: "Training Completion",
    incident_response_time: "Incident Response Time",
    audit_finding_closure: "Audit Finding Closure",
    self_assessment_participation: "Self-Assessment Participation",
  };

  const exportData = {
    title: "Compliance Culture Index Report",
    period: latest.period,
    generatedAt: new Date().toISOString(),
    overallScore: Number(latest.overallScore),
    trend: latest.trend,
    factors: CCI_FACTOR_KEYS.map((key) => ({
      name: factorLabels[key],
      score: factorScores[key] ?? 0,
      rawMetric: rawMetrics[key] ?? { total: 0, successful: 0 },
    })),
    topImprovementAreas: improvementAreas.map((area) => ({
      name: factorLabels[area.key],
      score: area.score,
    })),
  };

  return Response.json({ data: exportData });
});
