import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { cfoDashboardQuerySchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

/** Days per `timeRange`, as in the auditor view. */
const TIME_RANGE_DAYS: Record<"month" | "quarter" | "year", number> = {
  month: 30,
  quarter: 90,
  year: 365,
};

// GET /api/v1/role-dashboards/data/cfo — CFO Dashboard data
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const url = new URL(req.url);
  const query = cfoDashboardQuerySchema.parse(
    Object.fromEntries(url.searchParams),
  );

  // Financial risk exposure from FAIR simulations
  const [financialExposure] = await db.execute(sql`
    SELECT
      count(*)::int as simulations,
      COALESCE(sum(ale_p50::numeric), 0) as total_expected_loss_p50,
      COALESCE(sum(ale_p95::numeric), 0) as total_var_p95,
      COALESCE(avg(ale_mean::numeric), 0) as avg_expected_loss
    FROM fair_simulation_result
    WHERE org_id = ${ctx.orgId} AND status = 'completed'
  `);

  // Open findings count (audit effort proxy).
  //
  // [OP-176] `timeRange` was validated and dropped. It now bounds the flow
  // figures, the findings raised in the window (`total_findings`,
  // `critical_findings`); `open_findings` is a stock figure and stays
  // unbounded. Without `timeRange` all findings count, as before.
  const raised = query.timeRange
    ? sql`created_at > now() - make_interval(days => ${TIME_RANGE_DAYS[query.timeRange]})`
    : sql`true`;
  const [findingsSummary] = await db.execute(sql`
    SELECT
      count(*) FILTER (WHERE ${raised})::int as total_findings,
      count(*) FILTER (WHERE status IN ('identified','in_remediation'))::int as open_findings,
      count(*) FILTER (WHERE ${raised} AND severity IN ('major_nonconformity','significant_nonconformity'))::int as critical_findings
    FROM finding WHERE org_id = ${ctx.orgId}
  `);

  return Response.json({
    data: {
      financialExposure,
      auditEffort: findingsSummary,
      timeRange: query.timeRange ?? null,
      generatedAt: new Date().toISOString(),
    },
  });
});
