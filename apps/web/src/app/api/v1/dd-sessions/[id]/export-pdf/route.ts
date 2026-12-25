import { db, ddSession } from "@grc/db";
import { ddReportQuerySchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { clientIpForAudit, logExportOrThrow } from "@/lib/export-audit";
import { renderStructuredPdfResponse } from "@/lib/pdf";
import { resolveOutputLocale } from "@/lib/output-locale";
import {
  buildDdReport,
  ddReportFileStem,
  loadDdReportData,
} from "@/lib/tprm/dd-session-report";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// GET /api/v1/dd-sessions/:id/export-pdf?lang=de|en — Results as PDF
//
// [OP-475] The reviewer's export of a DD session: summary with the overall
// score and the review decision, scores per section, every question with the
// supplier's answer and its score, and the evidence list. Rendered with the
// pdfkit pipeline in `@/lib/pdf` (always a real application/pdf). The export
// is recorded in data_export_log before the file leaves (logExportOrThrow):
// the questionnaire carries the supplier contact and free-text answers.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "vendor_manager",
    "compliance_officer",
    "auditor",
    "ciso",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);

  const query = ddReportQuerySchema.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!query.success) {
    return Response.json(
      { error: "Validation failed", details: query.error.flatten() },
      { status: 422 },
    );
  }

  const session = await db.query.ddSession.findFirst({
    where: and(eq(ddSession.id, id), eq(ddSession.orgId, ctx.orgId)),
  });
  if (!session) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const data = await loadDdReportData(session);
  // [OP-497] Without `lang`: the reviewer's stored language, then the org default.
  const lang = query.data.lang ?? (await resolveOutputLocale(null, ctx));
  const fileStem = ddReportFileStem(data, "internal");

  await logExportOrThrow({
    orgId: ctx.orgId,
    userId: ctx.userId,
    exportType: "pdf_report",
    entityType: "dd_session",
    description: `Due diligence results PDF (${data.vendorName || session.id})`,
    recordCount: 1,
    containsPersonalData: true,
    fileName: `${fileStem}.pdf`,
    ipAddress: clientIpForAudit(req),
  });

  return renderStructuredPdfResponse(
    buildDdReport(data, lang, "internal"),
    fileStem,
  );
});
