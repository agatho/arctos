import { db, control, currentControlMaturity } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, sql, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/isms/maturity/gap-analysis — controls with gap > 0
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  // [OP-345] Latest maturity per control. This used to read every run,
  // order by gap and keep the FIRST row per control -- the largest gap, not
  // the latest one -- and it filtered gap > 0 before deduplicating, so a
  // control closed in the newest run still showed its old gap.
  const cm = currentControlMaturity(ctx.orgId);
  const deduplicated = await db
    .select({
      controlId: cm.controlId,
      controlTitle: control.title,
      department: control.department,
      currentMaturity: cm.currentMaturity,
      targetMaturity: cm.targetMaturity,
      gap: sql<number>`(${cm.targetMaturity} - ${cm.currentMaturity})`,
      assessedAt: cm.assessedAt,
    })
    .from(cm)
    .innerJoin(control, eq(cm.controlId, control.id))
    .where(sql`${cm.targetMaturity} - ${cm.currentMaturity} > 0`)
    .orderBy(desc(sql`${cm.targetMaturity} - ${cm.currentMaturity}`));

  // Aggregate stats
  const allLatest = await db
    .select({
      avgCurrent: sql<number>`round(avg(${cm.currentMaturity})::numeric, 1)`,
      avgTarget: sql<number>`round(avg(${cm.targetMaturity})::numeric, 1)`,
      totalControls: sql<number>`count(distinct ${cm.controlId})::int`,
    })
    .from(cm);

  const stats = allLatest[0];
  const avgGap = Number(
    ((stats?.avgTarget ?? 0) - (stats?.avgCurrent ?? 0)).toFixed(1),
  );

  return Response.json({
    data: deduplicated,
    stats: {
      avgCurrent: stats?.avgCurrent ?? 0,
      avgTarget: stats?.avgTarget ?? 0,
      avgGap,
      totalControls: stats?.totalControls ?? 0,
    },
  });
});
