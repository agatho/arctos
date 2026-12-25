// [OP-462] ENTITY_TABLE_MAP is spliced into raw SQL, so neither TypeScript nor
// Drizzle checks it. This test reads the table definitions from the Drizzle
// schema sources (`pgTable("name", { key: builder("column", …) })`) and
// asserts that every table and column the map names exists.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
import { ENTITY_TABLE_MAP } from "../entity-table-map";

const SCHEMA_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../db/src/schema",
);

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

/** table name -> column names, parsed from the Drizzle schema sources. */
function loadSchemaColumns(): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>();
  for (const file of readdirSync(SCHEMA_DIR)) {
    if (!file.endsWith(".ts")) continue;
    const src = stripComments(readFileSync(join(SCHEMA_DIR, file), "utf8"));
    const starts = [...src.matchAll(/pgTable\(\s*"(\w+)"/g)];
    starts.forEach((m, i) => {
      const end = starts[i + 1]?.index ?? src.length;
      const body = src.slice(m.index ?? 0, end);
      const cols = tables.get(m[1]!) ?? new Set<string>();
      for (const c of body.matchAll(/^\s*\w+\s*:\s*[\w.]+\(\s*"(\w+)"/gm)) {
        cols.add(c[1]!);
      }
      tables.set(m[1]!, cols);
    });
  }
  return tables;
}

const schema = loadSchemaColumns();

describe("ENTITY_TABLE_MAP matches the Drizzle schema", () => {
  it("finds the schema at all", () => {
    // Guards against a broken parser passing every check vacuously.
    expect(schema.get("risk")?.has("title")).toBe(true);
  });

  for (const [entityType, config] of Object.entries(ENTITY_TABLE_MAP)) {
    it(`${entityType}: table and columns exist`, () => {
      const columns = schema.get(config.table);
      expect(columns, `table ${config.table} not in schema`).toBeDefined();
      const named = [
        config.nameCol,
        config.statusCol,
        config.severityCol,
        config.elementIdCol,
      ].filter((c): c is string => c !== undefined);
      const missing = named.filter((c) => !columns!.has(c));
      expect(missing, `${config.table} has no column(s)`).toEqual([]);
    });
  }
});
