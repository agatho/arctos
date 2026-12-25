// [OP-492] Locale-appropriate text of a catalog entry.
//
// Generic catalog entries (`catalog_entry`) keep English in `name` /
// `description` and German in `name_de` / `description_de`; the typed tables
// (`control_catalog_entry`, `risk_catalog_entry`) use `title_de` / `title_en`.
// Every surface that shows a catalog entry picks the text through these
// helpers: German UI → German, falling back to English; any other locale →
// English, falling back to German. An empty string counts as missing.

import { pickBilingual, portalLanguage } from "@/lib/portal/bilingual-text";

type CatalogLanguage = "de" | "en";

export function catalogLanguage(
  locale: string | null | undefined,
): CatalogLanguage {
  return portalLanguage(locale ?? "de");
}

/** German/English pair → the text for the locale (with fallback). */
export function localizedText(
  locale: string | null | undefined,
  de: string | null | undefined,
  en: string | null | undefined,
): string | undefined {
  return pickBilingual(catalogLanguage(locale), de, en);
}

export interface CatalogEntryTextFields {
  name?: string | null;
  nameDe?: string | null;
  description?: string | null;
  descriptionDe?: string | null;
}

/** Title of a generic catalog entry for the locale; "" if it has none. */
export function catalogEntryTitle(
  locale: string | null | undefined,
  entry: CatalogEntryTextFields,
): string {
  return localizedText(locale, entry.nameDe, entry.name) ?? "";
}

/** Description of a generic catalog entry for the locale, if any. */
export function catalogEntryDescription(
  locale: string | null | undefined,
  entry: CatalogEntryTextFields,
): string | undefined {
  return localizedText(locale, entry.descriptionDe, entry.description);
}

/**
 * [OP-527] Name of a catalog (framework) for the locale. Catalogs follow the
 * entry convention: English in `name` / `description`, German in `nameDe` /
 * `descriptionDe`; a catalog without German text falls back to English.
 */
export function catalogName(
  locale: string | null | undefined,
  catalog: CatalogEntryTextFields,
): string {
  return catalogEntryTitle(locale, catalog);
}

/** [OP-527] Description of a catalog for the locale, if any. */
export function catalogDescription(
  locale: string | null | undefined,
  catalog: CatalogEntryTextFields,
): string | undefined {
  return catalogEntryDescription(locale, catalog);
}
