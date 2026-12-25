import { db, vendor, vendorExitPlan } from "@grc/db";
import { createExitPlanSchema, computeExitReadiness } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, desc, count } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  TPRM_WRITE_ROLES,
  vendorInOrg,
  vendorNotFound,
} from "@/lib/tprm-vendor";

// GET /api/v1/tprm/exit-plans?vendorId=...
export const GET = withErrorHandler(async function GET(req: Request) {
  // [OP-377] vendor_manager owns TPRM (role matrix) and was refused.
  const ctx = await withAuth(...TPRM_WRITE_ROLES, "ciso", "auditor");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const vendorId = url.searchParams.get("vendorId");
  const { page, limit, offset } = paginate(url.searchParams);
  const conditions = [eq(vendorExitPlan.orgId, ctx.orgId)];
  if (vendorId) conditions.push(eq(vendorExitPlan.vendorId, vendorId));

  // [OP-377] With the vendor's name, so an overview across vendors can be
  // shown; the total was the page length.
  const where = and(...conditions);
  const [found, [{ total }]] = await Promise.all([
    db
      .select({ plan: vendorExitPlan, vendorName: vendor.name })
      .from(vendorExitPlan)
      .innerJoin(vendor, eq(vendor.id, vendorExitPlan.vendorId))
      .where(where)
      .orderBy(desc(vendorExitPlan.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(vendorExitPlan).where(where),
  ]);
  const rows = found.map((r) => ({ ...r.plan, vendorName: r.vendorName }));
  return paginatedResponse(rows, total, page, limit);
});
// POST /api/v1/tprm/exit-plans?vendorId=...
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...TPRM_WRITE_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const vendorId = url.searchParams.get("vendorId");
  if (!vendorId)
    return Response.json({ error: "vendorId required" }, { status: 400 });

  const body = createExitPlanSchema.safeParse(await req.json());
  if (!body.success)
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );

  if (!(await vendorInOrg(ctx.orgId, vendorId))) return vendorNotFound();

  const exitReadinessScore = computeExitReadiness({
    hasExitPlan: true,
    exitPlanCurrent: true,
    alternativeIdentified: (body.data.alternativeVendorIds?.length ?? 0) > 0,
    dataPortabilityConfirmed: !!body.data.dataMigrationPlan,
    exitClauseAdequate: !!body.data.terminationNoticeDays,
  });

  const nextReview = new Date();
  nextReview.setUTCMonth(
    nextReview.getUTCMonth() + body.data.reviewCycleMonths,
  );

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(vendorExitPlan)
      .values({
        orgId: ctx.orgId,
        vendorId,
        ...body.data,
        estimatedCost: body.data.estimatedCost?.toString(),
        exitReadinessScore,
        // [OP-377] Was never set, so no plan ever came up for review.
        nextReviewDate: nextReview.toISOString().slice(0, 10),
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
