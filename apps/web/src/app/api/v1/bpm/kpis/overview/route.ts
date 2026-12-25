import { db } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/bpm/kpis/overview — every active KPI with its process and its
// latest measurement
//
// [OP-373] The rollup the /bpm/kpis page announced as "Coming Soon".
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "process_owner", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const rows = (await db.execute(sql`
    SELECT d.id, d.name, d.metric_type, d.unit, d.target_value,
           d.threshold_green, d.threshold_yellow, d.measurement_period,
           p.id AS process_id, p.name AS process_name,
           m.actual_value, m.status, m.period_start, m.period_end,
           (SELECT count(*)::int FROM process_kpi_measurement c
             WHERE c.kpi_definition_id = d.id) AS measurements
      FROM process_kpi_definition d
      JOIN process p ON p.id = d.process_id AND p.deleted_at IS NULL
      LEFT JOIN LATERAL (
        SELECT actual_value, status, period_start, period_end
          FROM process_kpi_measurement x
         WHERE x.kpi_definition_id = d.id
         ORDER BY x.period_end DESC, x.measured_at DESC
         LIMIT 1
      ) m ON true
     WHERE d.org_id = ${ctx.orgId} AND d.is_active = true
     ORDER BY CASE m.status WHEN 'red' THEN 0 WHEN 'yellow' THEN 1
                            WHEN 'green' THEN 2 ELSE 3 END,
              p.name, d.name
  `)) as unknown as Array<Record<string, unknown>>;

  const num = (v: unknown) =>
    v === null || v === undefined ? null : Number(v);

  return Response.json({
    data: rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      metricType: String(r.metric_type),
      unit: String(r.unit),
      targetValue: num(r.target_value),
      thresholdGreen: num(r.threshold_green),
      thresholdYellow: num(r.threshold_yellow),
      measurementPeriod: String(r.measurement_period),
      processId: String(r.process_id),
      processName: String(r.process_name),
      latest:
        r.status === null || r.status === undefined
          ? null
          : {
              actualValue: num(r.actual_value),
              status: String(r.status),
              periodStart: String(r.period_start).slice(0, 10),
              periodEnd: String(r.period_end).slice(0, 10),
            },
      measurements: Number(r.measurements),
    })),
  });
});
