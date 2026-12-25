import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { quantifiedRisks } from "@/lib/risk-quantification";

// [OP-521] GET /api/v1/risk-quantification/fair-risks
//
// The risks a VaR calculation or a sensitivity parameter can select: the
// live risks of the organisation with FAIR parameters. The calculation form
// offered no selection, and the API accepted one and dropped it.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  return Response.json({ data: await quantifiedRisks(ctx.orgId) });
});
