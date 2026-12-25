// [OP-497] Import field labels and error messages from the `import`
// catalogue — one renderer for the server (lib/import-export/import-labels.ts,
// translator over messages/<locale>/import.json) and the wizard pages
// (`useTranslations("import")`), so the stored `error` text and the text a
// page renders from `code` + `params` read the same.
//
// No JSON import here: this module is used by client components.

import type { ImportErrorCode, ImportErrorParams } from "@grc/shared";

/** The part of a translator bound to the `import` namespace used here. */
export interface ImportTranslator {
  (key: string, params?: Record<string, string | number>): string;
  has(key: string): boolean;
}

/** The label of a registry field (`risk_category`), or the name itself. */
export function importFieldLabelFrom(
  t: ImportTranslator,
  entityType: string,
  field: string,
): string {
  const key = `fields.${entityType}.${field}`;
  return typeof t.has === "function" && t.has(key) ? t(key) : field;
}

/**
 * The message of an import error in the translator's language. The `field`
 * param is shown as its label, `table` as the catalogue name of the lookup
 * table; every other param is passed through.
 */
export function importErrorTextFrom(
  t: ImportTranslator,
  entityType: string,
  code: ImportErrorCode,
  params: ImportErrorParams = {},
): string {
  const values: Record<string, string | number> = { ...params };
  if (typeof params.field === "string") {
    values.field = importFieldLabelFrom(t, entityType, params.field);
  }
  if (typeof params.table === "string") {
    const key = `lookupTables.${params.table}`;
    values.table = t.has(key) ? t(key) : params.table;
  }
  return t(`errors.${code}`, values);
}

/**
 * What a page shows for a stored validation or log error: the message from
 * `code` + `params` when the entry carries a code, else its stored text.
 */
export function importErrorDisplay(
  t: ImportTranslator,
  entityType: string,
  entry: { error?: string; code?: ImportErrorCode; params?: ImportErrorParams },
): string {
  if (entry.code && t.has(`errors.${entry.code}`)) {
    return importErrorTextFrom(t, entityType, entry.code, entry.params);
  }
  return entry.error ?? "";
}
