import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { cisoDashboardQuerySchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/role-dashboards/data/ciso — CISO Dashboard data
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const url = new URL(req.url);
  // [OP-176] `timeRange` was removed from the schema (strict): every figure
  // below is a stock figure, so a window would have nothing to bound.
  const query = cisoDashboardQuerySchema.parse(
    Object.fromEntries(url.searchParams),
  );

  // Aggregate risk posture, threat intel, top-10 risks
  const [riskSummary] = await db.execute(sql`
    SELECT
      count(*)::int as total_risks,
      count(*) FILTER (WHERE status NOT IN ('closed','accepted'))::int as open_risks,
      -- [OP-462] No risk_level column: critical = inherent score 20+, high =
      -- 9-19 (the "high" and "veryHigh" bands of riskScoreLevel).
      count(*) FILTER (WHERE risk_score_inherent >= 20)::int as critical_risks,
      count(*) FILTER (WHERE risk_score_inherent BETWEEN 9 AND 19)::int as high_risks
    FROM risk WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL
  `);

  // [OP-462] `risk` has no risk_level column; the level is derived from the
  // inherent score with the bands of riskScoreLevel (@grc/shared).
  const topRisks = await db.execute(sql`
    SELECT id, title, status, inherent_likelihood, inherent_impact,
      CASE
        WHEN risk_score_inherent IS NULL THEN NULL
        WHEN risk_score_inherent <= 4 THEN 'low'
        WHEN risk_score_inherent <= 8 THEN 'medium'
        WHEN risk_score_inherent <= 14 THEN 'high'
        WHEN risk_score_inherent <= 19 THEN 'veryHigh'
        ELSE 'critical'
      END AS risk_level
    FROM risk WHERE org_id = ${ctx.orgId} AND deleted_at IS NULL
    ORDER BY risk_score_inherent DESC NULLS LAST
    LIMIT ${query.topN}
  `);

  const [controlSummary] = await db.execute(sql`
    SELECT
      count(*)::int as total_controls,
      -- [OP-462] Effectiveness is control.status (there is no effectiveness
      -- column); the status enum has no "partially effective" value.
      count(*) FILTER (WHERE status = 'effective')::int as effective_controls,
      0::int as partial_controls,
      count(*) FILTER (WHERE status = 'ineffective')::int as ineffective_controls
    FROM control WHERE org_id = ${ctx.orgId}
  `);

  return Response.json({
    data: {
      riskPosture: riskSummary,
      topRisks,
      controlEffectiveness: controlSummary,
      generatedAt: new Date().toISOString(),
    },
  });
});
