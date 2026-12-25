import { db, user } from "@grc/db";
import { budgetReportExportQuerySchema } from "@grc/shared";
import { eq } from "drizzle-orm";
import { withAuth, searchParamsToObject } from "@/lib/api";
import { problem } from "@/lib/api-errors";
import {
  loadReportBranding,
  renderReportPdf,
  renderReportXlsx,
  reportFileResponse,
} from "@/lib/reporting";
import {
  budgetReportDefinition,
  buildBudgetYearReport,
  parseReportYear,
} from "@/lib/budget/year-report";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the other budget routes).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/budget/report/:year/export?format=pdf|xlsx&lang=de|en&budgetId=
//
// [OP-471] The report of GET /budget/report/:year as a file, rendered with
// the standard report core (lib/reporting: org branding, style variant,
// PDF via pdfkit, XLSX via exceljs). Without `lang` the document is in the
// requesting user's language.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "auditor");
  if (ctx instanceof Response) return ctx;
  const requestId = req.headers.get("x-request-id") ?? "";

  const year = parseReportYear((await params).year);
  const query = budgetReportExportQuerySchema.safeParse(
    searchParamsToObject(new URL(req.url).searchParams),
  );
  if (year === null || !query.success) {
    return problem.validation({
      requestId,
      instance: req.url,
      errors: [
        ...(year === null
          ? [{ path: "year", message: "must be an integer 2020-2099" }]
          : []),
        ...(query.success
          ? []
          : query.error.issues.map((i) => ({
              path: i.path.map(String).join("."),
              message: i.message,
            }))),
      ],
    });
  }

  const report = await buildBudgetYearReport(
    ctx.orgId,
    year,
    query.data.budgetId ?? null,
  );
  if (!report) {
    return problem.notFound({
      requestId,
      instance: req.url,
      detail: `No budget for ${year}`,
    });
  }

  let locale = query.data.lang;
  if (!locale) {
    const [me] = await db
      .select({ language: user.language })
      .from(user)
      .where(eq(user.id, ctx.userId))
      .limit(1);
    locale = me?.language === "en" ? "en" : "de";
  }

  const def = budgetReportDefinition(
    report,
    locale,
    await loadReportBranding(ctx.orgId),
  );
  const buffer =
    query.data.format === "pdf"
      ? await renderReportPdf(def)
      : await renderReportXlsx(def);
  return reportFileResponse(
    buffer,
    `grc-budget-report-${year}`,
    query.data.format,
  );
});
