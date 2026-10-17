// [OP-346] Data source of the catalogue widget `table_recent_findings` (migration 0030).
// The catalogue named this path and nothing served it, so the widget never
// showed data. The shape and the query live in lib/dashboard/widget-data.
import { recentFindings } from "@/lib/dashboard/widget-data";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET() {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;
  return Response.json(await recentFindings(ctx.orgId));
});
