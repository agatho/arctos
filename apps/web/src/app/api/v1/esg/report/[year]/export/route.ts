import {
  db,
  esgAnnualReport,
  esgMaterialityAssessment,
  esgMaterialityTopic,
  esrsMetric,
  esgMeasurement,
  esgTarget,
  esrsDatapointDefinition,
  organization,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  esgReportExportQuerySchema,
  esgReportingYearSchema,
} from "@grc/shared";
import { eq, and, gte, lte } from "drizzle-orm";
import { withAuth, withAuditContext, searchParamsToObject } from "@/lib/api";
import { renderStructuredPdfResponse } from "@/lib/pdf";
import { resolveOutputLocale } from "@/lib/output-locale";
import { buildEsrsReportPdf } from "@/lib/reports/esrs-report-pdf";
import { loadEsrsCompleteness } from "@/lib/esg-report-completeness";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// /api/v1/esg/report/[year]/export — export of the annual report.
//
// POST  — generate AND record the export (stamps `exportedAt` on the
//         annual_report row so the compliance log shows when the
//         data left the system).
// GET   — read-only preview (no exportedAt write).
//
// #WAVE11-EXPORT: GET added to close the 405 regression Cowork QA
// flagged. The body is identical; the only difference is whether the
// export-log gets a timestamp.
//
// [OP-473] `?format=pdf` renders the same content as a PDF (pdfkit, see
// lib/pdf.ts). The report page offered "Export PDF" and received the JSON
// body under a .pdf name. `format=json` (the default) is unchanged.

interface RouteCtx {
  params: Promise<{ year: string }>;
}

export const POST = withErrorHandler(async function POST(
  req: Request,
  routeCtx: RouteCtx,
) {
  return handleExport(req, routeCtx, /* recordExport */ true);
});
export const GET = withErrorHandler(async function GET(
  req: Request,
  routeCtx: RouteCtx,
) {
  return handleExport(req, routeCtx, /* recordExport */ false);
});

async function handleExport(
  req: Request,
  { params }: RouteCtx,
  recordExport: boolean,
) {
  const ctx = await withAuth("admin", "risk_manager", "esg_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { year } = await params;
  const parsedYear = esgReportingYearSchema.safeParse(year);
  const query = esgReportExportQuerySchema.safeParse(
    searchParamsToObject(new URL(req.url).searchParams),
  );
  if (!parsedYear.success || !query.success) {
    return Response.json(
      {
        error: "Validation failed",
        details: !parsedYear.success
          ? parsedYear.error.flatten()
          : query.error?.flatten(),
      },
      { status: 422 },
    );
  }
  const reportingYear = parsedYear.data;

  const yearStart = `${reportingYear}-01-01`;
  const yearEnd = `${reportingYear}-12-31`;

  // 1. Materiality assessment + topics
  const [assessment] = await db
    .select()
    .from(esgMaterialityAssessment)
    .where(
      and(
        eq(esgMaterialityAssessment.orgId, ctx.orgId),
        eq(esgMaterialityAssessment.reportingYear, reportingYear),
      ),
    );

  let topics: (typeof esgMaterialityTopic.$inferSelect)[] = [];
  if (assessment) {
    topics = await db
      .select()
      .from(esgMaterialityTopic)
      .where(eq(esgMaterialityTopic.assessmentId, assessment.id));
  }

  // 2. Metrics
  const metrics = await db
    .select({
      id: esrsMetric.id,
      name: esrsMetric.name,
      unit: esrsMetric.unit,
      datapointCode: esrsDatapointDefinition.datapointCode,
      esrsStandard: esrsDatapointDefinition.esrsStandard,
      datapointNameEn: esrsDatapointDefinition.nameEn,
    })
    .from(esrsMetric)
    .leftJoin(
      esrsDatapointDefinition,
      eq(esrsMetric.datapointId, esrsDatapointDefinition.id),
    )
    .where(eq(esrsMetric.orgId, ctx.orgId));

  // 3. Measurements for the year
  const measurements = await db
    .select()
    .from(esgMeasurement)
    .where(
      and(
        eq(esgMeasurement.orgId, ctx.orgId),
        gte(esgMeasurement.periodStart, yearStart),
        lte(esgMeasurement.periodEnd, yearEnd),
      ),
    )
    .orderBy(esgMeasurement.periodStart);

  // 4. Targets
  const targets = await db
    .select()
    .from(esgTarget)
    .where(eq(esgTarget.orgId, ctx.orgId));

  // Annual-report row. Always need it for the meta.reportId; only POST
  // stamps exportedAt (the GET preview is non-mutating).
  const report = await withAuditContext(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(esgAnnualReport)
      .where(
        and(
          eq(esgAnnualReport.orgId, ctx.orgId),
          eq(esgAnnualReport.reportingYear, reportingYear),
        ),
      );

    if (existing) {
      if (!recordExport) return existing;
      const [updated] = await tx
        .update(esgAnnualReport)
        .set({ exportedAt: new Date() })
        .where(eq(esgAnnualReport.id, existing.id))
        .returning();
      return updated;
    }
    const [created] = await tx
      .insert(esgAnnualReport)
      .values({
        orgId: ctx.orgId,
        reportingYear,
        status: "draft",
        exportedAt: recordExport ? new Date() : null,
      })
      .returning();
    return created;
  });

  const exportData = {
    meta: {
      reportingYear,
      generatedAt: new Date().toISOString(),
      orgId: ctx.orgId,
      reportId: report.id,
      // Distinguishes a recorded export from a read-only preview so
      // downstream consumers (e.g. EUSPA / CSRD tooling) can tell
      // whether the file is the legally-binding artefact.
      kind: recordExport ? "recorded_export" : "preview",
    },
    materiality: {
      assessment: assessment ?? null,
      topics,
    },
    metrics,
    measurements,
    targets,
  };

  if (query.data.format === "json") {
    return Response.json({ data: exportData });
  }

  const [org] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, ctx.orgId));
  const completeness = await loadEsrsCompleteness(ctx.orgId, reportingYear);

  // [OP-497] In the requester's language (lang, user, org default).
  // [OP-176] The validated `lang`, not the raw query string again.
  const locale = await resolveOutputLocale(query.data.lang, ctx);
  const pdf = buildEsrsReportPdf(
    {
      reportingYear,
      orgName: org?.name,
      status: report.status,
      kind: exportData.meta.kind,
      assessmentStatus: assessment?.status ?? null,
      topics,
      metrics,
      measurements,
      targets,
      completeness,
    },
    locale,
  );
  return renderStructuredPdfResponse(pdf, `esrs-report-${reportingYear}`);
}
