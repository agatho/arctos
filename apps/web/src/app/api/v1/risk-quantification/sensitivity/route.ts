import { db, riskSensitivityAnalysis, riskVarCalculation } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, sql, desc } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import {
  createSensitivityAnalysisSchema,
  listSensitivityAnalysesQuerySchema,
} from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { apiError } from "@/lib/route-responses";
import { quantifiedRisks } from "@/lib/risk-quantification";

// GET /api/v1/risk-quantification/sensitivity
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const query = listSensitivityAnalysesQuerySchema.parse(
    Object.fromEntries(url.searchParams),
  );
  const conditions = [eq(riskSensitivityAnalysis.orgId, ctx.orgId)];
  if (query.varCalculationId)
    conditions.push(
      eq(riskSensitivityAnalysis.varCalculationId, query.varCalculationId),
    );

  const offset = (query.page - 1) * query.limit;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(riskSensitivityAnalysis)
      .where(and(...conditions))
      .orderBy(desc(riskSensitivityAnalysis.createdAt))
      .limit(query.limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(riskSensitivityAnalysis)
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
// POST /api/v1/risk-quantification/sensitivity
//
// [OP-521] The analysis is queued (status "pending") and computed by the
// worker's sensitivity-analysis-runner: baseline VaR, one re-run per
// parameter at its low and high factor, tornado and waterfall. The route
// checks here what the runner would otherwise fail on later: the linked
// calculation belongs to the organisation, and a parameter's risk is in the
// analysed scope (the calculation's selection, or every FAIR risk).
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const body = createSensitivityAnalysisSchema.parse(await req.json());

  let scope: readonly string[] | null = null;
  if (body.varCalculationId) {
    const [calc] = await db
      .select({ riskIds: riskVarCalculation.riskIds })
      .from(riskVarCalculation)
      .where(
        and(
          eq(riskVarCalculation.id, body.varCalculationId),
          eq(riskVarCalculation.orgId, ctx.orgId),
        ),
      );
    if (!calc) {
      return apiError(
        422,
        "related_not_in_org",
        "The VaR calculation does not belong to this organisation",
      );
    }
    scope = calc.riskIds ?? null;
  }
  const named = [
    ...new Set(body.scenariosJson.flatMap((s) => (s.riskId ? [s.riskId] : []))),
  ];
  if (named.length > 0) {
    const quantified = new Set(
      (await quantifiedRisks(ctx.orgId, named)).map((r) => r.id),
    );
    const outside = named.some(
      (id) => !quantified.has(id) || (scope !== null && !scope.includes(id)),
    );
    if (outside) {
      return apiError(
        422,
        "rq_risk_not_in_scope",
        "A parameter refers to a risk outside the analysed scope",
      );
    }
  }

  const result = await withAuditContext(ctx, async (tx) => {
    const [created] = await tx
      .insert(riskSensitivityAnalysis)
      .values({
        orgId: ctx.orgId,
        varCalculationId: body.varCalculationId,
        name: body.name,
        description: body.description,
        scenariosJson: body.scenariosJson,
        createdBy: ctx.userId,
      })
      .returning();
    return created;
  });

  return Response.json({ data: result }, { status: 201 });
});
