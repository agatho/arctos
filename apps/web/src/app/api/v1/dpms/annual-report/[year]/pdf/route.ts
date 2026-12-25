// GET /api/v1/dpms/annual-report/[year]/pdf
//
// #NIGHT-021: counterpart to /api/v1/ai-act/annual-report/[year]/pdf —
// renders the DPMS annual report (RoPA, DPIA, DSR, Breach, TIA,
// Consent, Retention, AVV, PbD) as a PDF (with an HTML fallback on a
// Puppeteer error). Compliance-relevant for GDPR Art. 30 updates.

import {
  db,
  ropaEntry,
  dpia,
  dsr,
  dataBreach,
  tia,
  consentRecord,
  deletionRequest,
  processorAgreement,
  pbdAssessment,
  organization,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, isNull, gte, lte, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { clientIpForAudit, logExportOrThrow } from "@/lib/export-audit";
import { renderHtmlToPdfResponse } from "@/lib/pdf";
import { resolveOutputLocale } from "@/lib/output-locale";
import {
  buildDpmsAnnualReportHtml,
  type DpmsAnnualReportData,
} from "@/lib/reports/dpms-annual-report";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ year: string }> };

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const { year: yearStr } = await params;
  const year = parseInt(yearStr, 10);
  if (isNaN(year) || year < 2000 || year > 3000) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }

  const ctx = await withAuth("admin", "dpo");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dpms", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const startOfYear = new Date(Date.UTC(year, 0, 1));
  const endOfYear = new Date(Date.UTC(year + 1, 0, 1));

  const [org] = await db
    .select({ id: organization.id, name: organization.name })
    .from(organization)
    .where(eq(organization.id, ctx.orgId));
  if (!org) {
    return Response.json({ error: "Organization not found" }, { status: 404 });
  }

  // #WP8-S07-17 — The annual report is the accountability evidence under
  // Art. 5(2)/Art. 30 towards the supervisory authority. It counted
  // soft-deleted processing activities, DPIAs and TIAs as well: an
  // organisation that had deleted twelve outdated processing activities
  // still showed them in the evidence. All counting paths now filter
  // `deleted_at IS NULL`.
  // Same aggregation as the JSON endpoint — kept inline so the two
  // never drift on score weighting.
  const [{ ropaTotal }] = await db
    .select({ ropaTotal: sql<number>`count(*)::int` })
    .from(ropaEntry)
    .where(and(eq(ropaEntry.orgId, ctx.orgId), isNull(ropaEntry.deletedAt)));
  const [{ ropaActive }] = await db
    .select({ ropaActive: sql<number>`count(*)::int` })
    .from(ropaEntry)
    .where(
      and(
        eq(ropaEntry.orgId, ctx.orgId),
        eq(ropaEntry.status, "active"),
        isNull(ropaEntry.deletedAt),
      ),
    );

  const [{ dpiaTotal }] = await db
    .select({ dpiaTotal: sql<number>`count(*)::int` })
    .from(dpia)
    .where(and(eq(dpia.orgId, ctx.orgId), isNull(dpia.deletedAt)));
  const [{ dpiaApproved }] = await db
    .select({ dpiaApproved: sql<number>`count(*)::int` })
    .from(dpia)
    .where(
      and(
        eq(dpia.orgId, ctx.orgId),
        eq(dpia.status, "approved"),
        isNull(dpia.deletedAt),
      ),
    );

  const dsrRows = await db
    .select({
      requestType: dsr.requestType,
      receivedAt: dsr.receivedAt,
      respondedAt: dsr.respondedAt,
    })
    .from(dsr)
    .where(
      and(
        eq(dsr.orgId, ctx.orgId),
        gte(dsr.receivedAt, startOfYear),
        lte(dsr.receivedAt, endOfYear),
      ),
    );

  const dsrByType: Record<string, number> = {};
  let dsrTimely = 0,
    dsrLate = 0;
  for (const r of dsrRows) {
    dsrByType[r.requestType] = (dsrByType[r.requestType] ?? 0) + 1;
    if (r.respondedAt && r.receivedAt) {
      const days =
        (r.respondedAt.getTime() - r.receivedAt.getTime()) /
        (1000 * 60 * 60 * 24);
      if (days <= 30) dsrTimely++;
      else dsrLate++;
    }
  }

  const breachRows = await db
    .select({
      severity: dataBreach.severity,
      detectedAt: dataBreach.detectedAt,
      dpaNotifiedAt: dataBreach.dpaNotifiedAt,
    })
    .from(dataBreach)
    .where(
      and(
        eq(dataBreach.orgId, ctx.orgId),
        gte(dataBreach.detectedAt, startOfYear),
        lte(dataBreach.detectedAt, endOfYear),
      ),
    );
  const breachBySeverity: Record<string, number> = {};
  let breachOnTime = 0,
    breachLate = 0;
  for (const b of breachRows) {
    breachBySeverity[b.severity] = (breachBySeverity[b.severity] ?? 0) + 1;
    if (b.dpaNotifiedAt && b.detectedAt) {
      const hours =
        (b.dpaNotifiedAt.getTime() - b.detectedAt.getTime()) / (1000 * 60 * 60);
      if (hours <= 72) breachOnTime++;
      else breachLate++;
    }
  }

  const [{ tiaActive }] = await db
    .select({ tiaActive: sql<number>`count(*)::int` })
    .from(tia)
    .where(and(eq(tia.orgId, ctx.orgId), isNull(tia.deletedAt)));

  const consentRows = await db
    .select({
      grantedAt: consentRecord.consentGivenAt,
      withdrawnAt: consentRecord.withdrawnAt,
    })
    .from(consentRecord)
    .where(eq(consentRecord.orgId, ctx.orgId));
  const consentCollected = consentRows.filter(
    (c) => c.grantedAt >= startOfYear && c.grantedAt < endOfYear,
  ).length;
  const consentWithdrawn = consentRows.filter(
    (c) =>
      c.withdrawnAt &&
      c.withdrawnAt >= startOfYear &&
      c.withdrawnAt < endOfYear,
  ).length;

  const [{ retentionExecuted }] = await db
    .select({ retentionExecuted: sql<number>`count(*)::int` })
    .from(deletionRequest)
    .where(
      and(
        eq(deletionRequest.orgId, ctx.orgId),
        gte(deletionRequest.createdAt, startOfYear),
        lte(deletionRequest.createdAt, endOfYear),
      ),
    );

  const [{ avvActive }] = await db
    .select({ avvActive: sql<number>`count(*)::int` })
    .from(processorAgreement)
    .where(
      and(
        eq(processorAgreement.orgId, ctx.orgId),
        eq(processorAgreement.agreementStatus, "active"),
      ),
    );

  const [{ pbdTotal }] = await db
    .select({ pbdTotal: sql<number>`count(*)::int` })
    .from(pbdAssessment)
    .where(eq(pbdAssessment.orgId, ctx.orgId));

  const dsrPct =
    dsrTimely + dsrLate > 0
      ? Math.round((dsrTimely / (dsrTimely + dsrLate)) * 100)
      : 100;
  const breachPct =
    breachOnTime + breachLate > 0
      ? Math.round((breachOnTime / (breachOnTime + breachLate)) * 100)
      : 100;
  const ropaPct =
    ropaTotal > 0 ? Math.round((ropaActive / ropaTotal) * 100) : 100;
  const dpiaPct = dpiaTotal > 0 ? (dpiaApproved / dpiaTotal) * 100 : 100;

  const complianceScore = Math.round(
    dsrPct * 0.25 +
      breachPct * 0.25 +
      ropaPct * 0.2 +
      dpiaPct * 0.15 +
      100 * 0.15,
  );

  const reportData: DpmsAnnualReportData = {
    year,
    orgName: org.name,
    complianceScore,
    ropa: { total: ropaTotal, active: ropaActive, percentage: ropaPct },
    dpia: { total: dpiaTotal, approved: dpiaApproved },
    dsr: {
      total: dsrRows.length,
      timely: dsrTimely,
      late: dsrLate,
      percentage: dsrPct,
      byType: dsrByType,
    },
    breach: {
      total: breachRows.length,
      onTime: breachOnTime,
      late: breachLate,
      percentage: breachPct,
      bySeverity: breachBySeverity,
    },
    tia: tiaActive,
    consent: {
      collected: consentCollected,
      withdrawn: consentWithdrawn,
      withdrawalRate:
        consentCollected > 0
          ? Math.round((consentWithdrawn / consentCollected) * 100)
          : 0,
    },
    retention: { executions: retentionExecuted },
    avv: { active: avvActive },
    pbd: { total: pbdTotal },
  };

  // [OP-497] In the requester's language (lang, user, org default).
  const locale = await resolveOutputLocale(req, ctx);
  const html = buildDpmsAnnualReportHtml(reportData, locale);

  // #WAVE11-P1-EXPORT: was Puppeteer + text/html fallback. Switched
  // to renderHtmlToPdfResponse (pdfkit-backed) which always produces
  // a valid application/pdf.
  const filename = `DPMS-Annual-Report-${year}-${org.name.replace(/[^a-zA-Z0-9\-_]/g, "_")}`;

  // #WP8-S07-14 — export evidence; the route was on the list of
  // unlogged export paths.
  await logExportOrThrow({
    orgId: ctx.orgId,
    userId: ctx.userId,
    exportType: "pdf_report",
    entityType: "dpms_annual_report",
    description: `DPMS annual report ${year}`,
    recordCount: 1,
    containsPersonalData: false,
    fileName: `${filename}.pdf`,
    ipAddress: clientIpForAudit(req),
  });

  return renderHtmlToPdfResponse(html, filename, locale);
});
