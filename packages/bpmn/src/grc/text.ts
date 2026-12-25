/**
 * [OP-546] Formatting helpers of the GRC layer that depend on the language.
 *
 * The layer used to format numbers with a fixed German locale and wrote its
 * percent sign and quotation marks by hand. All three now come from the text
 * catalogue (`grc.format.*`), so a host language brings its own digit
 * grouping, percent spacing and quotation marks along with its words.
 */

import { DEFAULT_BPMN_TEXT, type BpmnText } from "../i18n/text";

/** A number with the digit grouping of the catalogue's locale. */
export function formatNumber(
  value: number,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  try {
    return value.toLocaleString(text.t("grc.format.numberLocale"));
  } catch {
    // A host that answers the locale key with something that is not a BCP 47
    // tag must not take the whole decoration down with it.
    return value.toLocaleString("en-US");
  }
}

/** A share `0…1` as a rounded percentage, e.g. `40%` / `40 %`. */
export function formatPercent(
  value: number,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  return text.t("grc.format.percent", {
    n: String(Math.round(value * 100)),
  });
}

/** A name in the quotation marks of the language. */
export function quoted(
  value: string,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  return text.t("grc.format.quoted", { text: value });
}
