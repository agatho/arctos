// BPM Overhaul Phase 2 A2: ROPA export helpers (CSV + HTML for PDF).
//
// Produces GDPR Art. 30 standard-compliant exports. The CSV format mirrors
// the BfDI/LfDI behoerden-template column order; the PDF is built via
// renderHtmlToPdfResponse from lib/pdf. [OP-497] Both take the output
// language; labels come from serverOutput.exports.ropa.

import { escHtml } from "@/lib/pdf";
import { toCsvCell } from "@/lib/import-export/csv-sanitizer";
import type { UnvalidatedJson } from "@/lib/unvalidated-json";
import type { OutputLocale } from "@/lib/output-locale";
import {
  outputEnumLabel,
  outputFormatter,
  outputTranslator,
} from "@/lib/output-i18n";

export interface RopaRow {
  processId: string;
  processName: string;
  department: string | null;
  processingPurpose: string | null;
  legalBasis: string | null;
  legalBasisDetail: string | null;
  dataSubjectCategories: string[] | null;
  personalDataCategories: string[] | null;
  specialCategories: string[] | null;
  recipients: string[] | null;
  thirdCountryTransfers: boolean;
  thirdCountrySafeguards: string | null;
  retentionPeriodDescription: string | null;
  retentionPeriodMonths: number | null;
  tomDescription: string | null;
  requiresDpia: boolean;
  controllerOrgName: string | null;
  processorVendorNames: string[] | null;
}

// #S04-05: the local implementation quoted `" , \n ;` but did not
// neutralize the Excel formula triggers `= + - @`, so a process name,
// purpose or TOM description could execute on the recipient's machine.
// `toCsvCell` from the central sanitizer does both; the `;` in the old
// quote-trigger set is preserved by passing it as the delimiter hint even
// though the file itself is comma-separated (a `;` inside a cell is
// harmless once quoted, and quoting it keeps the output byte-compatible
// with what German Excel users have been importing).
function csvCell(s: unknown): string {
  const cell = toCsvCell(s, ",");
  if (cell.startsWith('"')) return cell;
  return cell.includes(";") ? `"${cell.replace(/"/g, '""')}"` : cell;
}

/** The CSV columns in the column order of the supervisory-authority template. */
const CSV_COLUMNS = [
  "processId",
  "processName",
  "department",
  "processingPurpose",
  "legalBasis",
  "legalBasisDetail",
  "dataSubjectCategories",
  "personalDataCategories",
  "specialCategories",
  "recipients",
  "thirdCountryTransfers",
  "thirdCountrySafeguards",
  "retentionPeriodDescription",
  "retentionPeriodMonths",
  "tomDescription",
  "requiresDpia",
  "controllerOrgName",
  "processorVendorNames",
] as const satisfies ReadonlyArray<keyof RopaRow>;

/** [OP-497] The GDPR Art. 6 legal basis as a label in `locale`. */
function legalBasisLabel(
  locale: OutputLocale,
  value: string | null | undefined,
): string {
  return outputEnumLabel(locale, "legalBasis", value, "");
}

/**
 * [OP-497] The RoPA as CSV with headers, legal basis and yes/no in `locale`.
 */
export function rowsToCsv(rows: RopaRow[], locale: OutputLocale): string {
  const t = outputTranslator(locale, "serverOutput.exports.ropa");
  const f = outputFormatter(locale);
  const header = CSV_COLUMNS.map((key) => csvCell(t(key))).join(",");
  const dataLines = rows.map((r) =>
    CSV_COLUMNS.map((key) => {
      const v: UnvalidatedJson = (r as UnvalidatedJson)[key];
      if (key === "legalBasis" && typeof v === "string") {
        return csvCell(legalBasisLabel(locale, v));
      }
      if (typeof v === "boolean") return csvCell(f.yesNo(v));
      return csvCell(v);
    }).join(","),
  );
  return [header, ...dataLines].join("\n");
}

/**
 * [OP-497] The RoPA as HTML for the PDF renderer, every label, the legal
 * basis, yes/no and the cut-off date in `locale`.
 */
export function rowsToHtml(
  rows: RopaRow[],
  orgName: string,
  locale: OutputLocale,
): string {
  const t = outputTranslator(locale, "serverOutput.exports.ropa");
  const f = outputFormatter(locale);
  const now = f.longDate(new Date());
  const list = (v: string[] | null) => escHtml((v ?? []).join(", ") || "—");
  const sections = rows
    .map(
      (r, i) => `
    <h2>${i + 1}. ${escHtml(r.processName)}</h2>
    <p><strong>${t("processId")}:</strong> ${escHtml(r.processId)}<br/>
       <strong>${t("department")}:</strong> ${escHtml(r.department ?? "—")}<br/>
       <strong>${t("controller")}:</strong> ${escHtml(r.controllerOrgName ?? orgName)}
    </p>
    <p><strong>${t("purpose")}:</strong> ${escHtml(r.processingPurpose ?? "—")}</p>
    <p><strong>${t("legalBasis")}:</strong> ${escHtml(legalBasisLabel(locale, r.legalBasis) || "—")}
       ${r.legalBasisDetail ? `<br/><em>${escHtml(r.legalBasisDetail)}</em>` : ""}
    </p>
    <p><strong>${t("dataSubjectCategories")}:</strong> ${list(r.dataSubjectCategories)}</p>
    <p><strong>${t("dataCategories")}:</strong> ${list(r.personalDataCategories)}</p>
    ${(r.specialCategories ?? []).length ? `<p><strong>${t("specialCategoriesShort")}:</strong> ${list(r.specialCategories)}</p>` : ""}
    <p><strong>${t("recipientsShort")}:</strong> ${list(r.recipients)}</p>
    <p><strong>${t("thirdCountryTransfers")}:</strong> ${f.yesNo(r.thirdCountryTransfers)}
       ${r.thirdCountrySafeguards ? `<br/><em>${t("safeguards")}: ${escHtml(r.thirdCountrySafeguards)}</em>` : ""}
    </p>
    <p><strong>${t("retention")}:</strong> ${escHtml(r.retentionPeriodDescription ?? "—")}${r.retentionPeriodMonths ? ` (${t("months", { months: r.retentionPeriodMonths })})` : ""}</p>
    <p><strong>${t("toms")}:</strong> ${escHtml(r.tomDescription ?? "—")}</p>
    <p><strong>${t("requiresDpia")}:</strong> ${f.yesNo(r.requiresDpia)}</p>
    ${(r.processorVendorNames ?? []).length ? `<p><strong>${t("processorVendorNames")}:</strong> ${list(r.processorVendorNames)}</p>` : ""}
    `,
    )
    .join("\n");

  return `<!DOCTYPE html>
  <html lang="${locale}">
    <head><meta charset="utf-8"/><title>${escHtml(t("documentTitle"))} – ${escHtml(orgName)}</title></head>
    <body>
      <h1>${escHtml(t("documentTitle"))}</h1>
      <p><strong>${t("controller")}:</strong> ${escHtml(orgName)}<br/>
         <strong>${t("cutoffDate")}:</strong> ${now}<br/>
         <strong>${t("activityCount")}:</strong> ${rows.length}
      </p>
      ${sections || `<p>${escHtml(t("empty"))}</p>`}
    </body>
  </html>`;
}
