// [OP-497] Programme vocabulary for server-generated output (the synthetic
// audit, the audit pack), from the same `programme` catalogue the pages use.

import dePro from "../../../messages/de/programme.json";
import enPro from "../../../messages/en/programme.json";
import { translatorFromTrees, type OutputTranslator } from "@/lib/output-i18n";
import { enumLabel } from "@/lib/enum-label";
import type { OutputLocale } from "@/lib/output-locale";

const TREES: Record<OutputLocale, Record<string, unknown>> = {
  de: { programme: dePro },
  en: { programme: enPro },
};

/** A translator over the `programme` namespace in `locale`. */
function programmeOutputT(locale: OutputLocale): OutputTranslator {
  return translatorFromTrees(TREES[locale] ?? TREES.de, TREES.de, "programme");
}

/** Label of a programme value (`status.step`, `status.journey`, `msType`, …). */
export function programmeLabel(
  locale: OutputLocale,
  prefix: string,
  value: string | null | undefined,
): string {
  return enumLabel(programmeOutputT(locale), prefix, value, "—");
}
