// Localised labels for report documents (DE/EN).
//
// Report output is a document, not a React page — next-intl's request
// scope isn't available inside buffer rendering. [OP-532] The texts live in
// the `serverOutput.reports` node of `messages/{de,en}/server-output.json`
// and are read through `outputTranslator` (OP-497); keys mirror the DB enums
// they translate.

import { outputTranslator } from "@/lib/output-i18n";
import type { ReportLocale } from "./core";

/** A label under `serverOutput.reports.<group>`, or `fallback` if absent. */
function reportText(
  locale: ReportLocale,
  group: string,
  key: string,
  fallback: string,
): string {
  const t = outputTranslator(locale, `serverOutput.reports.${group}`);
  return t.has(key) ? t(key) : fallback;
}

export function reportLabel(locale: ReportLocale, key: string): string {
  return reportText(locale, "strings", key, key);
}

export function riskStatusLabel(locale: ReportLocale, value: string): string {
  return reportText(locale, "riskStatus", value, value);
}

export function riskCategoryLabel(locale: ReportLocale, value: string): string {
  return reportText(locale, "riskCategory", value, value);
}

export function severityLabel(locale: ReportLocale, value: string): string {
  return reportText(locale, "severity", value, value);
}

export function soaApplicabilityLabel(
  locale: ReportLocale,
  value: string,
): string {
  return reportText(locale, "soaApplicability", value, value);
}

export function soaImplementationLabel(
  locale: ReportLocale,
  value: string,
): string {
  return reportText(locale, "soaImplementation", value, value);
}

/** Severity band for a 1–25 (5×5) risk score. */
export function severityBand(
  score: number | null | undefined,
): "critical" | "high" | "medium" | "low" | "unrated" {
  if (score === null || score === undefined) return "unrated";
  if (score >= 15) return "critical";
  if (score >= 8) return "high";
  if (score >= 4) return "medium";
  return "low";
}
