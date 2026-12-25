import { db, grcRoiCalculation } from "@grc/db";
import { roniScenarioSchema } from "@grc/shared";
import { eq, and, isNotNull, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { budgetCutScenario, currentOrgRoni } from "@/lib/budget/roi-figures";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/roni/scenario — Budget cut scenario analysis
// "If budget is cut by X%, which treatments drop and what is the new RONI?"
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const body = roniScenarioSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const { cutPercent } = body.data;

  // Get all ROI calculations with investment costs
  const calculations = await db
    .select({
      entityType: grcRoiCalculation.entityType,
      entityId: grcRoiCalculation.entityId,
      investmentCost: grcRoiCalculation.investmentCost,
      riskReductionValue: grcRoiCalculation.riskReductionValue,
      roiPercent: grcRoiCalculation.roiPercent,
      inherentAle: grcRoiCalculation.inherentAle,
      residualAle: grcRoiCalculation.residualAle,
    })
    .from(grcRoiCalculation)
    .where(
      and(
        eq(grcRoiCalculation.orgId, ctx.orgId),
        isNotNull(grcRoiCalculation.investmentCost),
      ),
    )
    .orderBy(sql`${grcRoiCalculation.roiPercent} ASC NULLS FIRST`);

  // [OP-471] The cut rule lives in lib/budget/roi-figures, shared with
  // POST /budget/roi/scenario.
  const scenario = budgetCutScenario(
    calculations.map((c) => ({
      entityType: c.entityType,
      entityId: c.entityId,
      investmentCost:
        c.investmentCost === null ? null : Number(c.investmentCost),
      roiPercent: c.roiPercent === null ? null : Number(c.roiPercent),
      inherentAle: c.inherentAle === null ? null : Number(c.inherentAle),
      residualAle: c.residualAle === null ? null : Number(c.residualAle),
    })),
    cutPercent,
  );

  // [OP-481] newRoni was the lost reduction alone, i.e. equal to deltaRoni.
  const currentRoni = await currentOrgRoni(ctx.orgId);

  return Response.json({
    data: {
      cutPercent,
      totalBudget: scenario.totalBudget,
      cutAmount: scenario.cutAmount,
      actualCutAmount: scenario.actualCutAmount,
      droppedTreatments: scenario.dropped,
      droppedCount: scenario.dropped.length,
      currentRoni,
      newRoni:
        Math.round((currentRoni + scenario.lostAleReduction) * 100) / 100,
      deltaRoni: scenario.lostAleReduction,
      currentTotalAleReduction: scenario.currentTotalAleReduction,
      remainingProtection:
        Math.round(
          (scenario.currentTotalAleReduction - scenario.lostAleReduction) * 100,
        ) / 100,
    },
  });
});
