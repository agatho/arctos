import { runWithRequestContext } from "@grc/db";
import { ddReportQuerySchema } from "@grc/shared";
import { validateDdToken } from "@/lib/portal-auth";
import { withErrorHandler } from "@/lib/api-wrapper";
import { renderStructuredPdfResponse } from "@/lib/pdf";
import {
  buildDdReport,
  ddReportFileStem,
  loadDdReportData,
} from "@/lib/tprm/dd-session-report";

interface RouteParams {
  params: Promise<{ token: string }>;
}

// GET /api/v1/portal/dd/:token/pdf — The supplier's copy of their answers
//
// [OP-475] Offered on the completion page, so it must work for a SUBMITTED
// session (validateDdToken with allowSubmitted; read-only, the status is not
// touched). It also works while the questionnaire is still open, as a
// snapshot of the answers so far. The PDF carries questions, answers and
// evidence file names only — no internal scoring. Language: `?lang=` if
// given, else the session's language.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const { token } = await params;
  const result = await validateDdToken(token, req, { allowSubmitted: true });
  if (result instanceof Response) return result;

  const query = ddReportQuerySchema.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!query.success) {
    return Response.json(
      { error: "Validation failed", details: query.error.flatten() },
      { status: 422 },
    );
  }

  return runWithRequestContext(
    { orgId: result.orgId, userId: "" },
    async () => {
      const data = await loadDdReportData(result.session);
      const lang =
        query.data.lang ?? (result.session.language === "en" ? "en" : "de");
      const response = await renderStructuredPdfResponse(
        buildDdReport(data, lang, "supplier"),
        ddReportFileStem(data, "supplier"),
      );
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    },
  );
});
