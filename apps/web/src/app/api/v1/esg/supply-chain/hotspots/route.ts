import { db } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/esg/supply-chain/hotspots?year=YYYY
//
// [OP-372] The supply-chain emissions page rendered two hardcoded arrays
// ("Demo data — would come from API in production") as real tCO2e figures
// per region and category. This is that API, from the data the platform
// holds:
//
//   categories  Scope 3 emissions of the year per GHG Protocol category:
//               computed_co2e_tonnes of the activity data whose reporting
//               period lies in the year, of sources with scope 3
//   countries   supplier ESG risk per vendor country, from each vendor's
//               latest supplier ESG assessment
//
// Emissions are not attributed to suppliers or regions: activity data has no
// vendor, so the page does not claim a regional split it cannot know.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "esg_manager",
    "esg_contributor",
    "process_owner",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const yearParam = new URL(req.url).searchParams.get("year");
  const year =
    yearParam === null ? new Date().getFullYear() : Number(yearParam);
  if (!Number.isInteger(year) || year < 1990 || year > 2100) {
    return Response.json({ error: "Invalid year" }, { status: 422 });
  }
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;

  const categories = (await db.execute(sql`
    SELECT s.scope3_category AS category,
           round(sum(a.computed_co2e_tonnes)::numeric, 1) AS tonnes,
           count(DISTINCT s.id)::int AS sources
      FROM emission_activity_data a
      JOIN emission_source s ON s.id = a.source_id
     WHERE a.org_id = ${ctx.orgId}
       AND s.scope = 3
       AND a.reporting_period_start >= ${yearStart}::date
       AND a.reporting_period_end <= ${yearEnd}::date
       AND a.computed_co2e_tonnes IS NOT NULL
     GROUP BY s.scope3_category
     ORDER BY tonnes DESC
  `)) as unknown as Array<{
    category: number | null;
    tonnes: string;
    sources: number;
  }>;

  const countries = (await db.execute(sql`
    WITH latest AS (
      SELECT DISTINCT ON (e.vendor_id)
             e.vendor_id, e.overall_score, e.risk_classification
        FROM supplier_esg_assessment e
       WHERE e.org_id = ${ctx.orgId}
       ORDER BY e.vendor_id, e.assessment_date DESC, e.created_at DESC
    )
    SELECT coalesce(v.country, '') AS country,
           count(*)::int AS suppliers,
           round(avg(l.overall_score))::int AS avg_score,
           count(*) FILTER (WHERE l.risk_classification IN ('high', 'critical'))::int AS high_risk
      FROM latest l
      JOIN vendor v ON v.id = l.vendor_id AND v.deleted_at IS NULL
     GROUP BY coalesce(v.country, '')
     ORDER BY high_risk DESC, suppliers DESC
  `)) as unknown as Array<{
    country: string;
    suppliers: number;
    avg_score: number | null;
    high_risk: number;
  }>;

  const totalTonnes = categories.reduce((s, c) => s + Number(c.tonnes), 0);

  return Response.json({
    data: {
      year,
      totalScope3Tonnes: Math.round(totalTonnes * 10) / 10,
      categories: categories.map((c) => ({
        category: c.category,
        tonnes: Number(c.tonnes),
        sources: c.sources,
        sharePct: totalTonnes > 0 ? (Number(c.tonnes) / totalTonnes) * 100 : 0,
      })),
      countries: countries.map((c) => ({
        country: c.country || null,
        suppliers: c.suppliers,
        avgScore: c.avg_score,
        highRisk: c.high_risk,
      })),
    },
  });
});
