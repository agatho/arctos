import { db, finding, findingSlaConfig } from "@grc/db";
import { eq, and, isNull, sql } from "drizzle-orm";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/findings/analytics/ttr — Time-to-Resolution by severity
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const m = await requireModule("ics", ctx.orgId, req.method);
  if (m) return m;

  // Average TTR in days per severity for resolved findings
  const rows = await db
    .select({
      severity: finding.severity,
      // [OP-462] ROUND(double precision, integer) does not exist; both
      // averages are cast to numeric first.
      avgDays: sql<number>`ROUND(AVG(
        EXTRACT(EPOCH FROM (COALESCE(${finding.updatedAt}, NOW()) - ${finding.createdAt})) / 86400
      )::numeric, 1)`.as("avg_days"),
      medianDays: sql<number>`ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (
        ORDER BY EXTRACT(EPOCH FROM (COALESCE(${finding.updatedAt}, NOW()) - ${finding.createdAt})) / 86400
      )::numeric, 1)`.as("median_days"),
      count: sql<number>`COUNT(*)`.as("count"),
    })
    .from(finding)
    .where(
      and(
        eq(finding.orgId, ctx.orgId),
        isNull(finding.deletedAt),
        sql`${finding.status} IN ('closed', 'verified')`,
      ),
    )
    .groupBy(finding.severity);

  // Also fetch SLA targets for reference lines
  const slaConfigs = await db
    .select({
      severity: findingSlaConfig.severity,
      slaDays: findingSlaConfig.slaDays,
    })
    .from(findingSlaConfig)
    .where(eq(findingSlaConfig.orgId, ctx.orgId));

  const slaMap: Record<string, number> = {};
  for (const s of slaConfigs) {
    slaMap[s.severity] = s.slaDays;
  }

  const data = rows.map((r) => ({
    severity: r.severity,
    avgDays: Number(r.avgDays),
    medianDays: Number(r.medianDays),
    count: Number(r.count),
    slaDays: slaMap[r.severity] ?? null,
  }));

  return Response.json({ data });
});
