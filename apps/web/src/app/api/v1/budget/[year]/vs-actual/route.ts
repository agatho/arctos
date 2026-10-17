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
  unassignedActual,
} from "@/lib/budget/year-budget";

// GET /api/v1/budget/:year/vs-actual[?budgetId=] — Budget vs. actual
//
// [OP-347] One budget (the given one, else the year's root budget) and its
// child budgets; actual costs booked against exactly those budgets, compared
// per GRC area AND cost category. It used to compare an arbitrary budget of
// the year with the whole organisation's costs per category -- see
// lib/budget/year-budget.ts. Costs booked against no budget are reported as
// `unassignedActual` instead of being spread over the plan.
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

  const ids = await budgetTreeIds(ctx.orgId, budget.id);
  const [planned, actual, unassigned] = await Promise.all([
    plannedByAreaCategory(ids),
    costsByAreaCategory(ctx.orgId, ids, year, "actual"),
    budget.parentBudgetId
      ? Promise.resolve(0)
      : unassignedActual(ctx.orgId, year),
  ]);

  const breakdown = mergeAreaCategory(planned, actual).map((r) => {
    const [plannedVal = 0, actualVal = 0] = r.values;
    const variance = plannedVal - actualVal;
    return {
      grcArea: r.grcArea,
      costCategory: r.costCategory,
      planned: plannedVal,
      actual: actualVal,
      variance: round2(variance),
      variancePercent:
        plannedVal > 0 ? round2((variance / plannedVal) * 100) : 0,
    };
  });

  const totalPlanned = breakdown.reduce((s, c) => s + c.planned, 0);
  const totalActual = breakdown.reduce((s, c) => s + c.actual, 0);

  return Response.json({
    data: {
      year,
      budgetId: budget.id,
      budgetName: budget.name,
      status: budget.status,
      budgetCount: ids.length,
      totalPlanned,
      totalActual,
      totalVariance: round2(totalPlanned - totalActual),
      unassignedActual: unassigned,
      breakdown,
    },
  });
});
