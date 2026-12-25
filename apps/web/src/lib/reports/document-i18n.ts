// [OP-497] Shared pieces of the server-rendered documents (annual reports,
// monitors, DPIA, management review, certificates): the translator of one
// document's section in `serverOutput.documents`, the common document
// chrome, and stored values resolved through the first catalogue vocabulary
// that knows them.

import type { OutputLocale } from "@/lib/output-locale";
import {
  outputTranslator,
  outputLabel,
  type OutputTranslator,
} from "@/lib/output-i18n";

/** The texts of one document: `serverOutput.documents.<doc>`. */
export function documentText(
  locale: OutputLocale,
  doc: string,
): OutputTranslator {
  return outputTranslator(locale, `serverOutput.documents.${doc}`);
}

/** Texts every document shares: `serverOutput.documents.common`. */
export function commonDocumentText(locale: OutputLocale): OutputTranslator {
  return documentText(locale, "common");
}

/**
 * The label of a stored value from the first vocabulary (a path in the
 * catalogue tree) that has it; the value as stored when none does, the
 * fallback when it is empty.
 */
export function vocabularyLabel(
  locale: OutputLocale,
  prefixes: string[],
  value: string | null | undefined,
  fallback = "-",
): string {
  if (value === null || value === undefined || value === "") return fallback;
  for (const prefix of prefixes) {
    const label = outputLabel(locale, prefix, value, fallback);
    if (label !== value) return label;
  }
  return value;
}

/** Escape a value for interpolation into document HTML. */
export function escDoc(s: string | number | null | undefined): string {
  if (s === null || s === undefined) return "";
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** The escalation levels the deadline monitors share. */
export type EscalationLevel =
  "none" | "approaching" | "overdue" | "critical_overdue";

/** The label of an escalation level in `locale`. */
export function escalationLabel(
  locale: OutputLocale,
  level: EscalationLevel,
): string {
  return commonDocumentText(locale)(`escalation.${level}`);
}
