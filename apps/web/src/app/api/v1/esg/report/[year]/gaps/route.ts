import { requireModule } from "@grc/auth";
import { esgReportingYearSchema } from "@grc/shared";
import { withAuth } from "@/lib/api";
import { loadEsrsCompleteness } from "@/lib/esg-report-completeness";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/esg/report/[year]/gaps — [OP-473] mandatory ESRS datapoints of
// the material standards that have no measurement in the reporting year.
//
// `data` is the gap list; `meta` says what the list was measured against, so
// an empty list can be told apart from "no material topics yet".
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { year } = await params;
  const parsedYear = esgReportingYearSchema.safeParse(year);
  if (!parsedYear.success) {
    return Response.json(
      { error: "Validation failed", details: parsedYear.error.flatten() },
      { status: 422 },
    );
  }

  const completeness = await loadEsrsCompleteness(ctx.orgId, parsedYear.data);

  return Response.json({
    data: completeness.gaps,
    meta: {
      reportingYear: completeness.reportingYear,
      materialityComplete: completeness.materialityComplete,
      materialTopics: completeness.materialTopics,
      totalMandatoryDatapoints: completeness.totalMandatory,
      coveredDatapoints: completeness.covered,
      completenessPercent: completeness.completenessPercent,
    },
  });
});
