// [OP-527] German names and descriptions of the platform catalogs.
//
// Catalog entries are bilingual since OP-492, but the `catalog` rows
// themselves only had `name` / `description` (English), so every framework
// name in the German UI ("GDPR Legal Bases", "EU NIS2 Directive", …) stayed
// English. `sql/catalog-names-i18n.json` holds the German texts per catalog
// `source`; this module renders them into
//
//   * one idempotent UPDATE per catalog, placed directly after the
//     `INSERT INTO catalog` statement that creates the catalog in its seed
//     file (fresh installs, and every re-run of the reference seeds on
//     update), and
//   * migration 0532, which adds the columns and sets the texts of every
//     catalog on existing instances, including the two catalogs that only a
//     migration creates (KRI and compliance calendar templates).
//
// [OP-530] A row may also carry `name` / `description`: the corrected English
// text for a catalog whose seed wrote German into the English columns ("BSI
// Elementargefährdungen", "IDW Prüfungsstandards", the ISO/IEC 27005
// catalogues). The seeds insert with ON CONFLICT DO NOTHING, so the generated
// UPDATE is what corrects an existing instance on the next seed run.
//
// Regenerate after editing the JSON file:
//   npx tsx src/generate-catalog-translations.ts          (from packages/db)
//   npx tsx src/generate-catalog-translations.ts --check  (CI / tests)

import { readdirSync, readFileSync } from "fs";
import { join } from "path";

interface CatalogNameTranslation {
  source: string;
  name_de: string;
  description_de: string;
  name?: string;
  description?: string;
}

const SQL_DIR = join(__dirname, "..", "sql");
const DRIZZLE_DIR = join(__dirname, "..", "drizzle");
const CATALOG_NAMES_FILE = join(SQL_DIR, "catalog-names-i18n.json");
const KEYS = ["source", "name_de", "description_de"] as const;
const OPTIONAL_KEYS = ["name", "description"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses and validates the catalog name file. Throws on any malformed row. */
export function parseCatalogNames(text: string): CatalogNameTranslation[] {
  const raw: unknown = JSON.parse(text);
  if (!isRecord(raw) || !Array.isArray(raw.catalogs)) {
    throw new Error('catalog-names-i18n.json: "catalogs" must be an array');
  }
  const seen = new Set<string>();
  return raw.catalogs.map((item: unknown, index: number) => {
    if (!isRecord(item)) throw new Error(`catalog ${index}: not an object`);
    for (const key of Object.keys(item)) {
      if (
        !(KEYS as readonly string[]).includes(key) &&
        !(OPTIONAL_KEYS as readonly string[]).includes(key)
      ) {
        throw new Error(`catalog ${index}: unknown key "${key}"`);
      }
    }
    for (const key of KEYS) {
      const value = item[key];
      if (typeof value !== "string" || value.trim() === "") {
        throw new Error(
          `catalog ${index}: "${key}" must be a non-empty string`,
        );
      }
    }
    for (const key of OPTIONAL_KEYS) {
      const value = item[key];
      if (
        value !== undefined &&
        (typeof value !== "string" || value.trim() === "")
      ) {
        throw new Error(
          `catalog ${index}: "${key}" must be a non-empty string when present`,
        );
      }
    }
    const row = item as unknown as CatalogNameTranslation;
    if (seen.has(row.source)) {
      throw new Error(`catalog ${index}: duplicate source "${row.source}"`);
    }
    seen.add(row.source);
    const result: CatalogNameTranslation = {
      source: row.source,
      name_de: row.name_de,
      description_de: row.description_de,
    };
    if (row.name !== undefined) result.name = row.name;
    if (row.description !== undefined) result.description = row.description;
    return result;
  });
}

export function loadCatalogNames(
  file: string = CATALOG_NAMES_FILE,
): CatalogNameTranslation[] {
  return parseCatalogNames(readFileSync(file, "utf8"));
}

function literal(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * One idempotent UPDATE for the given catalogs, matched by `source`, platform
 * catalogs only. Rows that already carry the target text are skipped, so a
 * re-run writes nothing (and the audit trigger records nothing).
 */
export function renderCatalogNameUpdate(rows: CatalogNameTranslation[]) {
  if (rows.some((r) => r.name !== undefined || r.description !== undefined)) {
    return renderCatalogNameAndEnglishUpdate(rows);
  }
  const values = rows
    .map(
      (r) =>
        `  (${literal(r.source)}, ${literal(r.name_de)}, ${literal(r.description_de)})`,
    )
    .join(",\n");
  return [
    "UPDATE catalog AS c",
    "SET name_de = v.name_de,",
    "    description_de = v.description_de,",
    "    updated_at = now()",
    "FROM (VALUES",
    values,
    ") AS v(source, name_de, description_de)",
    "WHERE c.source = v.source",
    "  AND c.scope = 'platform'",
    "  AND (c.name_de, c.description_de)",
    "      IS DISTINCT FROM (v.name_de, v.description_de);",
  ].join("\n");
}

function nullableLiteral(value: string | undefined): string {
  return value === undefined ? "NULL" : literal(value);
}

/**
 * [OP-530] The same UPDATE, also writing the corrected English `name` /
 * `description` where the row carries one (absent keeps the English text the
 * seed wrote). Still idempotent: a row that already holds every target text
 * is skipped.
 */
function renderCatalogNameAndEnglishUpdate(rows: CatalogNameTranslation[]) {
  const values = rows
    .map(
      (r) =>
        `  (${literal(r.source)}, ${nullableLiteral(r.name)}, ${literal(r.name_de)}, ` +
        `${nullableLiteral(r.description)}, ${literal(r.description_de)})`,
    )
    .join(",\n");
  return [
    "UPDATE catalog AS c",
    "SET name = COALESCE(v.name, c.name),",
    "    name_de = v.name_de,",
    "    description = COALESCE(v.description, c.description),",
    "    description_de = v.description_de,",
    "    updated_at = now()",
    "FROM (VALUES",
    values,
    ") AS v(source, name, name_de, description, description_de)",
    "WHERE c.source = v.source",
    "  AND c.scope = 'platform'",
    "  AND (c.name, c.name_de, c.description, c.description_de)",
    "      IS DISTINCT FROM (COALESCE(v.name, c.name), v.name_de,",
    "                        COALESCE(v.description, c.description), v.description_de);",
  ].join("\n");
}

/**
 * The typed catalog headers (`control_catalog`, `risk_catalog`) take their
 * German texts from the generic catalog with the same source — the key
 * migration 0069 used to build the generic rows from the typed ones.
 */
export const TYPED_CATALOG_NAME_SYNC = ["control_catalog", "risk_catalog"]
  .map((table) =>
    [
      `UPDATE ${table} AS t`,
      "SET name_de = c.name_de,",
      "    description_de = c.description_de,",
      "    updated_at = now()",
      "FROM catalog AS c",
      "WHERE c.source = t.source",
      "  AND c.scope = 'platform'",
      "  AND c.name_de IS NOT NULL",
      "  AND (t.name_de, t.description_de)",
      "      IS DISTINCT FROM (c.name_de, c.description_de);",
    ].join("\n"),
  )
  .join("\n\n");

const BLOCK_END = "-- <<< [OP-527] end of generated catalog name";

function blockStart(source: string): string {
  return `-- >>> [OP-527] German name of catalog "${source}" — generated from sql/catalog-names-i18n.json, do not edit by hand`;
}

function renderBlock(row: CatalogNameTranslation): string {
  return [
    blockStart(row.source),
    "-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)",
    renderCatalogNameUpdate([row]),
    BLOCK_END,
  ].join("\n");
}

/** Removes every generated catalog name block from a seed file's text. */
export function stripCatalogNameBlocks(text: string): string {
  const re = new RegExp(
    `\\n\\n-- >>> \\[OP-527\\] German name of catalog "[^"]+"[\\s\\S]*?${BLOCK_END.replace(/[[\]]/g, "\\$&")}`,
    "g",
  );
  return text.replace(re, "");
}

const CATALOG_INSERT = /INSERT INTO catalog\s*\(([^)]*)\)/g;

/** Index just past the `;` ending the statement at `start`, outside quotes. */
function statementEnd(text: string, start: number): number {
  let quoted = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'") quoted = !quoted;
    else if (ch === ";" && !quoted) return i + 1;
  }
  throw new Error(`unterminated statement at offset ${start}`);
}

/** The `source` literal of every catalog an SQL text inserts, in order. */
export function insertedCatalogSources(
  text: string,
  lenient = false,
): { source: string; end: number }[] {
  const result: { source: string; end: number }[] = [];
  for (const m of text.matchAll(CATALOG_INSERT)) {
    const end = statementEnd(text, m.index);
    const statement = text.slice(m.index, end);
    const columns = m[1]!.split(",").map((c) => c.trim());
    const sourceIndex = columns.indexOf("source");
    // Every catalog INSERT names its columns, starts with the id (a literal
    // or gen_random_uuid()) and has only string values up to `source`:
    // id, name, description, catalog_type, [scope,] source.
    const values = [
      ...statement
        .slice(m[0].length)
        .matchAll(/'((?:[^']|'')*)'|gen_random_uuid\(\)/g),
    ].map((l) => l[1] ?? "");
    const source = values[sourceIndex];
    if (sourceIndex < 0 || source === undefined || source === "") {
      // Migration 0069 copies the typed tables with INSERT … SELECT and has
      // no literal source; only migrations are read leniently.
      if (lenient) continue;
      throw new Error(`cannot find the source of: ${statement.slice(0, 120)}`);
    }
    result.push({ source, end });
  }
  return result;
}

/**
 * Seed file name → expected text with one generated block after each
 * catalog INSERT whose source has a German name. Files without a catalog
 * INSERT are returned unchanged.
 */
export function renderCatalogNameSeedFiles(
  names: CatalogNameTranslation[],
  seedFiles: Map<string, string>,
): Map<string, string> {
  const bySource = new Map(names.map((n) => [n.source, n]));
  const result = new Map<string, string>();
  for (const [file, text] of seedFiles) {
    const stripped = stripCatalogNameBlocks(text);
    let out = "";
    let last = 0;
    for (const { source, end } of insertedCatalogSources(stripped)) {
      const row = bySource.get(source);
      out += stripped.slice(last, end);
      if (row) out += `\n\n${renderBlock(row)}`;
      last = end;
    }
    result.set(file, out + stripped.slice(last));
  }
  return result;
}

/**
 * Every SQL seed file that may insert catalog rows: the catalog seeds and the
 * platform reference catalogs (OP-525).
 */
export function readCatalogNameSeeds(
  dir: string = SQL_DIR,
): Map<string, string> {
  return new Map(
    readdirSync(dir)
      .filter(
        (f) =>
          /^seed_catalog_.*\.sql$/.test(f) ||
          f === "seed_fachliche_stammdaten.sql",
      )
      .sort()
      .map((f) => [f, readFileSync(join(dir, f), "utf8")]),
  );
}

/** Sources of the catalogs only migrations create (no seed file). */
export function migrationCatalogSources(dir: string = DRIZZLE_DIR): string[] {
  const sources = new Set<string>();
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql"))) {
    const text = readFileSync(join(dir, f), "utf8");
    for (const { source } of insertedCatalogSources(text, true)) {
      sources.add(source);
    }
  }
  return [...sources].sort();
}
