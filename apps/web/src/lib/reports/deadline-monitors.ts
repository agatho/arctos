// [OP-497] HTML of the four deadline-monitor PDFs, in the reader's language:
//   AI Act incidents (Art. 73)      GET /api/v1/ai-act/incidents-monitor/pdf
//   DPMS deadlines (DSR, breaches)  GET /api/v1/dpms/deadline-monitor/pdf
//   BCMS readiness (DORA, BCPs)     GET /api/v1/bcms/readiness-monitor/pdf
//   ISMS corrective actions (CAP)   GET /api/v1/isms/cap-monitor/pdf
// The routes aggregate; these builders only render, so both languages can be
// tested without a database. Timestamps and dates follow the locale; stored
// values (severity, status, request type) go through the catalogue.

import { STANDARD_PDF_CSS } from "@/lib/pdf";
import type { OutputLocale } from "@/lib/output-locale";
import { outputFormatter } from "@/lib/output-i18n";
import {
  commonDocumentText,
  documentText,
  escDoc as esc,
  escalationLabel,
  vocabularyLabel,
  type EscalationLevel,
} from "@/lib/reports/document-i18n";

function badge(level: EscalationLevel): string {
  return `badge-${level.replace("_", "-")}`;
}

function shell(locale: OutputLocale, body: string): string {
  return `<!DOCTYPE html>
<html lang="${locale}"><head><meta charset="UTF-8"><style>${STANDARD_PDF_CSS}</style></head><body>
${body}
</body></html>`;
}

function kpiCards(
  cards: Array<{ value: string | number; label: string; tone: string }>,
): string {
  return `<div class="kpi-grid">
${cards
  .map(
    (k) =>
      `  <div class="kpi-card ${k.tone}"><div class="kpi-value">${esc(k.value)}</div><div class="kpi-label">${esc(k.label)}</div></div>`,
  )
  .join("\n")}
</div>`;
}

function levelSummary(
  locale: OutputLocale,
  s: {
    criticalOverdue: number;
    overdue: number;
    approaching: number;
    ok: number;
  },
): string {
  return kpiCards([
    {
      value: s.criticalOverdue,
      label: escalationLabel(locale, "critical_overdue"),
      tone: s.criticalOverdue > 0 ? "red" : "",
    },
    {
      value: s.overdue,
      label: escalationLabel(locale, "overdue"),
      tone: s.overdue > 0 ? "red" : "",
    },
    {
      value: s.approaching,
      label: escalationLabel(locale, "approaching"),
      tone: s.approaching > 0 ? "amber" : "",
    },
    { value: s.ok, label: escalationLabel(locale, "none"), tone: "green" },
  ]);
}

function table(headers: string[], rows: string): string {
  return `<table>
  <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
  <tbody>${rows}</tbody>
</table>`;
}

// ─── AI Act incidents ───────────────────────────────────────────

interface AiIncidentMonitorRow {
  title: string;
  severity: string | null;
  isSerious: boolean;
  detectedAt: Date;
  deadlineAt: Date;
  level: EscalationLevel;
  isNotified: boolean;
  isOverdue: boolean;
  hoursOverdue: number | null;
  hoursUntilDeadline: number | null;
}

export function buildAiIncidentsMonitorHtml(input: {
  orgName: string;
  rows: AiIncidentMonitorRow[];
  summary: {
    total: number;
    criticalOverdue: number;
    overdue: number;
    approaching: number;
    ok: number;
  };
  locale: OutputLocale;
  /** [OP-506] The organisation's zone for timestamps. */
  timeZone?: string;
  generatedAt?: Date;
}): string {
  const { locale } = input;
  const t = documentText(locale, "aiIncidentsMonitor");
  const c = commonDocumentText(locale);
  const f = outputFormatter(locale, input.timeZone);
  const now = f.dateTime(input.generatedAt ?? new Date());

  const rows = input.rows
    .map((e) => {
      const due = e.isNotified
        ? `<span class="text-emerald">${esc(c("notified"))}</span>`
        : e.isOverdue
          ? `<span class="text-red">${esc(c("hoursOverdue", { hours: f.number(e.hoursOverdue ?? 0) }))}</span>`
          : e.hoursUntilDeadline !== null
            ? esc(
                c("hoursRemaining", { hours: f.number(e.hoursUntilDeadline) }),
              )
            : "-";
      const severity = vocabularyLabel(locale, ["enums.severity"], e.severity);
      return `<tr>
            <td>${esc(e.title)}</td>
            <td>${esc(severity)}${e.isSerious ? ` / ${esc(t("serious"))}` : ""}</td>
            <td>${esc(f.dateTime(e.detectedAt))}</td>
            <td>${esc(f.dateTime(e.deadlineAt))}</td>
            <td><span class="badge ${badge(e.level)}">${esc(escalationLabel(locale, e.level))}</span></td>
            <td>${due}</td>
          </tr>`;
    })
    .join("");

  return shell(
    locale,
    `<div class="cover">
  <h1>${esc(t("title"))}</h1>
  <div class="subtitle">${esc(t("subtitle", { org: input.orgName }))}</div>
  <div style="margin-top:20px;font-size:10pt;color:#6b7280">${esc(c("exportedAt", { date: now }))}</div>
</div>

<h2>${esc(c("summary"))}</h2>
${levelSummary(locale, input.summary)}

<h2>${esc(t("incidents", { count: input.summary.total }))}</h2>
${
  rows
    ? table(
        [
          c("title"),
          c("severity"),
          t("detected"),
          t("deadline"),
          c("status"),
          c("remaining"),
        ],
        rows,
      )
    : `<div class="empty">${esc(t("empty"))}</div>`
}

<div class="footer">${esc(c("confidential", { date: now }))}</div>`,
  );
}

// ─── DPMS deadlines ─────────────────────────────────────────────

interface DpmsDeadlineMonitorRow {
  kind: "dsr" | "breach";
  /** DSR: the request type; breach: unused. */
  requestType?: string | null;
  /** DSR: the data subject's name; breach: the title. */
  title: string | null;
  status: string;
  createdAt: Date;
  deadlineAt: Date | null;
  level: EscalationLevel;
  isClosed: boolean;
  hoursOverdue: number | null;
  hoursUntilDeadline: number | null;
}

export function buildDpmsDeadlineMonitorHtml(input: {
  orgName: string;
  rows: DpmsDeadlineMonitorRow[];
  summary: {
    total: number;
    criticalOverdue: number;
    overdue: number;
    approaching: number;
    ok: number;
  };
  locale: OutputLocale;
  /** [OP-506] The organisation's zone for timestamps. */
  timeZone?: string;
  generatedAt?: Date;
}): string {
  const { locale } = input;
  const t = documentText(locale, "dpmsDeadlineMonitor");
  const c = commonDocumentText(locale);
  const f = outputFormatter(locale, input.timeZone);
  const now = f.dateTime(input.generatedAt ?? new Date());

  const rows = input.rows
    .map((i) => {
      const rest = i.isClosed
        ? `<span class="text-emerald">${esc(c("closed"))}</span>`
        : i.hoursOverdue
          ? `<span class="text-red">${esc(c("hoursOverdue", { hours: f.number(i.hoursOverdue) }))}</span>`
          : i.hoursUntilDeadline !== null
            ? esc(
                c("hoursRemaining", { hours: f.number(i.hoursUntilDeadline) }),
              )
            : "-";
      const title =
        i.kind === "dsr"
          ? `${vocabularyLabel(locale, ["enums.dsrType"], i.requestType ?? null)} — ${i.title ?? t("noName")}`
          : (i.title ?? "");
      const status = vocabularyLabel(
        locale,
        i.kind === "dsr"
          ? ["dpms.dsr.status", "enums.status"]
          : ["dpms.breaches.status", "enums.status"],
        i.status,
      );
      return `<tr>
            <td>${esc(i.kind === "dsr" ? t("kindDsr") : t("kindBreach"))}</td>
            <td>${esc(title)}</td>
            <td>${esc(status)}</td>
            <td>${esc(f.dateTime(i.createdAt))}</td>
            <td>${esc(i.deadlineAt ? f.dateTime(i.deadlineAt) : "-")}</td>
            <td><span class="badge ${badge(i.level)}">${esc(escalationLabel(locale, i.level))}</span></td>
            <td>${rest}</td>
          </tr>`;
    })
    .join("");

  return shell(
    locale,
    `<div class="cover">
  <h1>${esc(t("title"))}</h1>
  <div class="subtitle">${esc(t("subtitle", { org: input.orgName }))}</div>
  <div style="margin-top:20px;font-size:10pt;color:#6b7280">${esc(c("exportedAt", { date: now }))}</div>
</div>

<h2>${esc(c("summary"))}</h2>
${levelSummary(locale, input.summary)}

<h2>${esc(t("items", { count: input.summary.total }))}</h2>
${
  rows
    ? table(
        [
          t("type"),
          c("title"),
          c("status"),
          t("recorded"),
          t("deadline"),
          c("escalationHeader"),
          c("remaining"),
        ],
        rows,
      )
    : `<div class="empty">${esc(t("empty"))}</div>`
}

<div class="footer">${esc(c("confidential", { date: now }))}</div>`,
  );
}

// ─── BCMS readiness ─────────────────────────────────────────────

interface BcmsActiveCrisisRow {
  name: string;
  severity: string | null;
  activatedAt: Date | null;
  earlyWarningDueAt: Date;
  earlyWarningOverdue: boolean;
  intermediateReportDueAt: Date;
  intermediateOverdue: boolean;
  finalReportDueAt: Date;
  finalOverdue: boolean;
  nextDeadlineLabel: "early_warning" | "intermediate" | "final" | "none";
}

interface BcmsBcpIssueRow {
  title: string;
  status: string;
  nextReviewDate: string | null;
  lastTestedDate: string | null;
  reviewOverdue: boolean;
  reviewOverdueDays: number | null;
  untested: boolean;
  testStale: boolean;
  testAgeDays: number | null;
}

export function buildBcmsReadinessMonitorHtml(input: {
  orgName: string;
  crises: BcmsActiveCrisisRow[];
  bcpIssues: BcmsBcpIssueRow[];
  bcpCount: number;
  exercisesYtd: number;
  locale: OutputLocale;
  /** [OP-506] The organisation's zone for timestamps. */
  timeZone?: string;
  generatedAt?: Date;
}): string {
  const { locale } = input;
  const t = documentText(locale, "bcmsReadinessMonitor");
  const c = commonDocumentText(locale);
  const f = outputFormatter(locale, input.timeZone);
  const now = f.dateTime(input.generatedAt ?? new Date());
  const exerciseGap = input.exercisesYtd === 0;
  const ready =
    input.crises.length === 0 && input.bcpIssues.length === 0 && !exerciseGap;

  const crisesHtml = input.crises
    .map(
      (cr) => `<tr>
          <td>${esc(cr.name)}</td>
          <td>${esc(vocabularyLabel(locale, ["enums.severity"], cr.severity))}</td>
          <td>${esc(cr.activatedAt ? f.dateTime(cr.activatedAt) : "-")}</td>
          <td class="${cr.earlyWarningOverdue ? "text-red" : ""}">${esc(f.dateTime(cr.earlyWarningDueAt))}</td>
          <td class="${cr.intermediateOverdue ? "text-red" : ""}">${esc(f.dateTime(cr.intermediateReportDueAt))}</td>
          <td class="${cr.finalOverdue ? "text-red" : ""}">${esc(f.dateTime(cr.finalReportDueAt))}</td>
          <td>${esc(t(`nextDeadline.${cr.nextDeadlineLabel}`))}</td>
        </tr>`,
    )
    .join("");

  const bcpHtml = input.bcpIssues
    .map((x) => {
      const flags: string[] = [];
      if (x.reviewOverdue)
        flags.push(
          t("reviewOverdue", { days: f.number(x.reviewOverdueDays ?? 0) }),
        );
      if (x.untested) flags.push(t("neverTested"));
      if (x.testStale)
        flags.push(t("testAge", { days: f.number(x.testAgeDays ?? 0) }));
      return `<tr>
          <td>${esc(x.title)}</td>
          <td>${esc(vocabularyLabel(locale, ["bcms.bcp.status", "enums.status"], x.status))}</td>
          <td>${esc(f.day(x.nextReviewDate) || "-")}</td>
          <td>${esc(f.day(x.lastTestedDate) || "-")}</td>
          <td class="text-red">${esc(flags.join(" · "))}</td>
        </tr>`;
    })
    .join("");

  return shell(
    locale,
    `<div class="cover">
  <h1>${esc(t("title"))}</h1>
  <div class="subtitle">${esc(t("subtitle", { org: input.orgName }))}</div>
  <div style="margin-top:20px;font-size:11pt">
    <span class="badge ${ready ? "badge-ok" : "badge-overdue"}">
      ${esc(ready ? t("ready") : t("gaps"))}
    </span>
  </div>
  <div style="margin-top:16px;font-size:10pt;color:#6b7280">${esc(c("exportedAt", { date: now }))}</div>
</div>

<h2>${esc(c("summary"))}</h2>
${kpiCards([
  {
    value: input.crises.length,
    label: t("activeCrises"),
    tone: input.crises.length > 0 ? "red" : "",
  },
  {
    value: `${input.bcpIssues.length}/${input.bcpCount}`,
    label: t("bcpGaps"),
    tone: input.bcpIssues.length > 0 ? "amber" : "",
  },
  {
    value: input.exercisesYtd,
    label: t("exercisesYtd"),
    tone: exerciseGap ? "red" : "green",
  },
])}

<h2>${esc(t("activeCrises"))}</h2>
${
  crisesHtml
    ? table(
        [
          t("scenario"),
          c("severity"),
          t("activated"),
          t("earlyWarning"),
          t("intermediate"),
          t("final"),
          t("nextDeadlineHeader"),
        ],
        crisesHtml,
      )
    : `<div class="empty">${esc(t("noCrises"))}</div>`
}

<h2>${esc(t("exerciseHeading"))}</h2>
<p>
  ${esc(t("exercisesDone", { count: f.number(input.exercisesYtd) }))}
  ${exerciseGap ? `<span class="text-red">${esc(t("exerciseGap"))}</span>` : `<span class="text-emerald">${esc(t("exerciseOk"))}</span>`}
</p>

<h2>${esc(t("bcpHeading"))}</h2>
${
  bcpHtml
    ? table(
        [t("bcp"), c("status"), t("nextReview"), t("lastTest"), t("findings")],
        bcpHtml,
      )
    : `<div class="empty">${esc(t("allCurrent"))}</div>`
}

<div class="footer">${esc(c("confidential", { date: now }))}</div>`,
  );
}

// ─── ISMS corrective-action programme ───────────────────────────

interface CapMonitorRow {
  code?: string | null;
  title: string;
  severity?: string | null;
  actionType?: string | null;
  status: string;
  isoClause?: string | null;
  dueDate: string | null;
  level: EscalationLevel;
  daysOverdue: number | null;
  daysUntilDeadline: number | null;
}

export function buildCapMonitorHtml(input: {
  orgName: string;
  nonconformities: CapMonitorRow[];
  correctiveActions: CapMonitorRow[];
  summary: {
    ncTotal: number;
    ncOverdue: number;
    ncCriticalOverdue: number;
    caTotal: number;
    caOverdue: number;
    caCriticalOverdue: number;
  };
  locale: OutputLocale;
  /** [OP-506] The organisation's zone for timestamps. */
  timeZone?: string;
  generatedAt?: Date;
}): string {
  const { locale, summary } = input;
  const t = documentText(locale, "capMonitor");
  const c = commonDocumentText(locale);
  const f = outputFormatter(locale, input.timeZone);
  const now = f.dateTime(input.generatedAt ?? new Date());

  const rest = (r: CapMonitorRow) =>
    r.daysOverdue
      ? `<span class="text-red">${esc(c("daysOverdue", { days: f.number(r.daysOverdue) }))}</span>`
      : r.daysUntilDeadline !== null
        ? esc(c("daysToDeadline", { days: f.number(r.daysUntilDeadline) }))
        : "-";
  const status = (s: string) =>
    vocabularyLabel(locale, ["isms.capPage.statuses", "enums.status"], s);

  const ncHtml = input.nonconformities
    .map(
      (r) => `<tr>
          <td>${esc(r.code ?? "")}</td>
          <td>${esc(r.title)}</td>
          <td>${esc(vocabularyLabel(locale, ["enums.severity"], r.severity ?? null))}</td>
          <td>${esc(status(r.status))}</td>
          <td>${esc(r.isoClause ?? "-")}</td>
          <td>${esc(f.day(r.dueDate) || "-")}</td>
          <td><span class="badge ${badge(r.level)}">${esc(escalationLabel(locale, r.level))}</span></td>
          <td>${rest(r)}</td>
        </tr>`,
    )
    .join("");

  const caHtml = input.correctiveActions
    .map(
      (r) => `<tr>
          <td>${esc(r.title)}</td>
          <td>${esc(vocabularyLabel(locale, ["isms.capPage.actionTypes"], r.actionType ?? null))}</td>
          <td>${esc(status(r.status))}</td>
          <td>${esc(f.day(r.dueDate) || "-")}</td>
          <td><span class="badge ${badge(r.level)}">${esc(escalationLabel(locale, r.level))}</span></td>
          <td>${rest(r)}</td>
        </tr>`,
    )
    .join("");

  const critical = summary.ncCriticalOverdue + summary.caCriticalOverdue;
  return shell(
    locale,
    `<div class="cover">
  <h1>${esc(t("title"))}</h1>
  <div class="subtitle">${esc(t("subtitle", { org: input.orgName }))}</div>
  <div style="margin-top:20px;font-size:10pt;color:#6b7280">${esc(c("exportedAt", { date: now }))}</div>
</div>

<h2>${esc(c("summary"))}</h2>
${kpiCards([
  {
    value: summary.ncTotal,
    label: t("openNc", { overdue: summary.ncOverdue }),
    tone: summary.ncCriticalOverdue > 0 ? "red" : "",
  },
  {
    value: summary.caTotal,
    label: t("openCa", { overdue: summary.caOverdue }),
    tone: summary.caCriticalOverdue > 0 ? "red" : "",
  },
  {
    value: critical,
    label: t("criticalOverdue"),
    tone: critical > 0 ? "red" : "green",
  },
])}

<h2>${esc(t("nonconformities", { count: summary.ncTotal }))}</h2>
${
  ncHtml
    ? table(
        [
          t("code"),
          c("title"),
          c("severity"),
          c("status"),
          t("isoClause"),
          t("due"),
          c("escalationHeader"),
          c("remaining"),
        ],
        ncHtml,
      )
    : `<div class="empty">${esc(t("noNc"))}</div>`
}

<h2>${esc(t("correctiveActions", { count: summary.caTotal }))}</h2>
${
  caHtml
    ? table(
        [
          c("title"),
          t("type"),
          c("status"),
          t("due"),
          c("escalationHeader"),
          c("remaining"),
        ],
        caHtml,
      )
    : `<div class="empty">${esc(t("noCa"))}</div>`
}

<div class="footer">${esc(c("confidential", { date: now }))}</div>`,
  );
}
