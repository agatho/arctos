import { db, esgAnnualReport } from "@grc/db";
import { requireModule } from "@grc/auth";
import { esgReportingYearSchema } from "@grc/shared";
import { eq, and } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { loadEsrsCompleteness } from "@/lib/esg-report-completeness";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/esg/report/[year]/completeness — ESRS completeness check
//
// [OP-473] The computation moved to lib/esg-report-completeness.ts so the gap
// list, the workflow and the export use the same figures. The response gained
// `byStandard` (the per-standard table of the report page).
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
  const reportingYear = parsedYear.data;

  const completeness = await loadEsrsCompleteness(ctx.orgId, reportingYear);

  const [existingReport] = await db
    .select()
    .from(esgAnnualReport)
    .where(
      and(
        eq(esgAnnualReport.orgId, ctx.orgId),
        eq(esgAnnualReport.reportingYear, reportingYear),
      ),
    );

  // A published report's figure is frozen with the publication.
  const frozen = existingReport?.status === "published";
  if (existingReport && !frozen) {
    await db
      .update(esgAnnualReport)
      .set({ completenessPercent: completeness.completenessPercent })
      .where(eq(esgAnnualReport.id, existingReport.id));
  }

  return Response.json({
    data: {
      reportingYear,
      materialityComplete: completeness.materialityComplete,
      materialTopics: completeness.materialTopics,
      totalMandatoryDatapoints: completeness.totalMandatory,
      coveredDatapoints: completeness.covered,
      completenessPercent: frozen
        ? (existingReport?.completenessPercent ?? 0)
        : completeness.completenessPercent,
      missingDatapoints: completeness.totalMandatory - completeness.covered,
      byStandard: completeness.byStandard,
      report: existingReport ?? null,
    },
  });
});
