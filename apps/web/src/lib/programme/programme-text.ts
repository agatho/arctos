// [OP-533] Locale-appropriate text of a programme template or journey row.
//
// Programme templates follow the catalog convention (OP-492/OP-527): English
// in `name` / `title` / `description`, German in `nameDe` / `titleDe` /
// `descriptionDe`. Instantiation copies both into the journey's phases, steps
// and subtasks; a text a user wrote has no German column, so it shows as
// written in every language. German UI → German, falling back to English; any
// other locale → English, falling back to German.

import { localizedText } from "@/lib/catalog-entry-text";

interface NamedRow {
  name: string;
  nameDe?: string | null;
}

interface DescribedRow {
  description?: string | null;
  descriptionDe?: string | null;
}

interface TitledRow {
  title: string;
  titleDe?: string | null;
}

/** Name of a template, phase or step for the locale. */
export function programmeName(
  locale: string | null | undefined,
  row: NamedRow,
): string {
  return localizedText(locale, row.nameDe, row.name) ?? row.name;
}

/** Description of a template, phase or step for the locale, if any. */
export function programmeDescription(
  locale: string | null | undefined,
  row: DescribedRow,
): string | undefined {
  return localizedText(locale, row.descriptionDe, row.description);
}

/** Title of a subtask for the locale. */
export function programmeSubtaskTitle(
  locale: string | null | undefined,
  row: TitledRow,
): string {
  return localizedText(locale, row.titleDe, row.title) ?? row.title;
}
