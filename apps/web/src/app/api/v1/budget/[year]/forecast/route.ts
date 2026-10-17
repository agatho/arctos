import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  budgetIdParam,
  budgetTreeIds,
  costsByAreaCategory,
  mergeAreaCategory,
  plannedByAreaCategory,
  resolveYearBudget,
  round2,
} from "@/lib/budget/year-budget";

// GET /api/v1/budget/:year/forecast[?budgetId=] — Year-end forecast based on
// actuals + trend
//
// [OP-347] Same budget and cost rules as vs-actual (lib/budget/year-budget):
// one budget and its children, costs booked against exactly those budgets,
// per area and category. The projection itself is unchanged: known forecast
// entries if there are any, otherwise the monthly run rate continued.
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

  const budget = await resolveYearBudget(ctx.orgId, year, budgetIdParam(req));
  if (!budget) {
    return Response.json({ error: "Budget not found" }, { status: 404 });
  }

  // Current month (1-12)
  const now = new Date();
  const currentMonth = now.getFullYear() === year ? now.getMonth() + 1 : 12;
  const monthsElapsed = Math.max(1, currentMonth);
  const monthsRemaining = 12 - monthsElapsed;

  const ids = await budgetTreeIds(ctx.orgId, budget.id);
  const [planned, actuals, forecasts] = await Promise.all([
    plannedByAreaCategory(ids),
    costsByAreaCategory(ctx.orgId, ids, year, "actual"),
    costsByAreaCategory(ctx.orgId, ids, year, "forecast"),
  ]);

  const breakdown = mergeAreaCategory(planned, actuals, forecasts).map((r) => {
    const [plannedVal = 0, actualToDate = 0, existingForecast = 0] = r.values;
    // Linear projection: actual/month * remaining months + actuals + known forecast
    const monthlyRate = actualToDate / monthsElapsed;
    const projected =
      existingForecast > 0
        ? actualToDate + existingForecast
        : actualToDate + monthlyRate * monthsRemaining;
    const forecast = round2(projected);
    return {
      grcArea: r.grcArea,
      costCategory: r.costCategory,
      planned: plannedVal,
      actualToDate,
      forecast,
      overUnder: round2(plannedVal - forecast),
    };
  });

  const totalPlanned = breakdown.reduce((s, b) => s + b.planned, 0);
  const totalForecast = breakdown.reduce((s, b) => s + b.forecast, 0);

  return Response.json({
    data: {
      year,
      budgetId: budget.id,
      budgetName: budget.name,
      budgetCount: ids.length,
      monthsElapsed,
      monthsRemaining,
      totalPlanned,
      totalForecast,
      totalOverUnder: round2(totalPlanned - totalForecast),
      breakdown,
    },
  });
});
