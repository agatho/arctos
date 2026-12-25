import { withAuth } from "@/lib/api";
import { problem } from "@/lib/api-errors";
import { budgetIdParam } from "@/lib/budget/year-budget";
import {
  buildBudgetYearReport,
  parseReportYear,
} from "@/lib/budget/year-report";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the other budget routes).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/budget/report/:year[?budgetId=] — executive budget report
//
// [OP-471] The page budget/report/[year] read this path, which had no route.
// GET /budget/executive-report/:year serves the same budget and cost rules in
// a different shape; this one is shaped as the page reads it and adds the
// forecast, accepted-risk exposure, decision matrix, per-employee and
// per-revenue cost and the previous year (lib/budget/year-report).
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "auditor");
  if (ctx instanceof Response) return ctx;
  const requestId = req.headers.get("x-request-id") ?? "";

  const year = parseReportYear((await params).year);
  if (year === null) {
    return problem.validation({
      requestId,
      instance: req.url,
      errors: [{ path: "year", message: "must be an integer 2020-2099" }],
    });
  }

  const report = await buildBudgetYearReport(
    ctx.orgId,
    year,
    budgetIdParam(req),
  );
  if (!report) {
    return problem.notFound({
      requestId,
      instance: req.url,
      detail: `No budget for ${year}`,
    });
  }
  return Response.json({ data: report });
});
