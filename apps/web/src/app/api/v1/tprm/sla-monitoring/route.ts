import { db } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { TPRM_WRITE_ROLES } from "@/lib/tprm-vendor";

interface Row {
  id: string;
  vendor_id: string;
  vendor_name: string;
  metric_name: string;
  metric_type: string;
  target_value: string;
  unit: string;
  measurement_period: string;
  last_period_end: string | null;
  last_actual: string | null;
  last_met: boolean | null;
  last_breach_severity: string | null;
  measured_12m: number;
  breaches_12m: number;
}

// GET /api/v1/tprm/sla-monitoring
//
// [OP-377] Every active SLA definition of the organisation with its vendor,
// the latest measurement (by period end) and how many of the measurements
// of the last twelve months missed the target. Definitions with a breach in
// their latest measurement come first, then those never measured. The
// /tprm/sla-monitoring page was a placeholder and no view across vendors
// existed: SLA definitions and measurements could only be read one vendor
// or one definition at a time.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    ...TPRM_WRITE_ROLES,
    "process_owner",
    "contract_manager",
    "ciso",
    "auditor",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const rows = (await db.execute(sql`
    SELECT d.id, d.vendor_id, v.name AS vendor_name, d.metric_name, d.metric_type,
           d.target_value, d.unit, d.measurement_period,
           last.period_end::text AS last_period_end, last.actual_value AS last_actual,
           last.is_met AS last_met, last.breach_severity AS last_breach_severity,
           COALESCE(y.measured, 0)::int AS measured_12m,
           COALESCE(y.breaches, 0)::int AS breaches_12m
      FROM vendor_sla_definition d
      JOIN vendor v ON v.id = d.vendor_id AND v.deleted_at IS NULL
      LEFT JOIN LATERAL (
        SELECT m.period_end, m.actual_value, m.is_met, m.breach_severity
          FROM vendor_sla_measurement m
         WHERE m.sla_definition_id = d.id
         ORDER BY m.period_end DESC, m.measured_at DESC
         LIMIT 1
      ) last ON true
      LEFT JOIN LATERAL (
        SELECT count(*) AS measured, count(*) FILTER (WHERE NOT m.is_met) AS breaches
          FROM vendor_sla_measurement m
         WHERE m.sla_definition_id = d.id
           AND m.period_end >= current_date - interval '12 months'
      ) y ON true
     WHERE d.org_id = ${ctx.orgId} AND d.is_active
     ORDER BY (last.is_met IS FALSE) DESC, (last.period_end IS NULL) DESC,
              v.name, d.metric_name
  `)) as unknown as Row[];

  return Response.json({
    data: rows.map((r) => ({
      id: r.id,
      vendorId: r.vendor_id,
      vendorName: r.vendor_name,
      metricName: r.metric_name,
      metricType: r.metric_type,
      targetValue: Number(r.target_value),
      unit: r.unit,
      measurementPeriod: r.measurement_period,
      latest:
        r.last_period_end === null
          ? null
          : {
              periodEnd: r.last_period_end,
              actualValue: Number(r.last_actual),
              isMet: r.last_met,
              breachSeverity: r.last_breach_severity,
            },
      measured12m: r.measured_12m,
      breaches12m: r.breaches_12m,
    })),
  });
});
