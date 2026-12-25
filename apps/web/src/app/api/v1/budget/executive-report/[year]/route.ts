import { db, grcBudgetLine, grcRoiCalculation } from "@grc/db";
import { eq, and, sql, isNotNull, inArray } from "drizzle-orm";
import {
  budgetIdParam,
  budgetTreeIds,
  costsByAreaCategory,
  plannedByAreaCategory,
  resolveYearBudget,
  unassignedActual,
} from "@/lib/budget/year-budget";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { resolveOutputLocale } from "@/lib/output-locale";
import { outputFormatter, outputTranslator } from "@/lib/output-i18n";

// GET /api/v1/budget/executive-report/:year?lang=de|en —Executive budget report (JSON for rendering)
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "auditor");
  if (ctx instanceof Response) return ctx;

  const { year: yearStr } = await params;
  const year = Number(yearStr);
  if (!Number.isInteger(year) || year < 2020 || year > 2099) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }

  // 1. Budget overview
  // [OP-347] One budget: ?budgetId=, else the year's root budget.
  const budget = await resolveYearBudget(ctx.orgId, year, budgetIdParam(req));

  if (!budget) {
    return Response.json({ error: "Budget not found" }, { status: 404 });
  }

  // 2.-4. [OP-347] Plan and actual costs of this budget and its children
  // only (lib/budget/year-budget). The plan used to be one budget's lines
  // and the actual side the whole organisation's costs.
  const ids = await budgetTreeIds(ctx.orgId, budget.id);
  const lines = await db
    .select()
    .from(grcBudgetLine)
    .where(inArray(grcBudgetLine.budgetId, ids));
  const [plannedMap, actualMap, unassigned] = await Promise.all([
    plannedByAreaCategory(ids),
    costsByAreaCategory(ctx.orgId, ids, year, "actual"),
    budget.parentBudgetId
      ? Promise.resolve(0)
      : unassignedActual(ctx.orgId, year),
  ]);
  const totalPlanned = [...plannedMap.values()].reduce((sum, v) => sum + v, 0);
  const totalActual = [...actualMap.values()].reduce((sum, v) => sum + v, 0);
  const byCategory = new Map<string, number>();
  for (const [k, v] of actualMap) {
    const category = k.split("|")[1] ?? "";
    byCategory.set(category, (byCategory.get(category) ?? 0) + v);
  }
  const costsByArea = [...byCategory].map(([costCategory, totalAmount]) => ({
    costCategory,
    totalAmount,
  }));

  // 5. ROI summary
  const [roiSummary] = await db
    .select({
      totalInvestment: sql<string>`COALESCE(SUM(${grcRoiCalculation.investmentCost}), 0)`,
      totalReduction: sql<string>`COALESCE(SUM(${grcRoiCalculation.riskReductionValue}), 0)`,
      avgRoi: sql<string>`COALESCE(AVG(${grcRoiCalculation.roiPercent}), 0)`,
      entityCount: sql<number>`COUNT(*)`,
    })
    .from(grcRoiCalculation)
    .where(
      and(
        eq(grcRoiCalculation.orgId, ctx.orgId),
        isNotNull(grcRoiCalculation.roiPercent),
      ),
    );

  // 6. RONI summary
  const [roniSummary] = await db
    .select({
      totalRoniCfo: sql<string>`COALESCE(SUM(${grcRoiCalculation.roniCfo}), 0)`,
      totalRoniCiso: sql<string>`COALESCE(SUM(${grcRoiCalculation.roniCiso}), 0)`,
      totalInherentAle: sql<string>`COALESCE(SUM(${grcRoiCalculation.inherentAle}), 0)`,
      totalResidualAle: sql<string>`COALESCE(SUM(${grcRoiCalculation.residualAle}), 0)`,
    })
    .from(grcRoiCalculation)
    .where(
      and(
        eq(grcRoiCalculation.orgId, ctx.orgId),
        isNotNull(grcRoiCalculation.roniCfo),
      ),
    );

  // 7. Forecast
  const now = new Date();
  const currentMonth = now.getFullYear() === year ? now.getMonth() + 1 : 12;
  const monthsElapsed = Math.max(1, currentMonth);
  const monthlyRate = totalActual / monthsElapsed;
  const forecast = totalActual + monthlyRate * (12 - monthsElapsed);

  // 8. Top ROI investments
  const topRoi = await db
    .select({
      entityType: grcRoiCalculation.entityType,
      entityId: grcRoiCalculation.entityId,
      investmentCost: grcRoiCalculation.investmentCost,
      roiPercent: grcRoiCalculation.roiPercent,
      riskReductionValue: grcRoiCalculation.riskReductionValue,
    })
    .from(grcRoiCalculation)
    .where(
      and(
        eq(grcRoiCalculation.orgId, ctx.orgId),
        isNotNull(grcRoiCalculation.roiPercent),
      ),
    )
    .orderBy(sql`${grcRoiCalculation.roiPercent} DESC`)
    .limit(10);

  // [OP-497] The RONI warning was an English sentence with the amount in
  // the server's number format. It is worded in the requesting user's
  // language (`lang`, else the stored language); `warningKey` names it for
  // clients that render it themselves.
  const roniCfo = Number(roniSummary.totalRoniCfo);
  let roniWarning: string | null = null;
  if (roniCfo < -100000) {
    const locale = await resolveOutputLocale(req, ctx);
    roniWarning = outputTranslator(
      locale,
      "serverOutput.sentences.budgetExecutive",
    )("roniWarning", {
      amount: outputFormatter(locale).currency(Math.abs(roniCfo), "EUR", {
        maximumFractionDigits: 0,
      }),
    });
  }

  return Response.json({
    data: {
      year,
      generatedAt: new Date().toISOString(),
      budget: {
        id: budget.id,
        name: budget.name,
        budgetCount: ids.length,
        status: budget.status,
        totalAmount: Number(budget.totalAmount),
        currency: budget.currency,
        approvedBy: budget.approvedBy,
        approvedAt: budget.approvedAt,
      },
      financials: {
        totalPlanned,
        totalActual,
        variance: totalPlanned - totalActual,
        variancePercent:
          totalPlanned > 0
            ? Math.round(
                ((totalPlanned - totalActual) / totalPlanned) * 10000,
              ) / 100
            : 0,
        forecast: Math.round(forecast * 100) / 100,
        forecastVariance: Math.round((totalPlanned - forecast) * 100) / 100,
      },
      costBreakdown: costsByArea.map((c) => ({
        costCategory: c.costCategory,
        totalAmount: Number(c.totalAmount),
      })),
      unassignedActual: unassigned,
      roi: {
        totalInvestment: Number(roiSummary.totalInvestment),
        totalRiskReduction: Number(roiSummary.totalReduction),
        averageRoiPercent: Math.round(Number(roiSummary.avgRoi) * 100) / 100,
        entityCount: Number(roiSummary.entityCount),
        topInvestments: topRoi.map((r) => ({
          entityType: r.entityType,
          entityId: r.entityId,
          investmentCost: Number(r.investmentCost),
          roiPercent: Number(r.roiPercent),
          riskReductionValue: Number(r.riskReductionValue),
        })),
      },
      roni: {
        totalRoniCfo: Number(roniSummary.totalRoniCfo),
        totalRoniCiso: Number(roniSummary.totalRoniCiso),
        totalInherentAle: Number(roniSummary.totalInherentAle),
        totalResidualAle: Number(roniSummary.totalResidualAle),
        aleReduction:
          Number(roniSummary.totalInherentAle) -
          Number(roniSummary.totalResidualAle),
        warning: roniWarning,
        warningKey: roniWarning ? "roniWarning" : null,
      },
      lineItems: lines.map((l) => ({
        grcArea: l.grcArea,
        costCategory: l.costCategory,
        plannedAmount: Number(l.plannedAmount),
        q1Amount: l.q1Amount ? Number(l.q1Amount) : null,
        q2Amount: l.q2Amount ? Number(l.q2Amount) : null,
        q3Amount: l.q3Amount ? Number(l.q3Amount) : null,
        q4Amount: l.q4Amount ? Number(l.q4Amount) : null,
      })),
    },
  });
});
