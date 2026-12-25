// [OP-497] HTML of the DPIA PDF (GET /api/v1/dpms/dpia/[id]/export-pdf), in
// the reader's language: headings and field labels from
// `serverOutput.documents.dpia`, status and legal basis from the catalogue
// vocabularies the DPMS pages use, dates and amounts in the locale's format.

import type { OutputLocale } from "@/lib/output-locale";
import { outputFormatter } from "@/lib/output-i18n";
import {
  commonDocumentText,
  documentText,
  escDoc as esc,
  vocabularyLabel,
} from "@/lib/reports/document-i18n";

function riskColor(score: number | null): string {
  if (!score) return "#6b7280";
  if (score >= 20) return "#dc2626";
  if (score >= 12) return "#ea580c";
  if (score >= 6) return "#ca8a04";
  return "#16a34a";
}

function dateValue(v: unknown): string | Date | null {
  return v instanceof Date || typeof v === "string" ? v : null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}

export function buildDpiaReportHtml(
  data: Record<string, unknown>,
  risks: Record<string, unknown>[],
  measures: Record<string, unknown>[],
  orgName: string,
  locale: OutputLocale,
  generatedAt: Date = new Date(),
): string {
  const t = documentText(locale, "dpia");
  const c = commonDocumentText(locale);
  const f = outputFormatter(locale);
  const title = esc(str(data.title));
  const now = f.longDate(generatedAt);
  const status = str(data.status);
  const statusText = esc(
    vocabularyLabel(locale, ["dpms.dpia.status", "enums.status"], status),
  );
  const notSpecified = `<em>${esc(c("notSpecified"))}</em>`;
  const notFilled = `<em>${esc(c("notFilled"))}</em>`;
  const legalBasis = data.legalBasis
    ? esc(vocabularyLabel(locale, ["enums.legalBasis"], str(data.legalBasis)))
    : notSpecified;

  const transferRows = Array.isArray(data.thirdCountryTransfers)
    ? (
        data.thirdCountryTransfers as Array<{
          country: string;
          legalBasis: string;
          safeguards: string;
        }>
      )
        .map(
          (tr) =>
            `<tr><td>${esc(tr.country)}</td><td>${esc(vocabularyLabel(locale, ["enums.transferMechanism", "enums.legalBasis"], tr.legalBasis))}</td><td>${esc(tr.safeguards)}</td></tr>`,
        )
        .join("")
    : "";

  const riskRows = risks
    .map((r) => {
      const score = r.risk_score as number | null;
      const color = riskColor(score);
      return `<tr>
        <td>${esc(str(r.description))}</td>
        <td style="text-align:center">${esc(str(r.numeric_likelihood ?? "-"))}</td>
        <td style="text-align:center">${esc(str(r.numeric_impact ?? "-"))}</td>
        <td style="text-align:center;font-weight:bold;color:${color}">${esc(str(score ?? "-"))}</td>
        <td>${esc(r.erm_risk_id ? c("yes") : c("no"))}</td>
      </tr>`;
    })
    .join("");

  const measureRows = measures
    .map((m) => {
      const linkedRisk = m.riskId ? risks.find((r) => r.id === m.riskId) : null;
      const riskLabel = linkedRisk
        ? esc(str(linkedRisk.description).substring(0, 60)) + "..."
        : esc(t("dpiaWide"));
      const cost = m.costOnetime
        ? f.currency(str(m.costOnetime), str(m.costCurrency) || "EUR")
        : "-";
      return `<tr>
        <td>${esc(str(m.description))}</td>
        <td>${riskLabel}</td>
        <td>${esc(str(m.implementationTimeline)) || "-"}</td>
        <td style="text-align:right">${esc(cost)}</td>
      </tr>`;
    })
    .join("");

  const tags = (v: unknown) =>
    Array.isArray(v)
      ? (v as string[])
          .map((x) => `<span class="tag">${esc(x)}</span>`)
          .join(" ")
      : notSpecified;
  const recipientList = Array.isArray(data.recipients)
    ? (data.recipients as string[]).map((r) => `<li>${esc(r)}</li>`).join("")
    : `<li>${notSpecified}</li>`;
  const badgeClass =
    status === "approved"
      ? "approved"
      : status === "pending_dpo_review"
        ? "pending"
        : status === "rejected"
          ? "rejected"
          : "draft";

  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
<meta charset="UTF-8">
<style>
  @page { size: A4; margin: 2cm; }
  body { font-family: -apple-system, 'Segoe UI', Arial, sans-serif; font-size: 11pt; line-height: 1.6; color: #1a1a1a; }
  h1 { font-size: 22pt; color: #1e3a5f; margin-bottom: 4px; }
  h2 { font-size: 14pt; color: #1e3a5f; border-bottom: 2px solid #1e3a5f; padding-bottom: 4px; margin-top: 28px; }
  h3 { font-size: 12pt; color: #374151; margin-top: 16px; }
  .cover { text-align: center; padding: 60px 0 40px; }
  .cover h1 { font-size: 28pt; }
  .cover .subtitle { font-size: 14pt; color: #6b7280; margin-top: 8px; }
  .cover .meta { margin-top: 40px; font-size: 11pt; color: #6b7280; }
  .cover .meta td { padding: 4px 12px; }
  .status-badge { display: inline-block; padding: 4px 12px; border-radius: 4px; font-weight: 600; font-size: 10pt; }
  .status-approved { background: #dcfce7; color: #166534; }
  .status-pending { background: #fef9c3; color: #854d0e; }
  .status-draft { background: #f3f4f6; color: #374151; }
  .status-rejected { background: #fee2e2; color: #991b1b; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 10pt; }
  th { background: #f1f5f9; color: #1e3a5f; text-align: left; padding: 8px; border: 1px solid #e2e8f0; }
  td { padding: 8px; border: 1px solid #e2e8f0; vertical-align: top; }
  tr:nth-child(even) { background: #f8fafc; }
  .tag { display: inline-block; background: #e0e7ff; color: #3730a3; padding: 2px 8px; border-radius: 12px; font-size: 9pt; margin: 2px; }
  .field-label { font-weight: 600; color: #374151; margin-bottom: 2px; }
  .field-value { margin-bottom: 12px; }
  .section-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 16px; margin: 12px 0; }
  .page-break { page-break-before: always; }
  .footer { position: fixed; bottom: 0; left: 0; right: 0; text-align: center; font-size: 8pt; color: #9ca3af; border-top: 1px solid #e5e7eb; padding-top: 4px; }
  .risk-high { color: #dc2626; font-weight: bold; }
  .risk-medium { color: #ca8a04; }
  .risk-low { color: #16a34a; }
  .opinion-box { background: #eff6ff; border-left: 4px solid #3b82f6; padding: 16px; margin: 12px 0; }
</style>
</head>
<body>

<!-- Cover Page -->
<div class="cover">
  <h1>${esc(t("title"))}</h1>
  <div class="subtitle">${esc(t("subtitle"))}</div>
  <h2 style="border:none;text-align:center;margin-top:32px">${title}</h2>
  <table style="margin:40px auto;width:auto;border:none">
    <tr><td style="border:none;text-align:right;font-weight:600">${esc(c("organisation"))}:</td><td style="border:none">${esc(orgName)}</td></tr>
    <tr><td style="border:none;text-align:right;font-weight:600">${esc(c("status"))}:</td><td style="border:none"><span class="status-badge status-${badgeClass}">${statusText}</span></td></tr>
    <tr><td style="border:none;text-align:right;font-weight:600">${esc(c("createdOn"))}:</td><td style="border:none">${esc(f.date(dateValue(data.createdAt)) || "-")}</td></tr>
    <tr><td style="border:none;text-align:right;font-weight:600">${esc(c("exportedOn"))}:</td><td style="border:none">${esc(now)}</td></tr>
  </table>
</div>

<div class="page-break"></div>

<!-- Section 1: Systematic Description -->
<h2>${esc(t("s1"))}</h2>
<div class="field-label">${esc(t("systematicDescription"))}</div>
<div class="field-value">${esc(str(data.systematicDescription)) || esc(str(data.processingDescription)) || notFilled}</div>

${
  data.processingDescription && data.systematicDescription
    ? `
<div class="field-label">${esc(t("processingDescription"))}</div>
<div class="field-value">${esc(str(data.processingDescription))}</div>
`
    : ""
}

<!-- Section 2: Legal Basis -->
<h2>${esc(t("s2"))}</h2>
<div class="field-label">${esc(t("legalBasis"))}</div>
<div class="field-value">${legalBasis}</div>

<div class="field-label">${esc(t("necessity"))}</div>
<div class="field-value">${esc(str(data.necessityAssessment)) || notFilled}</div>

<div class="field-label">${esc(t("dpoConsultation"))}</div>
<div class="field-value">${esc(data.dpoConsultationRequired ? c("yes") : c("no"))}</div>

<!-- Section 3: Data Categories -->
<h2>${esc(t("s3"))}</h2>
<div class="field-label">${esc(t("dataCategories"))}</div>
<div class="field-value">${tags(data.dataCategories)}</div>

<div class="field-label">${esc(t("subjectCategories"))}</div>
<div class="field-value">${tags(data.dataSubjectCategories)}</div>

<div class="field-label">${esc(t("recipients"))}</div>
<ul>${recipientList}</ul>

<!-- Section 4: Third Country Transfers -->
${
  transferRows
    ? `
<h2>${esc(t("s4"))}</h2>
<table>
  <thead><tr><th>${esc(t("country"))}</th><th>${esc(t("legalBasis"))}</th><th>${esc(t("safeguards"))}</th></tr></thead>
  <tbody>${transferRows}</tbody>
</table>
`
    : `<h2>${esc(t("s4"))}</h2><p><em>${esc(t("noTransfers"))}</em></p>`
}

<!-- Section 5: Retention -->
<h2>${esc(t("s5"))}</h2>
<div class="field-value">${esc(str(data.retentionPeriod)) || notSpecified}</div>

<div class="page-break"></div>

<!-- Section 6: Risk Analysis -->
<h2>${esc(t("s6"))}</h2>
<p>${esc(t("risksCount", { count: f.number(risks.length) }))}</p>
<table>
  <thead><tr><th style="width:45%">${esc(t("riskDescription"))}</th><th style="width:12%;text-align:center">${esc(t("likelihood"))}</th><th style="width:12%;text-align:center">${esc(t("impact"))}</th><th style="width:12%;text-align:center">${esc(t("riskScore"))}</th><th style="width:10%">${esc(t("inErm"))}</th></tr></thead>
  <tbody>${riskRows || `<tr><td colspan='5'><em>${esc(t("noRisks"))}</em></td></tr>`}</tbody>
</table>

<!-- Section 7: Measures -->
<h2>${esc(t("s7"))}</h2>
<p>${esc(t("measuresCount", { count: f.number(measures.length) }))}</p>
<table>
  <thead><tr><th style="width:40%">${esc(t("measure"))}</th><th style="width:25%">${esc(t("linkedRisk"))}</th><th style="width:15%">${esc(t("timeline"))}</th><th style="width:20%;text-align:right">${esc(t("oneTimeCost"))}</th></tr></thead>
  <tbody>${measureRows || `<tr><td colspan='4'><em>${esc(t("noMeasures"))}</em></td></tr>`}</tbody>
</table>

<div class="page-break"></div>

<!-- Section 8: DPO Consultation -->
<h2>${esc(t("s8"))}</h2>
${
  data.dpoOpinion
    ? `
<div class="opinion-box">
  <div class="field-label">${esc(t("dpoOpinion"))}</div>
  <div>${esc(str(data.dpoOpinion))}</div>
</div>
`
    : `<p><em>${esc(t("noOpinion"))}</em></p>`
}

${
  data.consultationResult
    ? `
<div class="field-label">${esc(t("consultationResult"))}</div>
<div class="field-value">${esc(str(data.consultationResult))}</div>
`
    : ""
}

${
  data.consultationDate
    ? `
<div class="field-label">${esc(t("consultationDate"))}</div>
<div class="field-value">${esc(f.day(dateValue(data.consultationDate)))}</div>
`
    : ""
}

<!-- Section 9: Sign-Off -->
<h2>${esc(t("s9"))}</h2>
<div class="section-box">
${
  data.signOffName
    ? `
  <div class="field-label">${esc(t("approvedBy"))}</div>
  <div class="field-value">${esc(str(data.signOffName))}</div>
  <div class="field-label">${esc(c("status"))}</div>
  <div class="field-value"><span class="status-badge status-approved">${statusText}</span></div>
`
    : `
  <div class="field-value"><em>${esc(t("pendingApproval"))}</em></div>
  <div class="field-label">${esc(t("currentStatus"))}</div>
  <div class="field-value"><span class="status-badge status-${status === "rejected" ? "rejected" : "pending"}">${statusText}</span></div>
`
}
</div>

${
  data.nextReviewDate
    ? `
<div class="field-label">${esc(t("nextReview"))}</div>
<div class="field-value">${esc(f.day(dateValue(data.nextReviewDate)))}</div>
`
    : ""
}

<div class="footer">${esc(c("confidential", { date: now }))}</div>

</body>
</html>`;
}
