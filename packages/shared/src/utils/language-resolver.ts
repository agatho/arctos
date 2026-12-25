/**
 * Sprint 21: Language Resolver — resolves JSONB multilingual fields to strings
 *
 * Fallback chain: user.content_language -> org.default_language -> first available -> ''
 * Zero additional DB queries — all resolution happens in-memory on already-loaded JSONB.
 */

import { createHash } from "crypto";
import { LOCALE_ENDONYMS } from "../locales";

// ── Supported languages ────────────────────────────────────────────

/**
 * CONTENT languages, which are not the same thing as interface locales.
 *
 * [OP-341] Two lists, on purpose, and the difference is what each one costs.
 * An INTERFACE locale (`SUPPORTED_LOCALES` in `../locales`) needs 81
 * translated namespace files before it can be offered. A CONTENT language
 * needs nothing but somebody typing a risk title into the JSONB field below.
 * So the content list is deliberately the wider one, and the invariant
 * between them runs one way: **every interface locale must also be a content
 * language**, because a user reading the interface in a language has to be
 * able to read entity titles in it too. `tests/locales.test.ts` holds that
 * way round and no other.
 *
 * The labels are a single source where the two lists overlap: the interface
 * locales name themselves in `LOCALE_ENDONYMS` and are spread in below, so
 * "Deutsch" is written once in the repository rather than twice.
 */
export const SUPPORTED_LANGUAGES = [
  "de",
  "en",
  "fr",
  "nl",
  "it",
  "es",
  "pl",
  "cs",
] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const LANGUAGE_LABELS: Record<string, string> = {
  ...LOCALE_ENDONYMS,
  fr: "Francais",
  nl: "Nederlands",
  it: "Italiano",
  es: "Espanol",
  pl: "Polski",
  cs: "Cestina",
};

// ── Types ────────────────────────────────────────────────────────

/** A translatable JSONB field: { "de": "Risiko", "en": "Risk" } */
export type TranslatableField =
  Record<string, string> | string | null | undefined;

export interface ResolveOptions {
  userLang: string;
  orgDefaultLang: string;
}

export interface ResolvedEntityMeta {
  /** Fields that used a fallback language instead of the requested language */
  _fallback?: string[];
  /** The language that was actually used for resolution */
  _resolvedLanguage?: string;
  /**
   * [ARCTOS-FULL-2026-08-31 / WP12 · S14-25] `resolveEntity()` preserves the
   * original JSONB translation map of every resolved field under
   * `<field>_translations`. That was written through a
   * `(resolved as Record<string, unknown>)[...]` cast and never declared, so
   * a caller reading `resolved.title_translations` got a type error — which
   * nobody saw, because packages/shared had no tsconfig.json and was never
   * type-checked. Declaring the pattern makes the documented output part of
   * the contract instead of an undocumented side effect.
   */
  [preservedTranslations: `${string}_translations`]:
    Record<string, string> | undefined;
}

// ── Core resolver functions ────────────────────────────────────────

/**
 * Resolve a single JSONB translatable field to a plain string.
 * Backwards-compatible: if the field is already a string, returns it as-is.
 */
export function resolveField(
  field: TranslatableField,
  userLang: string,
  orgDefaultLang: string,
): string {
  if (field === null || field === undefined) return "";
  if (typeof field === "string") return field; // backwards compat
  if (typeof field !== "object") return "";

  // [OP-065] Three accesses to an object read from JSONB, all via `[]` and
  // without regard to the prototype chain. That is the same class of defect
  // as F-4 in `audit-advanced.ts`, and it is measured here:
  //
  //   resolveField({de,en}, "constructor", "de") → typeof "function"
  //   resolveField({de,en}, "toString",    "de") → typeof "function"
  //   resolveField({de,en}, "__proto__",   "de") → typeof "object"
  //
  // The signature says `string`. What came back was the Object constructor.
  // Via today's routes this is not reachable — `translationExportQuerySchema`
  // and `aiTranslateSchema` narrow the language code to `z.enum(...)` — but
  // that leaves the guarantee with the CALLER, not with this function, and
  // the next caller does not inherit it.
  //
  // `pick` asks via `Object.hasOwn` and checks that there really is a string
  // there: a JSONB value can also be a number or an object, and even then no
  // non-string may fall out here.
  const pick = (key: string | undefined): string | undefined => {
    if (key === undefined || !Object.hasOwn(field, key)) return undefined;
    const value = field[key];
    return typeof value === "string" ? value : undefined;
  };

  return (
    pick(userLang) ?? pick(orgDefaultLang) ?? pick(Object.keys(field)[0]) ?? ""
  );
}

/**
 * Resolve all translatable fields on an entity object.
 * Original JSONB values are preserved as `${field}_translations`.
 * Returns a new object (does not mutate the original).
 */
export function resolveEntity<T extends Record<string, unknown>>(
  entity: T,
  translatableFields: string[],
  userLang: string,
  orgDefaultLang: string,
): T & ResolvedEntityMeta {
  const resolved = { ...entity } as T & ResolvedEntityMeta;
  const fallbackFields: string[] = [];

  for (const field of translatableFields) {
    const value = resolved[field];
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const translations = value as Record<string, string>;
      // Preserve original translations
      (resolved as Record<string, unknown>)[`${field}_translations`] =
        translations;

      // Resolve to string
      const resolvedValue = resolveField(
        translations,
        userLang,
        orgDefaultLang,
      );
      (resolved as Record<string, unknown>)[field] = resolvedValue;

      // Track fallbacks
      if (translations[userLang] === undefined && resolvedValue !== "") {
        fallbackFields.push(field);
      }
    }
  }

  if (fallbackFields.length > 0) {
    resolved._fallback = fallbackFields;
  }
  resolved._resolvedLanguage = userLang;

  return resolved;
}

/**
 * Resolve an array of entities (e.g., list endpoints).
 */
export function resolveEntities<T extends Record<string, unknown>>(
  entities: T[],
  translatableFields: string[],
  userLang: string,
  orgDefaultLang: string,
): (T & ResolvedEntityMeta)[] {
  return entities.map((e) =>
    resolveEntity(e, translatableFields, userLang, orgDefaultLang),
  );
}

/**
 * Determine the content language for a request.
 * Priority: ?locale= query param > user.content_language > org.default_language > 'de'
 */
export function resolveContentLanguage(options: {
  queryLocale?: string | null;
  userContentLanguage?: string | null;
  orgDefaultLanguage?: string;
}): string {
  const {
    queryLocale,
    userContentLanguage,
    orgDefaultLanguage = "de",
  } = options;
  if (queryLocale && queryLocale !== "all") return queryLocale;
  if (userContentLanguage) return userContentLanguage;
  return orgDefaultLanguage;
}

/**
 * Wrap a string value into a JSONB translatable object.
 * Handles both string input (wraps) and object input (passes through).
 */
export function wrapTranslatableField(
  value: string | Record<string, string> | null | undefined,
  language: string,
): Record<string, string> | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "object") return value;
  return { [language]: value };
}

/**
 * Merge a translation into an existing JSONB field.
 * Returns a new object with the translation added/updated.
 */
export function mergeTranslation(
  existing: TranslatableField,
  language: string,
  value: string,
): Record<string, string> {
  const base: Record<string, string> =
    existing && typeof existing === "object" ? { ...existing } : {};
  base[language] = value;
  return base;
}

/**
 * Get available languages from a JSONB field.
 */
export function getAvailableLanguages(field: TranslatableField): string[] {
  if (!field || typeof field !== "object") return [];
  return Object.keys(field).filter(
    (k) => field[k] !== undefined && field[k] !== "",
  );
}

/**
 * Compute a SHA-256 hash of a source text (used for detecting stale translations).
 */
export function computeSourceHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").substring(0, 16);
}

// [ARCTOS-FULL-2026-08-31 / WP6 · S05-18]
//
// `sanitizeTranslation()` wrote HTML entities into the STORED DATA:
//
//   .replace(/&/g, "&amp;").replace(/</g, "&lt;") …
//
// A control "four-eyes principle for amounts > 10,000 €" was PERSISTED as
// "… amounts &gt; 10,000 EUR". React escaped again when rendering, the user
// saw `&gt;` in plain text, and CSV/XLSX/PDF exports as well as downstream
// prompts also contained the entity. Escaping belongs at the output, not in
// the stored data — all the more so as there is no XSS path at this point
// at all (S05-21: no `dangerouslySetInnerHTML`, no Markdown renderer).
//
// What remains: removing control characters and invisible bidi/zero-width
// characters. They are never wanted in a translation text and can distort
// the display.

const TRANSLATION_CONTROL_CHARS =
  // eslint-disable-next-line no-control-regex -- these are exactly the characters to strip
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
const TRANSLATION_INVISIBLE_CHARS =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

/**
 * Normalises a translation before it is stored.
 *
 * CAUTION: This function NO longer escapes. Whoever writes the value into an
 * HTML context must escape there — React does that by itself.
 */
export function sanitizeTranslation(text: string): string {
  if (typeof text !== "string") return "";
  return text
    .replace(TRANSLATION_CONTROL_CHARS, " ")
    .replace(TRANSLATION_INVISIBLE_CHARS, "")
    .trim();
}

/**
 * HTML entity escaping — named explicitly, so that it is clear what it does.
 *
 * [WP6 · S05-18] This function used to be the body of
 * `sanitizeTranslation()` and was thereby applied to ALL stored
 * translations. It is kept because the XLIFF import path (`utils/xliff.ts`)
 * needs it: there the text comes from an external translation file (SDL
 * Trados, memoQ), and the existing promise is that it goes into the stored
 * data escaped.
 *
 * For new callers: escaping belongs at the output, not in the stored data.
 * Whoever calls this function should be able to justify why.
 */
export function escapeHtmlEntities(text: string): string {
  if (typeof text !== "string") return "";
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

// ── Translation store (S05-04, S05-19) ────────────────────────────
//
// Since migration 0416, translations live in `entity_translation` — NO
// longer in the domain column. These two tables describe from which column
// the SOURCE TEXT is read per entity type.
//
// Why a separate table: `TRANSLATABLE_FIELDS` listed the fields `title` and
// `description` for `risk_catalog_entry`/`control_catalog_entry`. Those
// tables, however, have `title_de`/`title_en` and
// `description_de`/`description_en` respectively, and no `deleted_at` — the
// translation path ended there in an unhandled 500
// (`column "title" does not exist`, S05-19). Exactly this schema drift
// blocked the latent cross-tenant write; the mapping here fixes the drift,
// and the org column in `entity_translation` prevents the cross-tenant
// write.

/** Column the source text comes from, per (entity type, field). */
export const TRANSLATION_SOURCE_COLUMNS: Record<
  string,
  Record<string, string>
> = {
  risk_catalog_entry: { title: "title_de", description: "description_de" },
  control_catalog_entry: {
    title: "title_de",
    description: "description_de",
    implementation: "implementation_de",
  },
};

/** Entity types without a `deleted_at` column (global catalogues). */
export const TRANSLATION_ENTITIES_WITHOUT_SOFT_DELETE = new Set([
  "risk_catalog_entry",
  "control_catalog_entry",
]);

/**
 * Physical column name for a logical translation field.
 * Falls back to the logical name where both are named the same.
 */
export function translationSourceColumn(
  entityType: string,
  field: string,
): string {
  return TRANSLATION_SOURCE_COLUMNS[entityType]?.[field] ?? field;
}

/** Does the entity type have an `org_id` column? Catalogues are global. */
export function translationEntityHasOrgId(entityType: string): boolean {
  return !TRANSLATION_ENTITIES_WITHOUT_SOFT_DELETE.has(entityType);
}

/**
 * Strip CSV injection characters from export values.
 * Prevents formula injection in Excel (=, +, -, @, \t, \r).
 */
export function sanitizeCsvValue(value: string): string {
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

// ── Translatable field registry ────────────────────────────────────

/** Map of entity types to their translatable field names */
export const TRANSLATABLE_FIELDS: Record<string, string[]> = {
  risk: ["title", "description"],
  control: ["title", "description"],
  process: ["name", "description"],
  document: ["title"],
  finding: ["title", "description"],
  incident: ["title"],
  risk_catalog_entry: ["title", "description"],
  control_catalog_entry: ["title", "description", "implementation"],
};

/** Map of entity types to their database table names */
export const ENTITY_TABLE_MAP: Record<string, string> = {
  risk: "risk",
  control: "control",
  process: "process",
  document: "document",
  finding: "finding",
  incident: "security_incident",
  risk_catalog_entry: "risk_catalog_entry",
  control_catalog_entry: "control_catalog_entry",
};

/** Valid entity types for translation operations */
export const TRANSLATABLE_ENTITY_TYPES = Object.keys(TRANSLATABLE_FIELDS);
