import { db, riskQuantificationConfig, riskVarCalculation } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, sql, desc } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  triggerVarCalculationSchema,
  listVarCalculationsQuerySchema,
} from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { apiError } from "@/lib/route-responses";
import { quantifiedRisks } from "@/lib/risk-quantification";

// GET /api/v1/risk-quantification/var-calculations
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const query = listVarCalculationsQuerySchema.parse(
    Object.fromEntries(url.searchParams),
  );
  const conditions = [eq(riskVarCalculation.orgId, ctx.orgId)];
  if (query.status)
    conditions.push(eq(riskVarCalculation.status, query.status));

  const offset = (query.page - 1) * query.limit;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(riskVarCalculation)
      .where(and(...conditions))
      .orderBy(desc(riskVarCalculation.createdAt))
      .limit(query.limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(riskVarCalculation)
      .where(and(...conditions)),
  ]);

  return Response.json({
    data: rows,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  });
});
// POST /api/v1/risk-quantification/var-calculations — Trigger new VaR calculation
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = triggerVarCalculationSchema.parse(await req.json());

  // [OP-521] The selection was accepted and dropped; the worker simulated
  // every FAIR risk. It is stored now, and only risks the engine can
  // compute (live, in this organisation, with FAIR parameters) are taken.
  if (body.riskIds) {
    const found = await quantifiedRisks(ctx.orgId, body.riskIds);
    if (found.length !== body.riskIds.length) {
      return apiError(
        422,
        "rq_risk_not_quantified",
        "A selected risk does not exist or has no FAIR parameters",
      );
    }
  }
  // Without an explicit choice the organisation's settings apply (the
  // route used to fall back to "hybrid", which nothing computes).
  const [config] = await db
    .select({
      methodology: riskQuantificationConfig.methodology,
      defaultIterations: riskQuantificationConfig.defaultIterations,
    })
    .from(riskQuantificationConfig)
    .where(eq(riskQuantificationConfig.orgId, ctx.orgId));

  const result = await withAuditContext(ctx, async (tx) => {
    const [created] = await tx
      .insert(riskVarCalculation)
      .values({
        orgId: ctx.orgId,
        entityLabel: body.entityLabel,
        methodology: body.methodology ?? config?.methodology ?? "monte_carlo",
        iterations: body.iterations ?? config?.defaultIterations ?? 10000,
        riskIds: body.riskIds ?? null,
        computedBy: ctx.userId,
      })
      .returning();
    return created;
  });

  return Response.json({ data: result }, { status: 201 });
});
