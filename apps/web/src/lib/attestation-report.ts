// [OP-487] Export of an attestation campaign: who confirmed, who declined
// (with the reason), who is still open — as CSV for further processing and
// as PDF for the audit file. Labels come from the message catalogue
// (auditAdvanced.policyAttestationPage.report), so both exports follow the
// requested language.

import type { PdfReport } from "@/lib/pdf";
import { LOCALE_INTL_TAGS, resolveTimeZone } from "@grc/shared/locales";
import { toCsvCell } from "@/lib/import-export/csv-sanitizer";
import de from "../../messages/de/audit-advanced.json";
import en from "../../messages/en/audit-advanced.json";

type ReportLanguage = "de" | "en";

/** Byte-order mark: spreadsheets read the CSV as UTF-8. */
const BOM = "\uFEFF";

export interface AttestationReportData {
  orgName: string;
  campaign: {
    name: string;
    description: string | null;
    campaignType: string;
    status: string;
    dueDate: string;
    startedAt: Date | string | null;
    completedAt: Date | string | null;
  };
  controls: Array<{ title: string }>;
  responses: Array<{
    userName: string | null;
    userEmail: string | null;
    response: string;
    comment: string | null;
    attestedAt: Date | string | null;
  }>;
  /** [OP-506] organization.time_zone; the platform default when absent. */
  timeZone?: string;
}

function catalogue(lang: ReportLanguage) {
  return (lang === "en" ? en : de).policyAttestationPage;
}

function formatDate(
  value: Date | string | null,
  lang: ReportLanguage,
  timeZone: string | undefined,
): string {
  if (!value) return "";
  // [OP-506] A SQL `date` (the due date) is a calendar day and is read in
  // UTC so it never moves; a timestamp shows its day in the organisation's
  // zone.
  const dayOnly =
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d =
    typeof value === "string"
      ? new Date(dayOnly ? `${value}T00:00:00Z` : value)
      : value;
  if (Number.isNaN(d.getTime())) return "";
  // [OP-497] Tags from the platform locale set, not literals.
  return d.toLocaleDateString(LOCALE_INTL_TAGS[lang], {
    timeZone: dayOnly ? "UTC" : resolveTimeZone(timeZone),
  });
}

function responseLabel(response: string, lang: ReportLanguage): string {
  const labels = catalogue(lang).response as Record<string, string>;
  return labels[response] ?? response;
}

function typeLabel(type: string, lang: ReportLanguage): string {
  const labels = catalogue(lang).type as Record<string, string>;
  return labels[type] ?? type;
}

function tally(data: AttestationReportData) {
  const count = (r: string) =>
    data.responses.filter((x) => x.response === r).length;
  return {
    total: data.responses.length,
    acknowledged: count("acknowledged"),
    declined: count("declined"),
    pending: count("pending"),
    expired: count("expired"),
  };
}

/** Semicolon-separated, with a byte-order mark so spreadsheets read UTF-8. */
export function buildAttestationCsv(
  data: AttestationReportData,
  lang: ReportLanguage,
): string {
  const l = catalogue(lang).report;
  const cell = (v: unknown) => toCsvCell(v, ";");
  const header = [l.user, l.email, l.response, l.comment, l.attestedAt]
    .map(cell)
    .join(";");
  const rows = data.responses.map((r) =>
    [
      r.userName ?? "",
      r.userEmail ?? "",
      responseLabel(r.response, lang),
      r.comment ?? "",
      formatDate(r.attestedAt, lang, data.timeZone),
    ]
      .map(cell)
      .join(";"),
  );
  return `${BOM}${[header, ...rows].join("\r\n")}\r\n`;
}

export function buildAttestationPdfReport(
  data: AttestationReportData,
  lang: ReportLanguage,
): PdfReport {
  const l = catalogue(lang).report;
  const t = tally(data);
  const declined = data.responses.filter((r) => r.response === "declined");
  return {
    locale: lang,
    timeZone: data.timeZone,
    title: data.campaign.name,
    subtitle: `${typeLabel(data.campaign.campaignType, lang)} · ${l.dueDate} ${formatDate(data.campaign.dueDate, lang, data.timeZone)}`,
    orgName: data.orgName,
    generatedAt: new Date(),
    sections: [
      {
        heading: l.summary,
        paragraph: data.campaign.description ?? undefined,
        kpis: [
          { label: l.total, value: t.total },
          {
            label: responseLabel("acknowledged", lang),
            value: t.acknowledged,
            trend: "ok",
          },
          {
            label: responseLabel("declined", lang),
            value: t.declined,
            trend: t.declined > 0 ? "crit" : "ok",
          },
          {
            label: responseLabel("pending", lang),
            value: t.pending + t.expired,
            trend: t.pending + t.expired > 0 ? "warn" : "ok",
          },
        ],
        notes: [
          `${l.started}: ${formatDate(data.campaign.startedAt, lang, data.timeZone) || "—"}`,
          `${l.completed}: ${formatDate(data.campaign.completedAt, lang, data.timeZone) || "—"}`,
        ],
      },
      ...(data.controls.length > 0
        ? [
            {
              heading: l.controls,
              notes: data.controls.map((c) => c.title),
            },
          ]
        : []),
      ...(declined.length > 0
        ? [
            {
              heading: l.declined,
              table: {
                headers: [l.user, l.comment, l.attestedAt],
                rows: declined.map((r) => [
                  r.userName ?? r.userEmail ?? "",
                  r.comment ?? "",
                  formatDate(r.attestedAt, lang, data.timeZone),
                ]),
              },
            },
          ]
        : []),
      {
        heading: l.responses,
        table: {
          headers: [l.user, l.email, l.response, l.attestedAt],
          rows: data.responses.map((r) => [
            r.userName ?? "",
            r.userEmail ?? "",
            responseLabel(r.response, lang),
            formatDate(r.attestedAt, lang, data.timeZone),
          ]),
        },
      },
    ],
  };
}

/** File name stem: the campaign name, reduced to safe characters. */
export function attestationReportFileStem(name: string): string {
  const stem = name
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 80);
  return `attestation-${stem || "campaign"}`;
}
