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

  // [OP-065] Drei Zugriffe auf ein aus JSONB gelesenes Objekt, alle über
  // `[]` und ohne Rücksicht auf die Prototypenkette. Das ist dieselbe
  // Fehlerklasse wie F-4 in `audit-advanced.ts`, und sie ist hier gemessen:
  //
  //   resolveField({de,en}, "constructor", "de") → typeof "function"
  //   resolveField({de,en}, "toString",    "de") → typeof "function"
  //   resolveField({de,en}, "__proto__",   "de") → typeof "object"
  //
  // Die Signatur sagt `string`. Zurück kam der Object-Konstruktor. Über die
  // heutigen Routen ist das nicht erreichbar — `translationExportQuerySchema`
  // und `aiTranslateSchema` engen die Sprachkennung auf `z.enum(...)` ein —,
  // aber die Zusicherung liegt damit beim AUFRUFER, nicht bei dieser
  // Funktion, und der nächste Aufrufer erbt sie nicht mit.
  //
  // `pick` fragt über `Object.hasOwn` und prüft, dass tatsächlich eine
  // Zeichenkette dasteht: ein JSONB-Wert kann auch eine Zahl oder ein
  // Objekt sein, und auch dann darf hier kein Nicht-String herausfallen.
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
// `sanitizeTranslation()` schrieb HTML-Entities in den DATENBESTAND:
//
//   .replace(/&/g, "&amp;").replace(/</g, "&lt;") …
//
// Eine Kontrolle „Vier-Augen-Prinzip bei Beträgen > 10.000 €" wurde als
// „… amounts &gt; 10,000 EUR" PERSISTIERT. React escaped beim Rendern
// erneut, der Nutzer sah `&gt;` im Klartext, und in CSV-/XLSX-/PDF-
// Exporten sowie in nachgelagerten Prompts stand ebenfalls die Entity.
// Escaping gehört an die Ausgabe, nicht in den Bestand — zumal an dieser
// Stelle gar kein XSS-Pfad besteht (S05-21: kein
// `dangerouslySetInnerHTML`, kein Markdown-Renderer).
//
// Was bleibt: Steuerzeichen und unsichtbare Bidi-/Zero-Width-Zeichen
// entfernen. Die sind in einem Übersetzungstext nie gewollt und können
// die Darstellung verfälschen.

const TRANSLATION_CONTROL_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
const TRANSLATION_INVISIBLE_CHARS =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

/**
 * Normalisiert eine Übersetzung vor der Speicherung.
 *
 * ACHTUNG: Diese Funktion escaped NICHT mehr. Wer den Wert in einen
 * HTML-Kontext schreibt, muss dort escapen — React tut das von selbst.
 */
export function sanitizeTranslation(text: string): string {
  if (typeof text !== "string") return "";
  return text
    .replace(TRANSLATION_CONTROL_CHARS, " ")
    .replace(TRANSLATION_INVISIBLE_CHARS, "")
    .trim();
}

/**
 * HTML-Entity-Escaping — ausdrücklich benannt, damit klar ist, was es tut.
 *
 * [WP6 · S05-18] Diese Funktion war früher der Rumpf von
 * `sanitizeTranslation()` und wurde damit auf ALLE gespeicherten
 * Übersetzungen angewendet. Sie bleibt erhalten, weil der
 * XLIFF-Importpfad (`utils/xliff.ts`) sie braucht: dort kommt der Text aus
 * einer externen Übersetzungsdatei (SDL Trados, memoQ), und die
 * bestehende Zusage ist, dass er escaped in den Bestand geht.
 *
 * Für neue Aufrufer gilt: Escaping gehört an die Ausgabe, nicht in den
 * Bestand. Wer diese Funktion aufruft, sollte begründen können, warum.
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

// ── Übersetzungsspeicher (S05-04, S05-19) ─────────────────────────
//
// Übersetzungen liegen seit Migration 0416 in `entity_translation` —
// NICHT mehr in der Fachspalte. Diese beiden Tabellen beschreiben, aus
// welcher Spalte der QUELLTEXT je Entitätstyp gelesen wird.
//
// Warum eine eigene Tabelle: `TRANSLATABLE_FIELDS` nannte für
// `risk_catalog_entry`/`control_catalog_entry` die Felder `title` und
// `description`. Die Tabellen haben aber `title_de`/`title_en` bzw.
// `description_de`/`description_en` und kein `deleted_at` — der
// Übersetzungspfad endete dort in einem unbehandelten 500
// (`column "title" does not exist`, S05-19). Genau dieser Schema-Drift
// hat den latenten Cross-Tenant-Write blockiert; die Zuordnung hier
// behebt den Drift, und die Org-Spalte in `entity_translation` verhindert
// den Cross-Tenant-Write.

/** Spalte, aus der der Quelltext je (Entitätstyp, Feld) stammt. */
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

/** Entitätstypen ohne `deleted_at`-Spalte (globale Kataloge). */
export const TRANSLATION_ENTITIES_WITHOUT_SOFT_DELETE = new Set([
  "risk_catalog_entry",
  "control_catalog_entry",
]);

/**
 * Physischer Spaltenname für ein logisches Übersetzungsfeld.
 * Fällt auf den logischen Namen zurück, wo beide gleich heissen.
 */
export function translationSourceColumn(
  entityType: string,
  field: string,
): string {
  return TRANSLATION_SOURCE_COLUMNS[entityType]?.[field] ?? field;
}

/** Hat der Entitätstyp eine `org_id`-Spalte? Kataloge sind global. */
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
