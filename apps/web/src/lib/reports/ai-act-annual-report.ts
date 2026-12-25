// [OP-497] HTML of the AI Act annual compliance report PDF
// (GET /api/v1/ai-act/annual-report/[year]/pdf), in the reader's language.
// Moved out of the route so the document can be tested in both languages
// without rendering a PDF. The section narratives, critical findings and
// highlights are rendered from the structured items of `computeAnnualReport`
// (since OP-506 its only form; the page renders the same keys).

import type {
  AnnualReportInput,
  AnnualReportItem,
  AnnualReportResult,
} from "@grc/shared";
import type { OutputLocale } from "@/lib/output-locale";
import { outputFormatter } from "@/lib/output-i18n";
import {
  commonDocumentText,
  documentText,
  escDoc as esc,
} from "@/lib/reports/document-i18n";

function statusColor(score: number): {
  fg: string;
  bg: string;
  band: "green" | "amber" | "red";
} {
  if (score >= 80) return { fg: "#166534", bg: "#dcfce7", band: "green" };
  if (score >= 60) return { fg: "#854d0e", bg: "#fef9c3", band: "amber" };
  return { fg: "#991b1b", bg: "#fee2e2", band: "red" };
}

type SectionKey = keyof AnnualReportResult["sections"];

export function buildAiActAnnualReportHtml(
  year: number,
  orgName: string,
  report: AnnualReportResult,
  input: AnnualReportInput,
  locale: OutputLocale,
  generatedAt: Date = new Date(),
): string {
  const t = documentText(locale, "aiActAnnual");
  const c = commonDocumentText(locale);
  const f = outputFormatter(locale);
  const now = f.longDate(generatedAt);
  const overall = statusColor(report.overallComplianceScore);
  const period = c("period", {
    from: f.day(`${year}-01-01`),
    to: f.day(`${year}-12-31`),
  });
  const item = (i: AnnualReportItem) => t(`findings.${i.code}`, i.params);

  const sectionCards = (Object.keys(report.sections) as SectionKey[])
    .map((key) => {
      const section = report.sections[key];
      const color = statusColor(section.healthScore);
      return `<div class="section-card">
        <div class="section-card-header">
          <div class="section-card-title">${esc(t(`sections.${key}`))}</div>
          <div class="score-pill" style="background:${color.bg};color:${color.fg}">
            ${section.healthScore}/100
          </div>
        </div>
        <div class="section-card-bar">
          <div class="section-card-bar-fill" style="width:${section.healthScore}%;background:${color.fg}"></div>
        </div>
        <p class="section-card-narrative">${esc(t(`narrative.${key}`, section.params))}</p>
      </div>`;
    })
    .join("");

  const criticalList = report.criticalFindingItems.length
    ? report.criticalFindingItems
        .map((i) => `<li class="critical">${esc(item(i))}</li>`)
        .join("")
    : `<li><em>${esc(t("noCritical"))}</em></li>`;

  const highlightList = report.highlightItems.length
    ? report.highlightItems
        .map((i) => `<li class="highlight">${esc(item(i))}</li>`)
        .join("")
    : `<li><em>${esc(t("noHighlights"))}</em></li>`;

  const metricTable = (
    heading: string,
    rows: Array<[string, string | number, string?]>,
  ) => `<h3>${esc(heading)}</h3>
<table>
  <thead><tr><th>${esc(c("metric"))}</th><th style="text-align:right">${esc(c("value"))}</th></tr></thead>
  <tbody>
${rows
  .map(
    ([label, value, cls]) =>
      `    <tr${cls ? ` class="${cls}"` : ""}><td>${esc(label)}</td><td style="text-align:right">${esc(value)}</td></tr>`,
  )
  .join("\n")}
  </tbody>
</table>`;
  const r = (key: string) => t(`rows.${key}`);
  const n = (v: number) => f.number(v);

  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
<meta charset="UTF-8">
<style>
  @page { size: A4; margin: 2cm; }
  body { font-family: -apple-system, 'Segoe UI', Arial, sans-serif; font-size: 11pt; line-height: 1.55; color: #1a1a1a; }
  h1 { font-size: 24pt; color: #1e3a5f; margin-bottom: 4px; }
  h2 { font-size: 14pt; color: #1e3a5f; border-bottom: 2px solid #1e3a5f; padding-bottom: 4px; margin-top: 28px; page-break-after: avoid; }
  h3 { font-size: 12pt; color: #374151; margin-top: 16px; }
  .cover { text-align: center; padding: 60px 0 40px; }
  .cover h1 { font-size: 28pt; }
  .cover .subtitle { font-size: 14pt; color: #6b7280; margin-top: 8px; }
  .cover .meta { margin-top: 40px; font-size: 11pt; color: #6b7280; }
  .cover .meta td { padding: 4px 12px; border: none; }
  .headline-score { display: flex; align-items: baseline; gap: 12px; margin: 24px 0; }
  .headline-score .big { font-size: 48pt; font-weight: 700; color: #1e3a5f; line-height: 1; }
  .headline-score .suffix { font-size: 14pt; color: #6b7280; }
  .score-pill { display: inline-block; padding: 4px 12px; border-radius: 4px; font-weight: 600; font-size: 10pt; }
  .progress-bar { width: 100%; height: 12px; background: #e5e7eb; border-radius: 6px; overflow: hidden; margin: 12px 0; }
  .progress-bar-fill { height: 100%; }
  .readiness-badge { display: inline-block; padding: 6px 14px; border-radius: 4px; font-weight: 600; font-size: 11pt; margin-top: 12px; }
  ul { list-style: none; padding-left: 0; }
  ul li { padding: 6px 0 6px 18px; position: relative; }
  ul li.critical::before { content: "⚠"; position: absolute; left: 0; color: #dc2626; font-weight: bold; }
  ul li.highlight::before { content: "✓"; position: absolute; left: 0; color: #059669; font-weight: bold; }
  .columns { display: flex; gap: 16px; margin-top: 12px; }
  .column { flex: 1; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; }
  .column h3 { margin-top: 0; }
  .section-card { border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; margin-bottom: 12px; page-break-inside: avoid; }
  .section-card-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .section-card-title { font-weight: 600; font-size: 12pt; color: #1e3a5f; }
  .section-card-bar { width: 100%; height: 6px; background: #e5e7eb; border-radius: 3px; overflow: hidden; margin-bottom: 8px; }
  .section-card-bar-fill { height: 100%; }
  .section-card-narrative { font-size: 10pt; color: #4b5563; margin: 0; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 10pt; }
  th { background: #f1f5f9; color: #1e3a5f; text-align: left; padding: 8px; border: 1px solid #e2e8f0; }
  td { padding: 6px 8px; border: 1px solid #e2e8f0; vertical-align: top; }
  tr:nth-child(even) { background: #f8fafc; }
  .text-red { color: #dc2626; }
  .text-emerald { color: #059669; }
  .text-amber { color: #b45309; }
  .page-break { page-break-before: always; }
  .footer { position: fixed; bottom: 0; left: 0; right: 0; text-align: center; font-size: 8pt; color: #9ca3af; padding-top: 4px; }
</style>
</head>
<body>

<!-- Cover -->
<div class="cover">
  <h1>${esc(t("title"))}</h1>
  <div class="subtitle">${esc(t("subtitle"))}</div>
  <h2 style="border:none;text-align:center;margin-top:32px">${year}</h2>
  <table style="margin:40px auto;width:auto;border:none">
    <tr><td style="font-weight:600">${esc(c("organisation"))}:</td><td>${esc(orgName)}</td></tr>
    <tr><td style="font-weight:600">${esc(c("reportingPeriod"))}:</td><td>${esc(period)}</td></tr>
    <tr><td style="font-weight:600">${esc(c("createdOn"))}:</td><td>${esc(now)}</td></tr>
    <tr>
      <td style="font-weight:600">${esc(t("submissionStatus"))}:</td>
      <td>
        <span class="readiness-badge" style="background:${report.readyForSubmission ? "#dcfce7" : "#fee2e2"};color:${report.readyForSubmission ? "#166534" : "#991b1b"}">
          ${esc(report.readyForSubmission ? t("ready") : t("notReady"))}
        </span>
      </td>
    </tr>
  </table>
</div>

<div class="page-break"></div>

<!-- Overall Score -->
<h2>${esc(t("overallScore"))}</h2>
<p>${esc(t("weighting"))}</p>
<div class="headline-score">
  <span class="big">${report.overallComplianceScore}</span>
  <span class="suffix">/ 100</span>
  <span class="score-pill" style="margin-left:auto;background:${overall.bg};color:${overall.fg}">${esc(c(`scoreBand.${overall.band}`))}</span>
</div>
<div class="progress-bar"><div class="progress-bar-fill" style="width:${report.overallComplianceScore}%;background:${overall.fg}"></div></div>

<!-- Critical + Highlights -->
<div class="columns">
  <div class="column">
    <h3 style="color:#dc2626">${esc(t("criticalFindings", { count: report.criticalFindingItems.length }))}</h3>
    <ul>${criticalList}</ul>
  </div>
  <div class="column">
    <h3 style="color:#059669">${esc(t("highlights", { count: report.highlightItems.length }))}</h3>
    <ul>${highlightList}</ul>
  </div>
</div>

<!-- Section Breakdown -->
<h2>${esc(t("sectionsDetail"))}</h2>
${sectionCards}

<div class="page-break"></div>

<!-- Raw Input -->
<h2>${esc(t("drillDown"))}</h2>
<p>${esc(t("drillDownIntro"))}</p>

${metricTable(t("tables.systems"), [
  [r("total"), n(input.systems.total)],
  [r("highRisk"), n(input.systems.byRisk.high)],
  [r("unacceptable"), n(input.systems.byRisk.unacceptable), "text-red"],
  [r("limited"), n(input.systems.byRisk.limited)],
  [r("minimal"), n(input.systems.byRisk.minimal)],
  [r("compliant"), n(input.systems.compliant), "text-emerald"],
  [r("nonCompliant"), n(input.systems.nonCompliant), "text-red"],
  [r("inAssessment"), n(input.systems.inAssessment)],
])}

${metricTable(t("tables.conformity"), [
  [r("completed"), n(input.conformityAssessments.completed)],
  [r("passed"), n(input.conformityAssessments.passed), "text-emerald"],
  [r("failed"), n(input.conformityAssessments.failed), "text-red"],
  [r("pending"), n(input.conformityAssessments.pending)],
])}

${metricTable(t("tables.incidents"), [
  [r("reported"), n(input.incidents.totalReported)],
  [r("serious"), n(input.incidents.seriousIncidents)],
  [
    r("overdueNotifications"),
    n(input.incidents.overdueNotifications),
    "text-red",
  ],
  [
    r("avgNotify"),
    input.incidents.averageTimeToNotifyHours === null
      ? "-"
      : n(input.incidents.averageTimeToNotifyHours),
  ],
])}

${metricTable(t("tables.fria"), [
  [r("required"), n(input.fria.required)],
  [r("completed"), n(input.fria.completed)],
  [r("approved"), n(input.fria.approved), "text-emerald"],
])}

${metricTable(t("tables.qms"), [
  [r("avgMaturity"), f.percent(input.qms.avgMaturity)],
  [r("ceReady"), n(input.qms.readyForCe), "text-emerald"],
  [r("notCeReady"), n(input.qms.notReadyForCe), "text-amber"],
])}

${metricTable(t("tables.gpai"), [
  [r("total"), n(input.gpai.total)],
  [r("systemic"), n(input.gpai.systemic), "text-amber"],
])}

${metricTable(t("tables.corrective"), [
  [r("open"), n(input.correctiveActions.open)],
  [r("closed"), n(input.correctiveActions.closed), "text-emerald"],
  [r("overdue"), n(input.correctiveActions.overdue), "text-red"],
])}

<div class="footer">${esc(c("confidential", { date: now }))}</div>

</body>
</html>`;
}
