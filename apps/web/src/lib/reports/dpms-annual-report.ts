// [OP-497] HTML of the DPMS annual compliance report PDF
// (GET /api/v1/dpms/annual-report/[year]/pdf), in the reader's language.
// Request types and breach severities are shown with their catalogue labels.

import type { OutputLocale } from "@/lib/output-locale";
import { outputFormatter } from "@/lib/output-i18n";
import {
  commonDocumentText,
  documentText,
  escDoc as esc,
  vocabularyLabel,
} from "@/lib/reports/document-i18n";

export interface DpmsAnnualReportData {
  year: number;
  orgName: string;
  complianceScore: number;
  ropa: { total: number; active: number; percentage: number };
  dpia: { total: number; approved: number };
  dsr: {
    total: number;
    timely: number;
    late: number;
    percentage: number;
    byType: Record<string, number>;
  };
  breach: {
    total: number;
    onTime: number;
    late: number;
    percentage: number;
    bySeverity: Record<string, number>;
  };
  tia: number;
  consent: { collected: number; withdrawn: number; withdrawalRate: number };
  retention: { executions: number };
  avv: { active: number };
  pbd: { total: number };
}

function statusColor(score: number): {
  fg: string;
  bg: string;
  band: "green" | "amber" | "red";
} {
  if (score >= 80) return { fg: "#166534", bg: "#dcfce7", band: "green" };
  if (score >= 60) return { fg: "#854d0e", bg: "#fef9c3", band: "amber" };
  return { fg: "#991b1b", bg: "#fee2e2", band: "red" };
}

export function buildDpmsAnnualReportHtml(
  d: DpmsAnnualReportData,
  locale: OutputLocale,
  generatedAt: Date = new Date(),
): string {
  const t = documentText(locale, "dpmsAnnual");
  const c = commonDocumentText(locale);
  const f = outputFormatter(locale);
  const now = f.longDate(generatedAt);
  const overall = statusColor(d.complianceScore);
  const n = (v: number) => f.number(v);
  const pct = (v: number) => f.percent(v);
  const period = c("period", {
    from: f.day(`${d.year}-01-01`),
    to: f.day(`${d.year}-12-31`),
  });

  const dsrByType = Object.entries(d.dsr.byType)
    .map(
      ([k, v]) =>
        `<tr><td>${esc(vocabularyLabel(locale, ["enums.dsrType"], k))}</td><td style="text-align:right">${n(v)}</td></tr>`,
    )
    .join("");
  const breachBySev = Object.entries(d.breach.bySeverity)
    .map(
      ([k, v]) =>
        `<tr><td>${esc(vocabularyLabel(locale, ["enums.severity"], k))}</td><td style="text-align:right">${n(v)}</td></tr>`,
    )
    .join("");
  const row = (label: string, value: string) =>
    `<tr><td>${esc(label)}</td><td style="text-align:right">${esc(value)}</td></tr>`;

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
  .cover table { margin: 40px auto; width: auto; border: none; }
  .cover td { padding: 4px 12px; border: none; }
  .headline-score { display: flex; align-items: baseline; gap: 12px; margin: 24px 0; }
  .headline-score .big { font-size: 48pt; font-weight: 700; color: #1e3a5f; line-height: 1; }
  .headline-score .suffix { font-size: 14pt; color: #6b7280; }
  .score-pill { display: inline-block; padding: 4px 12px; border-radius: 4px; font-weight: 600; font-size: 10pt; }
  .progress-bar { width: 100%; height: 12px; background: #e5e7eb; border-radius: 6px; overflow: hidden; margin: 12px 0; }
  .progress-bar-fill { height: 100%; }
  .columns { display: flex; gap: 16px; margin-top: 12px; }
  .column { flex: 1; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; }
  .column h3 { margin-top: 0; }
  .kpi-row { display: flex; gap: 12px; margin: 16px 0; }
  .kpi { flex: 1; padding: 12px; border: 1px solid #e2e8f0; border-radius: 6px; }
  .kpi-label { font-size: 9pt; color: #6b7280; text-transform: uppercase; }
  .kpi-value { font-size: 22pt; font-weight: 700; color: #1e3a5f; }
  .kpi-suffix { font-size: 10pt; color: #6b7280; margin-left: 4px; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 10pt; }
  th { background: #f1f5f9; color: #1e3a5f; text-align: left; padding: 8px; border: 1px solid #e2e8f0; }
  td { padding: 6px 8px; border: 1px solid #e2e8f0; vertical-align: top; }
  tr:nth-child(even) { background: #f8fafc; }
  .page-break { page-break-before: always; }
  .footer { position: fixed; bottom: 0; left: 0; right: 0; text-align: center; font-size: 8pt; color: #9ca3af; padding-top: 4px; }
</style>
</head>
<body>

<!-- Cover -->
<div class="cover">
  <h1>${esc(t("title"))}</h1>
  <div class="subtitle">${esc(t("subtitle"))}</div>
  <h2 style="border:none;text-align:center;margin-top:32px">${d.year}</h2>
  <table>
    <tr><td style="font-weight:600">${esc(c("organisation"))}:</td><td>${esc(d.orgName)}</td></tr>
    <tr><td style="font-weight:600">${esc(c("reportingPeriod"))}:</td><td>${esc(period)}</td></tr>
    <tr><td style="font-weight:600">${esc(c("createdOn"))}:</td><td>${esc(now)}</td></tr>
  </table>
</div>

<div class="page-break"></div>

<!-- Overall Score -->
<h2>${esc(t("overallScore"))}</h2>
<p>${esc(t("weighting"))}</p>
<div class="headline-score">
  <span class="big">${d.complianceScore}</span>
  <span class="suffix">/ 100</span>
  <span class="score-pill" style="margin-left:auto;background:${overall.bg};color:${overall.fg}">${esc(c(`scoreBand.${overall.band}`))}</span>
</div>
<div class="progress-bar"><div class="progress-bar-fill" style="width:${d.complianceScore}%;background:${overall.fg}"></div></div>

<!-- Headline KPIs -->
<div class="kpi-row">
  <div class="kpi">
    <div class="kpi-label">${esc(t("kpiRopaCoverage"))}</div>
    <div><span class="kpi-value">${esc(pct(d.ropa.percentage))}</span></div>
    <div style="font-size:9pt;color:#6b7280">${esc(t("activeOf", { active: n(d.ropa.active), total: n(d.ropa.total) }))}</div>
  </div>
  <div class="kpi">
    <div class="kpi-label">${esc(t("kpiDsrTimeliness"))}</div>
    <div><span class="kpi-value">${esc(pct(d.dsr.percentage))}</span></div>
    <div style="font-size:9pt;color:#6b7280">${esc(t("timelyLate", { timely: n(d.dsr.timely), late: n(d.dsr.late) }))}</div>
  </div>
  <div class="kpi">
    <div class="kpi-label">${esc(t("kpiBreach72h"))}</div>
    <div><span class="kpi-value">${esc(pct(d.breach.percentage))}</span></div>
    <div style="font-size:9pt;color:#6b7280">${esc(t("timelyLate", { timely: n(d.breach.onTime), late: n(d.breach.late) }))}</div>
  </div>
</div>

<!-- RoPA Section -->
<h2>${esc(t("ropaHeading"))}</h2>
<table>
  ${row(t("ropaEntries"), n(d.ropa.total))}
  ${row(t("active"), n(d.ropa.active))}
  ${row(t("coverageRate"), pct(d.ropa.percentage))}
</table>

<!-- DPIA Section -->
<h2>${esc(t("dpiaHeading"))}</h2>
<table>
  ${row(c("total"), n(d.dpia.total))}
  ${row(t("approved"), n(d.dpia.approved))}
</table>

<!-- DSR Section -->
<h2>${esc(t("dsrHeading"))}</h2>
<table>
  ${row(c("total"), n(d.dsr.total))}
  ${row(t("within30Days"), n(d.dsr.timely))}
  ${row(t("answeredLate"), n(d.dsr.late))}
</table>

<h3>${esc(t("byRequestType"))}</h3>
<table><thead><tr><th>${esc(t("type"))}</th><th style="text-align:right">${esc(t("count"))}</th></tr></thead><tbody>${dsrByType || `<tr><td colspan="2"><em>${esc(t("noDsr"))}</em></td></tr>`}</tbody></table>

<div class="page-break"></div>

<!-- Breach Section -->
<h2>${esc(t("breachHeading"))}</h2>
<table>
  ${row(c("total"), n(d.breach.total))}
  ${row(t("within72h"), n(d.breach.onTime))}
  ${row(t("reportedLate"), n(d.breach.late))}
</table>

<h3>${esc(t("bySeverity"))}</h3>
<table><thead><tr><th>${esc(c("severity"))}</th><th style="text-align:right">${esc(t("count"))}</th></tr></thead><tbody>${breachBySev || `<tr><td colspan="2"><em>${esc(t("noBreach"))}</em></td></tr>`}</tbody></table>

<!-- Other Workflows -->
<h2>${esc(t("otherHeading"))}</h2>
<table>
  ${row(t("tia"), n(d.tia))}
  ${row(t("consentCollected"), n(d.consent.collected))}
  ${row(t("consentWithdrawn"), `${n(d.consent.withdrawn)} (${pct(d.consent.withdrawalRate)})`)}
  ${row(t("retention"), n(d.retention.executions))}
  ${row(t("avv"), n(d.avv.active))}
  ${row(t("pbd"), n(d.pbd.total))}
</table>

<div class="footer">${esc(c("confidential", { date: now }))}</div>

</body>
</html>`;
}
