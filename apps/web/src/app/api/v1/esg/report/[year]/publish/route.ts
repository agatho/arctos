import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import { runEsgReportAction } from "@/lib/esg-annual-report-workflow";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/esg/report/[year]/publish — [OP-473] approved -> published (terminal); freezes the completeness figure.
// The roles match ESG_REPORT_ACTION_RULES.publish in @grc/shared.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth("admin", "esg_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { year } = await params;
  return runEsgReportAction(ctx, year, "publish");
});
