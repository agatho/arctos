import { db, dpia, dpiaMeasure, organization, user } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { clientIpForAudit, logExportOrThrow } from "@/lib/export-audit";
import { renderHtmlToPdfResponse } from "@/lib/pdf";
import { resolveOutputLocale } from "@/lib/output-locale";
import { buildDpiaReportHtml } from "@/lib/reports/dpia-report";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "dpo");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("dpms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  // Fetch DPIA with all fields
  const [row] = await db
    .select({
      id: dpia.id,
      title: dpia.title,
      processingDescription: dpia.processingDescription,
      legalBasis: dpia.legalBasis,
      necessityAssessment: dpia.necessityAssessment,
      dpoConsultationRequired: dpia.dpoConsultationRequired,
      systematicDescription: dpia.systematicDescription,
      dataCategories: dpia.dataCategories,
      dataSubjectCategories: dpia.dataSubjectCategories,
      recipients: dpia.recipients,
      thirdCountryTransfers: dpia.thirdCountryTransfers,
      retentionPeriod: dpia.retentionPeriod,
      consultationResult: dpia.consultationResult,
      consultationDate: dpia.consultationDate,
      nextReviewDate: dpia.nextReviewDate,
      dpoOpinion: dpia.dpoOpinion,
      status: dpia.status,
      residualRiskSignOffId: dpia.residualRiskSignOffId,
      signOffName: user.name,
      createdAt: dpia.createdAt,
    })
    .from(dpia)
    .leftJoin(user, eq(dpia.residualRiskSignOffId, user.id))
    .where(
      and(eq(dpia.id, id), eq(dpia.orgId, ctx.orgId), isNull(dpia.deletedAt)),
    );

  if (!row) return Response.json({ error: "Not found" }, { status: 404 });

  // Fetch org name
  const [org] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, ctx.orgId));

  // Fetch risks with numeric scores
  const risksResult = await db.execute(sql`
    -- #WAVE17-P3-DPIA: column renamed risk_description → description.
    SELECT id, description,
           severity, likelihood, impact,
           numeric_likelihood, numeric_impact, risk_score,
           erm_risk_id
    FROM dpia_risk
    WHERE dpia_id = ${id}::uuid AND org_id = ${ctx.orgId}
    ORDER BY created_at
  `);

  // Fetch measures with risk linkage
  const measures = await db
    .select({
      id: dpiaMeasure.id,
      // #WAVE17-P3-DPIA: column renamed measure_description → description.
      description: dpiaMeasure.description,
      riskId: dpiaMeasure.riskId,
      implementationTimeline: dpiaMeasure.implementationTimeline,
      costOnetime: dpiaMeasure.costOnetime,
      costCurrency: dpiaMeasure.costCurrency,
    })
    .from(dpiaMeasure)
    .where(and(eq(dpiaMeasure.dpiaId, id), eq(dpiaMeasure.orgId, ctx.orgId)));

  // [OP-497] In the requester's language (lang, user, org default).
  const locale = await resolveOutputLocale(req, ctx);
  const html = buildDpiaReportHtml(
    row as unknown as Record<string, unknown>,
    (risksResult ?? []) as unknown as Record<string, unknown>[],
    measures as unknown as Record<string, unknown>[],
    org?.name ?? "",
    locale,
  );

  // #WAVE11-P1-EXPORT: was Puppeteer + text/html fallback. Switched
  // to renderHtmlToPdfResponse which now uses pdfkit and ALWAYS
  // produces a valid application/pdf (no fallback to HTML masquerading
  // as a PDF).
  const filename = `DSFA-${(row.title ?? "Export").replace(/[^a-zA-Z0-9\-_]/g, "_")}`;

  // #WP8-S07-14 — this route was on the list of the 19 export paths
  // without any logging at all. A DPIA contains the description of the
  // processing, the categories of data subjects and the risk assessment;
  // its outflow is exactly the event that `data_export_log` is meant to record.
  await logExportOrThrow({
    orgId: ctx.orgId,
    userId: ctx.userId,
    exportType: "pdf_report",
    entityType: "dpia",
    description: `DPIA PDF export (${String(row.title ?? id)})`,
    recordCount: 1,
    containsPersonalData: true,
    fileName: `${filename}.pdf`,
    ipAddress: clientIpForAudit(req),
  });

  return renderHtmlToPdfResponse(html, filename, locale);
});
