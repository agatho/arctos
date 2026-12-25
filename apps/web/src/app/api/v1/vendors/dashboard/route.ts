import { db, ddSession, vendor, vendorDueDiligence } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, count, sql, inArray, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/vendors/dashboard — Vendor TPRM KPIs
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const baseWhere = and(eq(vendor.orgId, ctx.orgId), isNull(vendor.deletedAt));

  const [
    [{ value: totalVendors }],
    tierDistribution,
    statusDistribution,
    [{ value: lksgRelevantCount }],
    overdueAssessments,
    pendingDD,
  ] = await Promise.all([
    // Total vendors
    db.select({ value: count() }).from(vendor).where(baseWhere),

    // By tier
    db
      .select({
        tier: vendor.tier,
        count: count(),
      })
      .from(vendor)
      .where(baseWhere)
      .groupBy(vendor.tier),

    // By status
    db
      .select({
        status: vendor.status,
        count: count(),
      })
      .from(vendor)
      .where(baseWhere)
      .groupBy(vendor.status),

    // LkSG relevant
    db
      .select({ value: count() })
      .from(vendor)
      .where(and(baseWhere, eq(vendor.isLksgRelevant, true))),

    // Overdue assessments (nextAssessmentDate < today)
    db
      .select({
        id: vendor.id,
        name: vendor.name,
        tier: vendor.tier,
        nextAssessmentDate: vendor.nextAssessmentDate,
      })
      .from(vendor)
      .where(
        and(baseWhere, sql`${vendor.nextAssessmentDate}::date < CURRENT_DATE`),
      )
      .limit(20),

    // Pending DD questionnaires
    db
      .select({
        id: vendorDueDiligence.id,
        vendorId: vendorDueDiligence.vendorId,
        vendorName: vendor.name,
        status: vendorDueDiligence.status,
        sentAt: vendorDueDiligence.sentAt,
      })
      .from(vendorDueDiligence)
      .innerJoin(vendor, eq(vendor.id, vendorDueDiligence.vendorId))
      .where(
        and(
          eq(vendorDueDiligence.orgId, ctx.orgId),
          sql`${vendorDueDiligence.status} IN ('pending', 'in_progress')`,
        ),
      )
      .orderBy(desc(vendorDueDiligence.sentAt))
      .limit(20),
  ]);

  // [OP-493] The due-diligence record stays 'pending' until the reviewer
  // accepts the submission, so its status alone says nothing about where the
  // questionnaire is. The latest portal session of each record does.
  const ddIds = pendingDD.map((d) => d.id);
  const sessions =
    ddIds.length > 0
      ? await db
          .select({
            id: ddSession.id,
            dueDiligenceId: ddSession.dueDiligenceId,
            status: ddSession.status,
            submittedAt: ddSession.submittedAt,
          })
          .from(ddSession)
          .where(
            and(
              eq(ddSession.orgId, ctx.orgId),
              inArray(ddSession.dueDiligenceId, ddIds),
            ),
          )
          .orderBy(desc(ddSession.createdAt))
      : [];
  const latestSession = new Map<string, (typeof sessions)[number]>();
  for (const s of sessions) {
    if (s.dueDiligenceId && !latestSession.has(s.dueDiligenceId)) {
      latestSession.set(s.dueDiligenceId, s);
    }
  }
  const pendingDueDiligence = pendingDD.map((d) => {
    const s = latestSession.get(d.id);
    return {
      ...d,
      sessionId: s?.id ?? null,
      sessionStatus: s?.status ?? null,
      submittedAt: s?.submittedAt ?? null,
    };
  });

  const byTier: Record<string, number> = {};
  for (const row of tierDistribution) {
    byTier[row.tier] = row.count;
  }

  const byStatus: Record<string, number> = {};
  for (const row of statusDistribution) {
    byStatus[row.status] = row.count;
  }

  return Response.json({
    data: {
      totalVendors,
      byTier,
      byStatus,
      lksgRelevantCount,
      overdueAssessments,
      pendingDueDiligence,
    },
  });
});
