// TPRM Overhaul: cross-module aggregation per vendor.

import { db, vendor } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, sql } from "drizzle-orm";
import { withAuth, withReadContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-076] Row shape named from the
// SELECT list instead of `any`.
type CrossModuleRow = Record<string, unknown>;

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const m = await requireModule("tprm", ctx.orgId, req.method);
  if (m) return m;

  const { id } = await params;
  const [v] = await db
    .select()
    .from(vendor)
    .where(
      and(
        eq(vendor.id, id),
        eq(vendor.orgId, ctx.orgId),
        isNull(vendor.deletedAt),
      ),
    );
  if (!v) return Response.json({ error: "Vendor not found" }, { status: 404 });

  // [OP-462] Real column names: contract_sla_measurement.sla_id; contract
  // effective_date, expiration_date, total_value and currency, returned under
  // the start_date/end_date/value_amount/value_currency names of the response.
  const data = await withReadContext(ctx, async (tx) => {
    const [stats] = (await tx.execute(sql`
      SELECT
        (SELECT COUNT(*) FROM contract WHERE vendor_id = ${id} AND deleted_at IS NULL)::int AS contract_total,
        (SELECT COUNT(*) FROM contract WHERE vendor_id = ${id} AND status = 'active' AND deleted_at IS NULL)::int AS contract_active,
        (SELECT COUNT(*) FROM vendor_due_diligence WHERE vendor_id = ${id})::int AS dd_total,
        (SELECT COUNT(*) FROM lksg_assessment WHERE vendor_id = ${id})::int AS lksg_total,
        (SELECT COUNT(*) FROM vendor_sub_processor WHERE vendor_id = ${id})::int AS sub_processor_count,
        (SELECT COUNT(*) FROM contract_sla_measurement m
           JOIN contract_sla s ON s.id = m.sla_id
           JOIN contract c ON c.id = s.contract_id
           WHERE c.vendor_id = ${id} AND m.is_breach = true)::int AS sla_breaches,
        (SELECT COUNT(*) FROM vendor_exit_plan WHERE vendor_id = ${id})::int AS exit_plans,
        0::int AS incidents
    `)) as unknown as CrossModuleRow[];

    const contracts = (await tx.execute(sql`
      SELECT id, title, status, contract_type,
             effective_date AS start_date, expiration_date AS end_date,
             total_value AS value_amount, currency AS value_currency
      FROM contract
      WHERE vendor_id = ${id} AND deleted_at IS NULL
      ORDER BY expiration_date DESC NULLS LAST
      LIMIT 25
    `)) as unknown as CrossModuleRow[];

    return { stats, contracts };
  });

  return Response.json({
    data: {
      vendorId: id,
      vendorName: v.name,
      designation: {
        doraCriticalIct: v.doraCriticalIct,
        lksgTier1: v.lksgTier1,
        designationRationale: v.designationRationale,
      },
      ...data,
      recentIncidents: [],
    },
  });
});
