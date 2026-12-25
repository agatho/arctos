// [OP-492] German and English texts for the platform reference catalogs.
//
// The seed files insert catalog entries with English `name` / `description`.
// Most of them never carried German, so the German UI showed every Annex A
// control, every NIST function and every GDPR article in English. The
// translations live as one JSON file per catalog in `sql/catalog-i18n/`,
// keyed by catalog `source` and entry `code`. This module renders them into
// one idempotent UPDATE per catalog, which is appended to the seed file that
// creates the catalog (fresh installs, and every re-run of the reference
// seeds on update) and collected into migration 0514 (existing instances).
//
// Field semantics per entry:
//   name_de          German title (required)
//   description_de   German description (required when the entry has one)
//   name/description corrected English text — only where the seed held German
//                    in the English column (BSI Elementargefährdungen, the C5
//                    group headers); absent means "keep what the seed wrote"
//   same_as_en       the German title is deliberately identical to the
//                    English one (proper names, MITRE ATT&CK techniques, terms
//                    used unchanged in German such as "Compliance")
//
// Regenerate after editing a JSON file:
//   npx tsx src/generate-catalog-translations.ts          (from packages/db)
//   npx tsx src/generate-catalog-translations.ts --check  (CI / tests)

import { readdirSync, readFileSync } from "fs";
import { join } from "path";

interface CatalogTranslationEntry {
  code: string;
  name_de: string;
  description_de?: string;
  name?: string;
  description?: string;
  same_as_en?: boolean;
}

interface CatalogTranslationFile {
  source: string;
  entries: CatalogTranslationEntry[];
}

const ALLOWED_KEYS = new Set([
  "code",
  "name_de",
  "description_de",
  "name",
  "description",
  "same_as_en",
]);

export const SQL_DIR = join(__dirname, "..", "sql");
const TRANSLATION_DIR = join(SQL_DIR, "catalog-i18n");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(
  entry: Record<string, unknown>,
  key: string,
  where: string,
): string | undefined {
  const value = entry[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${where}: "${key}" must be a non-empty string`);
  }
  return value;
}

/** Parses and validates one translation file. Throws on any malformed entry. */
export function parseTranslationFile(
  text: string,
  fileName: string,
): CatalogTranslationFile {
  const raw: unknown = JSON.parse(text);
  if (!isRecord(raw) || typeof raw.source !== "string") {
    throw new Error(`${fileName}: missing "source"`);
  }
  if (`${raw.source}.json` !== fileName) {
    throw new Error(`${fileName}: file name must be <source>.json`);
  }
  if (!Array.isArray(raw.entries) || raw.entries.length === 0) {
    throw new Error(`${fileName}: "entries" must be a non-empty array`);
  }
  const seen = new Set<string>();
  const entries = raw.entries.map((item: unknown, index: number) => {
    const where = `${fileName} entry ${index}`;
    if (!isRecord(item) || typeof item.code !== "string" || !item.code) {
      throw new Error(`${where}: missing "code"`);
    }
    for (const key of Object.keys(item)) {
      if (!ALLOWED_KEYS.has(key)) {
        throw new Error(`${where} (${item.code}): unknown key "${key}"`);
      }
    }
    if (seen.has(item.code)) {
      throw new Error(`${where}: duplicate code "${item.code}"`);
    }
    seen.add(item.code);
    const nameDe = optionalString(item, "name_de", `${where} (${item.code})`);
    if (nameDe === undefined) {
      throw new Error(`${where} (${item.code}): "name_de" is required`);
    }
    if (item.same_as_en !== undefined && item.same_as_en !== true) {
      throw new Error(`${where} (${item.code}): "same_as_en" may only be true`);
    }
    const entry: CatalogTranslationEntry = { code: item.code, name_de: nameDe };
    const descriptionDe = optionalString(item, "description_de", where);
    const name = optionalString(item, "name", where);
    const description = optionalString(item, "description", where);
    if (descriptionDe !== undefined) entry.description_de = descriptionDe;
    if (name !== undefined) entry.name = name;
    if (description !== undefined) entry.description = description;
    if (item.same_as_en === true) entry.same_as_en = true;
    return entry;
  });
  return { source: raw.source, entries };
}

/** All translation files, sorted by source. */
export function loadTranslations(
  dir: string = TRANSLATION_DIR,
): CatalogTranslationFile[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => parseTranslationFile(readFileSync(join(dir, f), "utf8"), f));
}

function literal(value: string | undefined): string {
  return value === undefined ? "NULL" : `'${value.replace(/'/g, "''")}'`;
}

/**
 * One idempotent UPDATE for one catalog. It only touches rows of the
 * platform catalog with this `source`, matched by `code`, and skips rows that
 * already carry the target text, so a re-run writes nothing (and the audit
 * trigger records nothing).
 */
export function renderCatalogUpdate(file: CatalogTranslationFile): string {
  const rows = file.entries
    .map(
      (e) =>
        `  (${literal(e.code)}, ${literal(e.name)}, ${literal(e.name_de)}, ` +
        `${literal(e.description)}, ${literal(e.description_de)})`,
    )
    .join(",\n");
  return [
    "UPDATE catalog_entry AS ce",
    "SET name = COALESCE(v.name, ce.name),",
    "    name_de = v.name_de,",
    "    description = COALESCE(v.description, ce.description),",
    "    description_de = COALESCE(v.description_de, ce.description_de)",
    "FROM catalog AS c, (VALUES",
    rows,
    ") AS v(code, name, name_de, description, description_de)",
    `WHERE c.source = ${literal(file.source)}`,
    "  AND c.scope = 'platform'",
    "  AND ce.catalog_id = c.id",
    "  AND ce.code = v.code",
    "  AND (ce.name, ce.name_de, ce.description, ce.description_de)",
    "      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,",
    "                        COALESCE(v.description, ce.description),",
    "                        COALESCE(v.description_de, ce.description_de));",
  ].join("\n");
}

/**
 * Projects the generic texts into the typed tables, matched by catalog
 * `source` and entry `code` — the same key migration 0069 used to build the
 * generic rows from the typed ones. Covers the Annex A projection read by the
 * Statement of Applicability and any typed catalog an older seed created.
 */
const TYPED_TABLE_SYNC = `UPDATE control_catalog_entry AS cce
SET title_de = COALESCE(ce.name_de, ce.name),
    title_en = ce.name,
    description_de = COALESCE(ce.description_de, cce.description_de),
    description_en = COALESCE(ce.description, cce.description_en),
    title = jsonb_build_object('de', COALESCE(ce.name_de, ce.name), 'en', ce.name),
    description = COALESCE(
      NULLIF(jsonb_strip_nulls(jsonb_build_object(
        'de', COALESCE(ce.description_de, cce.description_de),
        'en', COALESCE(ce.description, cce.description_en))), '{}'::jsonb),
      cce.description)
FROM control_catalog AS cc, catalog AS c, catalog_entry AS ce
WHERE cce.catalog_id = cc.id
  AND c.source = cc.source
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = cce.code
  AND (cce.title_de, cce.title_en, cce.description_de, cce.description_en, cce.title)
      IS DISTINCT FROM (COALESCE(ce.name_de, ce.name), ce.name,
                        COALESCE(ce.description_de, cce.description_de),
                        COALESCE(ce.description, cce.description_en),
                        jsonb_build_object('de', COALESCE(ce.name_de, ce.name), 'en', ce.name));

UPDATE risk_catalog_entry AS rce
SET title_de = COALESCE(ce.name_de, ce.name),
    title_en = ce.name,
    description_de = COALESCE(ce.description_de, rce.description_de),
    description_en = COALESCE(ce.description, rce.description_en),
    title = jsonb_build_object('de', COALESCE(ce.name_de, ce.name), 'en', ce.name),
    description = COALESCE(
      NULLIF(jsonb_strip_nulls(jsonb_build_object(
        'de', COALESCE(ce.description_de, rce.description_de),
        'en', COALESCE(ce.description, rce.description_en))), '{}'::jsonb),
      rce.description)
FROM risk_catalog AS rc, catalog AS c, catalog_entry AS ce
WHERE rce.catalog_id = rc.id
  AND c.source = rc.source
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = rce.code
  AND (rce.title_de, rce.title_en, rce.description_de, rce.description_en, rce.title)
      IS DISTINCT FROM (COALESCE(ce.name_de, ce.name), ce.name,
                        COALESCE(ce.description_de, rce.description_de),
                        COALESCE(ce.description, rce.description_en),
                        jsonb_build_object('de', COALESCE(ce.name_de, ce.name), 'en', ce.name));`;

const BLOCK_END = "-- <<< [OP-492] end of generated translations";

function blockStart(source: string): string {
  return `-- >>> [OP-492] translations for "${source}" — generated from sql/catalog-i18n/${source}.json, do not edit by hand`;
}

/** The marked block appended to a seed file. */
function renderSeedBlock(file: CatalogTranslationFile): string {
  return [
    blockStart(file.source),
    "-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)",
    renderCatalogUpdate(file),
    BLOCK_END,
  ].join("\n");
}

/** The seed file whose catalog INSERT carries this source literal. */
export function seedFileFor(source: string, seedFiles: Map<string, string>) {
  const quoted = `'${source}'`;
  let hits = [...seedFiles.entries()].filter(([, text]) =>
    stripSeedBlocks(text).includes(quoted),
  );
  if (hits.length > 1) {
    hits = hits.filter(([, text]) =>
      new RegExp(`INSERT INTO catalog \\([^;]*${quoted}`).test(text),
    );
  }
  if (hits.length !== 1) {
    throw new Error(
      `source "${source}": expected exactly one seed file creating it, found ${hits.length}`,
    );
  }
  return hits[0]![0];
}

/** Removes every generated block from a seed file's text. */
export function stripSeedBlocks(text: string): string {
  const re = new RegExp(
    `\\n*-- >>> \\[OP-492\\] translations for "[^"]+"[\\s\\S]*?${BLOCK_END.replace(/[[\]]/g, "\\$&")}\\n?`,
    "g",
  );
  return text.replace(re, "\n");
}

/** Seed file name → expected full text with the generated blocks. */
export function renderSeedFiles(
  translations: CatalogTranslationFile[],
  seedFiles: Map<string, string>,
): Map<string, string> {
  const blocks = new Map<string, string[]>();
  for (const file of translations) {
    const target = seedFileFor(file.source, seedFiles);
    blocks.set(target, [...(blocks.get(target) ?? []), renderSeedBlock(file)]);
  }
  const result = new Map<string, string>();
  for (const [name, text] of seedFiles) {
    const stripped = stripSeedBlocks(text);
    const own = blocks.get(name);
    if (!own && stripped === text) {
      result.set(name, text);
      continue;
    }
    const base = stripped.replace(/\s*$/, "\n");
    result.set(name, own ? `${base}\n${own.join("\n\n")}\n` : base);
  }
  return result;
}

/** Every `seed_catalog_*.sql` file, by name. */
export function readCatalogSeeds(dir: string = SQL_DIR): Map<string, string> {
  return new Map(
    readdirSync(dir)
      .filter((f) => /^seed_catalog_.*\.sql$/.test(f))
      .sort()
      .map((f) => [f, readFileSync(join(dir, f), "utf8")]),
  );
}

export const MIGRATION_FILE = "0514_op492_catalog_translations.sql";

const MIGRATION_HEADER = `-- ${MIGRATION_FILE}
--
-- Migration: 0514_op492_catalog_translations
-- Breaking: no
-- Estimated-Duration: 5
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op492-catalog-translations
--
-- [OP-492] The platform reference catalogs carried German text for a handful
-- of frameworks only. In 31 catalogs (ISO 27001 Annex A, ISO 27002, NIST CSF,
-- GDPR, NIS2, DORA, the AI Act, BSI IT-Grundschutz, MITRE ATT&CK, …) every
-- entry had name_de = NULL, so the German UI showed English throughout — and
-- the typed Annex A projection that the Statement of Applicability reads took
-- title_de from the English name. Six ESG catalogs had German titles but no
-- German descriptions. Two BSI catalogs held German in the English columns.
--
-- This migration brings existing instances to the state a fresh install now
-- seeds:
--   1. one UPDATE per catalog, generated from packages/db/sql/catalog-i18n/
--      <source>.json — the same statement that is appended to the catalog's
--      seed file. Matched by catalog source + entry code, platform catalogs
--      only; organisation data is not touched;
--   2. the typed tables control_catalog_entry and risk_catalog_entry take
--      their titles and descriptions from the generic rows (by source + code).
--
-- Idempotent: every statement skips rows that already hold the target text,
-- so a second run updates nothing. On a fresh database (migrations before
-- seeds) the catalogs are still empty and the statements are no-ops.
-- Generated by packages/db/src/generate-catalog-translations.ts.
`;

/** The full text of migration 0514. */
export function renderMigration(
  translations: CatalogTranslationFile[],
): string {
  const parts = [MIGRATION_HEADER];
  for (const file of translations) {
    parts.push(`-- ${file.source} (${file.entries.length} entries)`);
    parts.push(renderCatalogUpdate(file));
  }
  parts.push("-- Typed tables: project the generic texts by source + code");
  parts.push(TYPED_TABLE_SYNC);
  return parts.join("\n\n") + "\n";
}
