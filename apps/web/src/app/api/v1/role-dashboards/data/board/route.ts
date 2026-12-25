import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { boardDashboardQuerySchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/role-dashboards/data/board — Board Dashboard (simplified)
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const url = new URL(req.url);
  const query = boardDashboardQuerySchema.parse(
    Object.fromEntries(url.searchParams),
  );

  // Top 5 risks in plain language
  // [OP-462] `risk` has no risk_level column; the level is derived from the
  // inherent score with the bands of riskScoreLevel (@grc/shared).
  const topRisks = await db.execute(sql`
    SELECT id, title, description, status,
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
    LIMIT 5
  `);

  // Maturity radar data
  const maturityData = await db.execute(sql`
    SELECT module_key, current_level, target_level
    FROM maturity_model WHERE org_id = ${ctx.orgId}
  `);

  // Overall compliance posture
  const [complianceSummary] = await db.execute(sql`
    SELECT
      count(*)::int as total_controls,
      count(*) FILTER (WHERE status = 'effective')::int as compliant,
      ROUND(
        100.0 * count(*) FILTER (WHERE status = 'effective') / NULLIF(count(*), 0),
        1
      ) as compliance_pct
    FROM control WHERE org_id = ${ctx.orgId}
  `);

  return Response.json({
    data: {
      topRisks,
      maturityRadar: maturityData,
      compliancePosture: complianceSummary,
      language: query.language,
      simplified: query.simplified,
      generatedAt: new Date().toISOString(),
    },
  });
});
