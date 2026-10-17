import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { budgetIdParam, resolveYearBudget } from "@/lib/budget/year-budget";
import { budgetDashboard } from "@/lib/budget/dashboard";

// GET /api/v1/budget/:year/dashboard[?budgetId=] — Budget dashboard
//
// [OP-347] The page /budget/:year/dashboard fetches this path, and it did
// not exist: the page always rendered its empty state. It returns exactly
// the four blocks the page reads (DashboardData in that page), for one
// budget and its children, with the cost rules of lib/budget/year-budget:
//
//   trafficLight       plan and actual per GRC area, percent used
//   burnRate           per month: cumulative plan (from the quarterly
//                      amounts), cumulative actual, and from the current
//                      month on the actual run rate continued
//   categoryBreakdown  plan vs actual per area and category
//   topVariances       the ten controls and treatments whose booked costs
//                      deviate most from their own planned cost fields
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
  return Response.json({
    data: await budgetDashboard(ctx.orgId, year, budget),
  });
});
