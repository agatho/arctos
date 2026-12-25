import { withAuth } from "@/lib/api";
import { roiDashboard } from "@/lib/budget/roi-figures";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the other budget routes).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/budget/roi — ROI and RONI dashboard of the budget section
//
// [OP-471] The page budget/roi read this path, which fell through to
// budget/[year] and answered "Invalid year". It serves the latest cached
// calculation per entity (lib/budget/roi-figures), shaped as the page reads
// it: top ROI, ROI by GRC area, penalty and incident avoidance, RONI per
// entity and ROI against RONI.
export const GET = withErrorHandler(async function GET() {
  const ctx = await withAuth("admin", "risk_manager", "auditor");
  if (ctx instanceof Response) return ctx;

  return Response.json({ data: await roiDashboard(ctx.orgId) });
});
