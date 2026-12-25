// [OP-497] Server-rendered documents follow the requested language.
//
// Every PDF below used to be German (or English) whatever the reader's
// language: fixed headings, "de-DE" dates, stored enum values. The builders
// now take a locale; these tests render each document model in German and
// in English and check a heading, a catalogue value and a date.

import { describe, it, expect } from "vitest";
import { computeAnnualReport, type AnnualReportInput } from "@grc/shared";
import { pdfChrome, type PdfReport } from "@/lib/pdf";
import { buildAiActAnnualReportHtml } from "@/lib/reports/ai-act-annual-report";
import {
  buildDpmsAnnualReportHtml,
  type DpmsAnnualReportData,
} from "@/lib/reports/dpms-annual-report";
import { buildDpiaReportHtml } from "@/lib/reports/dpia-report";
import {
  buildAiIncidentsMonitorHtml,
  buildBcmsReadinessMonitorHtml,
  buildCapMonitorHtml,
  buildDpmsDeadlineMonitorHtml,
} from "@/lib/reports/deadline-monitors";
import { buildManagementReviewPdfReport } from "@/lib/reports/management-review-pdf";
import { buildSignatureCertificate } from "@/lib/reports/signature-certificate";
import { buildEsrsReportPdf } from "@/lib/reports/esrs-report-pdf";
import type { SignatureVerificationReport } from "@/lib/documents/signature-provider";

const NOON = new Date("2027-02-08T12:00:00Z");

/** All text of a PdfReport model, for `toContain` checks. */
function text(report: PdfReport): string {
  return JSON.stringify(report);
}

describe("pdfChrome", () => {
  it("writes the cover meta and the page footer in German", () => {
    const c = pdfChrome({
      locale: "de",
      orgName: "Example Org",
      generatedAt: NOON,
    });
    expect(c.meta).toContain("Organisation: Example Org");
    expect(c.meta).toContain("Erstellt: 08.02.2027");
    expect(c.page(1, 2)).toBe("Seite 1 von 2");
  });

  it("writes the cover meta and the page footer in English", () => {
    const c = pdfChrome({
      locale: "en",
      orgName: "Example Org",
      generatedAt: NOON,
    });
    expect(c.meta).toContain("Generated: 02/08/2027");
    expect(c.page(1, 2)).toBe("Page 1 of 2");
  });
});

describe("AI Act annual report", () => {
  const input: AnnualReportInput = {
    year: 2026,
    systems: {
      total: 4,
      byRisk: { unacceptable: 1, high: 2, limited: 1, minimal: 0 },
      compliant: 2,
      nonCompliant: 1,
      inAssessment: 1,
    },
    conformityAssessments: { completed: 2, passed: 1, failed: 1, pending: 0 },
    incidents: {
      totalReported: 1,
      seriousIncidents: 1,
      overdueNotifications: 0,
      averageTimeToNotifyHours: 12,
    },
    fria: { required: 2, completed: 2, approved: 1 },
    qms: { avgMaturity: 85, readyForCe: 1, notReadyForCe: 0 },
    gpai: { total: 0, systemic: 0 },
    correctiveActions: { open: 0, closed: 3, overdue: 0 },
  };
  const report = computeAnnualReport(input);

  it("exposes findings and highlights as codes", () => {
    expect(report.criticalFindingItems.map((i) => i.code)).toEqual([
      "unacceptableSystems",
      "failedConformity",
    ]);
    expect(report.highlightItems.map((i) => i.code)).toEqual([
      "qmsMaturity",
      "correctiveClosure",
    ]);
  });

  it("renders in German", () => {
    const html = buildAiActAnnualReportHtml(
      2026,
      "Example Org",
      report,
      input,
      "de",
      NOON,
    );
    expect(html).toContain('<html lang="de">');
    expect(html).toContain("Kritische Befunde (2)");
    expect(html).toContain(
      "1 KI-System(e) mit unannehmbarem Risiko im Bestand.",
    );
    expect(html).toContain("01.01.2026 – 31.12.2026");
    expect(html).toContain("8. Februar 2027");
  });

  it("renders in English", () => {
    const html = buildAiActAnnualReportHtml(
      2026,
      "Example Org",
      report,
      input,
      "en",
      NOON,
    );
    expect(html).toContain('<html lang="en">');
    expect(html).toContain("Critical findings (2)");
    expect(html).toContain(
      "1 AI system(s) with unacceptable risk in the portfolio.",
    );
    expect(html).toContain("01/01/2026 – 12/31/2026");
    expect(html).toContain("February 8, 2027");
    expect(html).not.toContain("Kritische");
  });
});

describe("DPMS annual report", () => {
  const data: DpmsAnnualReportData = {
    year: 2026,
    orgName: "Example Org",
    complianceScore: 82,
    ropa: { total: 10, active: 8, percentage: 80 },
    dpia: { total: 2, approved: 1 },
    dsr: {
      total: 3,
      timely: 2,
      late: 1,
      percentage: 67,
      byType: { access: 3 },
    },
    breach: {
      total: 1,
      onTime: 1,
      late: 0,
      percentage: 100,
      bySeverity: { high: 1 },
    },
    tia: 1,
    consent: { collected: 1200, withdrawn: 12, withdrawalRate: 1 },
    retention: { executions: 4 },
    avv: { active: 5 },
    pbd: { total: 2 },
  };

  it("labels request types and severities in German, numbers in German format", () => {
    const html = buildDpmsAnnualReportHtml(data, "de", NOON);
    expect(html).toContain("Auskunft (Art. 15 DSGVO)");
    expect(html).toContain("<td>Hoch</td>");
    expect(html).toContain("1.200");
    expect(html).toContain("DSMS-Jahresbericht zur Compliance");
  });

  it("labels request types and severities in English", () => {
    const html = buildDpmsAnnualReportHtml(data, "en", NOON);
    expect(html).toContain("Access (Art. 15 GDPR)");
    expect(html).toContain("<td>High</td>");
    expect(html).toContain("1,200");
    expect(html).toContain("DPMS Annual Compliance Report");
  });
});

describe("DPIA", () => {
  const dpia = {
    title: "Video surveillance",
    status: "approved",
    legalBasis: "consent",
    nextReviewDate: "2027-02-08",
    dpoConsultationRequired: true,
  };

  it("renders in German", () => {
    const html = buildDpiaReportHtml(dpia, [], [], "Example Org", "de", NOON);
    expect(html).toContain("Datenschutz-Folgenabschätzung");
    expect(html).toContain("Einwilligung (Art. 6 Abs. 1 lit. a DSGVO)");
    expect(html).toContain("Genehmigt");
    expect(html).toContain("08.02.2027");
  });

  it("renders in English", () => {
    const html = buildDpiaReportHtml(dpia, [], [], "Example Org", "en", NOON);
    expect(html).toContain("Data Protection Impact Assessment");
    expect(html).toContain("Consent (Art. 6(1)(a) GDPR)");
    expect(html).toContain("Approved");
    expect(html).toContain("02/08/2027");
    expect(html).not.toContain("Rechtsgrundlage");
  });
});

describe("deadline monitors", () => {
  const level = "overdue" as const;

  it("DPMS deadline monitor: request type, status and escalation per language", () => {
    const input = {
      orgName: "Example Org",
      rows: [
        {
          kind: "dsr" as const,
          requestType: "access",
          title: "J. Doe",
          status: "received",
          createdAt: NOON,
          deadlineAt: NOON,
          level,
          isClosed: false,
          hoursOverdue: 5,
          hoursUntilDeadline: 0,
        },
      ],
      summary: {
        total: 1,
        criticalOverdue: 0,
        overdue: 1,
        approaching: 0,
        ok: 0,
      },
      generatedAt: NOON,
    };
    const de = buildDpmsDeadlineMonitorHtml({ ...input, locale: "de" });
    expect(de).toContain("Auskunft (Art. 15 DSGVO) — J. Doe");
    expect(de).toContain("Eingegangen");
    expect(de).toContain("Überfällig");
    expect(de).toContain("5 h überfällig");
    const en = buildDpmsDeadlineMonitorHtml({ ...input, locale: "en" });
    expect(en).toContain("Access (Art. 15 GDPR) — J. Doe");
    expect(en).toContain("Received");
    expect(en).toContain("5 h overdue");
  });

  it("AI Act incidents monitor: severity and date per language", () => {
    const input = {
      orgName: "Example Org",
      rows: [
        {
          title: "Model drift",
          severity: "high",
          isSerious: true,
          detectedAt: NOON,
          deadlineAt: NOON,
          level,
          isNotified: false,
          isOverdue: true,
          hoursOverdue: 3,
          hoursUntilDeadline: 0,
        },
      ],
      summary: {
        total: 1,
        criticalOverdue: 0,
        overdue: 1,
        approaching: 0,
        ok: 0,
      },
      generatedAt: NOON,
    };
    expect(buildAiIncidentsMonitorHtml({ ...input, locale: "de" })).toContain(
      "Hoch / schwerwiegend",
    );
    const en = buildAiIncidentsMonitorHtml({ ...input, locale: "en" });
    expect(en).toContain("High / serious");
    expect(en).toContain("02/08/2027");
  });

  it("BCMS readiness monitor: plan status and day format per language", () => {
    const input = {
      orgName: "Example Org",
      crises: [],
      bcpIssues: [
        {
          title: "Data centre outage",
          status: "published",
          nextReviewDate: "2027-02-08",
          lastTestedDate: null,
          reviewOverdue: true,
          reviewOverdueDays: 3,
          untested: true,
          testStale: false,
          testAgeDays: null,
        },
      ],
      bcpCount: 2,
      exercisesYtd: 0,
      generatedAt: NOON,
    };
    const de = buildBcmsReadinessMonitorHtml({ ...input, locale: "de" });
    expect(de).toContain("Veröffentlicht");
    expect(de).toContain("08.02.2027");
    expect(de).toContain("nie getestet");
    const en = buildBcmsReadinessMonitorHtml({ ...input, locale: "en" });
    expect(en).toContain("Published");
    expect(en).toContain("02/08/2027");
    expect(en).toContain("never tested");
  });

  it("CAP monitor: status label and due date per language", () => {
    const input = {
      orgName: "Example Org",
      nonconformities: [
        {
          code: "NC-1",
          title: "Missing access review",
          severity: "high",
          status: "open",
          isoClause: "A.5.18",
          dueDate: "2027-02-08",
          level,
          daysOverdue: 2,
          daysUntilDeadline: 0,
        },
      ],
      correctiveActions: [],
      summary: {
        ncTotal: 1,
        ncOverdue: 1,
        ncCriticalOverdue: 0,
        caTotal: 0,
        caOverdue: 0,
        caCriticalOverdue: 0,
      },
      generatedAt: NOON,
    };
    const de = buildCapMonitorHtml({ ...input, locale: "de" });
    expect(de).toContain("<td>Offen</td>");
    expect(de).toContain("08.02.2027");
    expect(de).toContain("2 Tage überfällig");
    const en = buildCapMonitorHtml({ ...input, locale: "en" });
    expect(en).toContain("<td>Open</td>");
    expect(en).toContain("02/08/2027");
    expect(en).toContain("2 days overdue");
  });
});

describe("management review minutes", () => {
  const input = {
    orgName: "Example Org",
    review: {
      title: "Q1 review",
      reviewDate: "2027-02-08",
      status: "completed",
      description: null,
      minutes: null,
      periodStart: null,
      periodEnd: null,
      nextReviewDate: null,
      completedAt: null,
    },
    chairName: "A. Chair",
    participantNames: [],
    items: [
      {
        category: "risks",
        content: "Two new risks",
        decision: null,
        actionElementId: null,
        actionName: null,
        actionStatus: null,
      },
    ],
  };

  it("renders in German", () => {
    const r = buildManagementReviewPdfReport(input, "de");
    expect(r.locale).toBe("de");
    expect(r.title).toBe("Protokoll der Managementbewertung: Q1 review");
    expect(text(r)).toContain("Risikolage");
    expect(text(r)).toContain("Abgeschlossen");
    expect(text(r)).toContain("08.02.2027");
  });

  it("renders in English", () => {
    const r = buildManagementReviewPdfReport(input, "en");
    expect(r.title).toBe("Management review minutes: Q1 review");
    expect(text(r)).toContain("Risk landscape");
    expect(text(r)).toContain("Completed");
    expect(text(r)).toContain("02/08/2027");
  });
});

describe("signature certificate", () => {
  const report = {
    requestId: "req-1",
    documentId: "doc-1",
    documentTitle: "Security policy",
    versionId: "v-1",
    versionLabel: "3.0",
    frozenFileSha256: "a".repeat(64),
    currentFileSha256: null,
    recomputedFileSha256: null,
    fileCheckedAt: null,
    fileIntegrity: "unverifiable",
    fileIntegrityNote: null,
    requestStatus: "completed",
    requestedByName: "R. Requester",
    requestedByUserId: "u-1",
    creatorIsSigner: false,
    links: [],
    chainValid: true,
    valid: false,
    brokenAt: null,
    chainDefects: [],
  } as unknown as SignatureVerificationReport;

  it("renders in German", () => {
    const r = buildSignatureCertificate(
      report,
      "https://example.test/verify",
      "de",
      NOON,
    );
    expect(r.title).toBe("Signatur-Zertifikat");
    expect(text(r)).toContain("Abgeschlossen");
    expect(text(r)).toContain("NICHT PRÜFBAR");
    expect(text(r)).toContain("Erstellt am 08.02.2027");
  });

  it("renders in English", () => {
    const r = buildSignatureCertificate(
      report,
      "https://example.test/verify",
      "en",
      NOON,
    );
    expect(r.title).toBe("Signature certificate");
    expect(text(r)).toContain("Completed");
    expect(text(r)).toContain("NOT CHECKABLE");
    expect(text(r)).toContain("Created on 02/08/2027");
  });
});

describe("ESRS report", () => {
  const input = {
    reportingYear: 2026,
    orgName: "Example Org",
    status: "approved",
    kind: "preview",
    assessmentStatus: "completed",
    topics: [],
    metrics: [
      {
        id: "m1",
        name: "Scope 1",
        unit: "tCO2e",
        datapointCode: "E1-6-01",
        esrsStandard: "E1",
      },
    ],
    measurements: [
      {
        metricId: "m1",
        periodStart: "2026-01-01",
        periodEnd: "2026-12-31",
        value: "1234.5",
        unit: "tCO2e",
        dataQuality: "measured",
        verifiedAt: null,
      },
    ],
    targets: [],
    completeness: {
      totalMandatory: 1,
      covered: 1,
      completenessPercent: 100,
      byStandard: [],
      gaps: [],
      reportingYear: 2026,
      materialityComplete: true,
      materialTopics: [],
    },
  } as unknown as Parameters<typeof buildEsrsReportPdf>[0];

  it("renders in German", () => {
    const r = buildEsrsReportPdf(input, "de");
    expect(r.title).toBe("ESRS-Nachhaltigkeitsbericht 2026");
    expect(text(r)).toContain("Genehmigt");
    expect(text(r)).toContain("Gemessen");
    expect(text(r)).toContain("1.234,5 tCO2e");
    expect(text(r)).toContain("01.01.2026 – 31.12.2026");
  });

  it("renders in English", () => {
    const r = buildEsrsReportPdf(input, "en");
    expect(r.title).toBe("ESRS Sustainability Report 2026");
    expect(text(r)).toContain("Approved");
    expect(text(r)).toContain("Measured");
    expect(text(r)).toContain("1,234.5 tCO2e");
    expect(text(r)).toContain("01/01/2026 – 12/31/2026");
  });
});
