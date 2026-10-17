// [OP-346] Data source of the catalogue widget `special_budget_burnrate` (migration 0030).
// The catalogue named this path and nothing served it, so the widget never
// showed data. The shape and the query live in lib/dashboard/widget-data.
import { budgetBurnRate } from "@/lib/dashboard/widget-data";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// Same guard as api/v1/budget: no module, the roles listed below.
export const GET = withErrorHandler(async function GET() {
  const ctx = await withAuth("admin", "risk_manager", "auditor");
  if (ctx instanceof Response) return ctx;
  return Response.json(await budgetBurnRate(ctx.orgId));
});
