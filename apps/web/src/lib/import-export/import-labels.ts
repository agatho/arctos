// [OP-497] Server side of the import catalogue: field labels and error
// messages in a given language, read from messages/<locale>/import.json —
// the namespace the wizard pages use, so a label is the same in the mapping
// dropdown, in the template header and in a stored error message.

import deImport from "../../../messages/de/import.json";
import enImport from "../../../messages/en/import.json";
import type {
  EntityDefinition,
  ImportErrorCode,
  ImportErrorParams,
} from "@grc/shared";
import { translatorFromTrees } from "@/lib/output-i18n";
import type { OutputLocale } from "@/lib/output-locale";
import {
  importErrorTextFrom,
  importFieldLabelFrom,
  type ImportTranslator,
} from "./import-error-text";

type Tree = Record<string, unknown>;

const TREES: Record<OutputLocale, Tree> = {
  de: deImport as Tree,
  en: enImport as Tree,
};

function importT(locale: OutputLocale): ImportTranslator {
  return translatorFromTrees(TREES[locale] ?? TREES.de, TREES.de);
}

/** A translator over the `import` namespace in `locale`. */
export function importCatalogue(locale: OutputLocale): ImportTranslator {
  return importT(locale);
}

/** The label of `field` of `entityType` in `locale`. */
export function importFieldLabel(
  locale: OutputLocale,
  entityType: string,
  field: string,
): string {
  return importFieldLabelFrom(importT(locale), entityType, field);
}

/** Every field label of `def` in `locale`, keyed by field name. */
export function importFieldLabels(
  locale: OutputLocale,
  def: EntityDefinition,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of [...def.requiredFields, ...def.optionalFields]) {
    out[f.name] = importFieldLabel(locale, def.key, f.name);
  }
  return out;
}

/**
 * The catalogue labels of a field in every shipped language. Auto-detection
 * accepts them as aliases, so a template downloaded in either language maps
 * back onto its fields on upload.
 */
export function catalogueFieldAliases(
  entityType: string,
  field: string,
): string[] {
  const labels = (Object.keys(TREES) as OutputLocale[])
    .map((l) => importFieldLabel(l, entityType, field))
    .filter((label) => label !== field);
  return [...new Set(labels)];
}

/** An import error message in `locale`. */
export function importErrorText(
  locale: OutputLocale,
  entityType: string,
  code: ImportErrorCode,
  params: ImportErrorParams = {},
): string {
  return importErrorTextFrom(importT(locale), entityType, code, params);
}
