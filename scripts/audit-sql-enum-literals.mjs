#!/usr/bin/env node
/**
 * [OP-457]
 *
 * Raw SQL written with Drizzle's `sql` template is not type-checked. A
 * comparison such as `f.status NOT IN ('closed', 'cancelled')` against an
 * enum column whose type has no value `cancelled` is not a harmless
 * no-match: Postgres rejects the whole statement with
 * `invalid input value for enum finding_status: "cancelled"`, and the route
 * answers 500 on every call. Found on the test server 2026-10-26 in four
 * dashboard and DPMS routes; the scan below found the same defect in more
 * places, among them the audit status gate.
 *
 * What the scan does:
 *   1. Reads every `pgEnum("name", [...])` under `packages/db/src/schema` and
 *      adds values from `ALTER TYPE name ADD VALUE` in the migrations, so a
 *      value that exists only in the database is not reported.
 *   2. Maps `pgTable("table", { col: someEnum("col") })` columns to their enum.
 *   3. Extracts every `sql\`...\`` template outside tests, resolves the
 *      aliases of its FROM/JOIN clauses, and checks string literals compared
 *      with `=`, `<>`, `!=` or `[NOT] IN (...)` against an enum column.
 *
 * It does not see comparisons whose column is interpolated
 * (`${finding.status} = 'x'`); Drizzle's typed operators cover most of those.
 * An unqualified column is reported only when the literal is invalid for
 * every table of the statement that has an enum column of that name.
 *
 * Usage:
 *   node scripts/audit-sql-enum-literals.mjs [--json] [--root DIR] --max N
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
// `--root` points the scan at another tree (the test's fixture).
const rootIdx = argv.indexOf("--root");
const ROOT =
  rootIdx >= 0
    ? path.resolve(argv[rootIdx + 1])
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const asJson = argv.includes("--json");
const maxIdx = argv.indexOf("--max");
const max = maxIdx >= 0 ? Number(argv[maxIdx + 1]) : Number.POSITIVE_INFINITY;

const SCHEMA_DIR = path.join(ROOT, "packages/db/src/schema");
const MIGRATIONS_DIR = path.join(ROOT, "packages/db/drizzle");
const SCAN_ROOTS = ["apps/web/src", "apps/worker/src", "packages"].map((p) =>
  path.join(ROOT, p),
);

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(p);
  }
  return out;
}

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

// ── 1. Enums ────────────────────────────────────────────────────────────────
const enumValuesByName = new Map(); // db type name → Set of values
const enumNameByVar = new Map(); // JS variable → db type name
const schemaFiles = walk(SCHEMA_DIR);
for (const file of schemaFiles) {
  const src = stripComments(fs.readFileSync(file, "utf8"));
  const re =
    /(?:export\s+)?const\s+(\w+)\s*=\s*pgEnum\(\s*"(\w+)"\s*,\s*\[([\s\S]*?)\]\s*\)/g;
  for (const m of src.matchAll(re)) {
    const values = [...m[3].matchAll(/"([^"]*)"/g)].map((v) => v[1]);
    enumNameByVar.set(m[1], m[2]);
    const set = enumValuesByName.get(m[2]) ?? new Set();
    values.forEach((v) => set.add(v));
    enumValuesByName.set(m[2], set);
  }
}
if (fs.existsSync(MIGRATIONS_DIR)) {
  for (const name of fs.readdirSync(MIGRATIONS_DIR)) {
    if (!name.endsWith(".sql")) continue;
    const src = fs.readFileSync(path.join(MIGRATIONS_DIR, name), "utf8");
    const re =
      /ALTER\s+TYPE\s+(?:"?public"?\.)?"?(\w+)"?\s+ADD\s+VALUE\s+(?:IF\s+NOT\s+EXISTS\s+)?'([^']*)'/gi;
    for (const m of src.matchAll(re)) {
      const set = enumValuesByName.get(m[1]);
      if (set) set.add(m[2]);
    }
  }
}

// ── 2. Enum columns per table ───────────────────────────────────────────────
const enumColumns = new Map(); // table → Map(column → db enum name)
const enumVarPattern = [...enumNameByVar.keys()].join("|");
for (const file of schemaFiles) {
  const src = stripComments(fs.readFileSync(file, "utf8"));
  const starts = [...src.matchAll(/pgTable\(\s*"(\w+)"/g)];
  starts.forEach((m, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].index : src.length;
    const body = src.slice(m.index, end);
    const cols = enumColumns.get(m[1]) ?? new Map();
    const re = new RegExp(`\\b(${enumVarPattern})\\(\\s*"(\\w+)"`, "g");
    for (const c of body.matchAll(re)) cols.set(c[2], enumNameByVar.get(c[1]));
    if (cols.size) enumColumns.set(m[1], cols);
  });
}

// ── 3. Raw SQL templates ────────────────────────────────────────────────────
/** Returns [{ text, start }] for every sql`...` template; `${…}` → `$X`. */
function sqlTemplates(src) {
  const out = [];
  const re = /\bsql(?:<[^>`]*>)?`/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    const start = i;
    let text = "";
    while (i < src.length && src[i] !== "`") {
      if (src[i] === "\\") {
        text += src[i + 1] ?? "";
        i += 2;
      } else if (src[i] === "$" && src[i + 1] === "{") {
        let depth = 1;
        i += 2;
        while (i < src.length && depth > 0) {
          if (src[i] === "{") depth++;
          else if (src[i] === "}") depth--;
          i++;
        }
        text += "$X";
      } else {
        text += src[i++];
      }
    }
    out.push({ text, start });
    re.lastIndex = i + 1;
  }
  return out;
}

const KEYWORDS = new Set(
  "where on join left right inner outer full cross group order limit offset using set and or as lateral natural union having window returning values select from when then else end not in is null".split(
    " ",
  ),
);

/** Alias → table, plus every FROM/JOIN table with its position. */
function aliasesOf(text) {
  const map = new Map();
  const positions = [];
  const re = /\b(?:FROM|JOIN)\s+"?(\w+)"?(?:\s+(?:AS\s+)?(\w+))?/gi;
  for (const m of text.matchAll(re)) {
    const table = m[1];
    if (KEYWORDS.has(table.toLowerCase())) continue;
    // Tables without enum columns count too: they decide which table an
    // unqualified column belongs to.
    map.set(table, table);
    positions.push({ table, at: m.index });
    if (m[2] && !KEYWORDS.has(m[2].toLowerCase())) map.set(m[2], table);
  }
  return { map, positions };
}

/**
 * An unqualified column belongs to the nearest preceding FROM/JOIN table (a
 * scalar subquery's own table). Only when no table precedes it, every table
 * of the statement with an enum column of that name is a candidate.
 */
function tablesForUnqualified(positions, col, at) {
  const before = positions.filter((p) => p.at < at);
  if (before.length) return [before[before.length - 1].table];
  return [
    ...new Set(
      positions
        .filter((p) => enumColumns.get(p.table)?.has(col))
        .map((p) => p.table),
    ),
  ];
}

function lineOf(src, offset) {
  return src.slice(0, offset).split("\n").length;
}

const violations = [];
const files = SCAN_ROOTS.flatMap((root) => walk(root)).filter(
  (f) =>
    !f.startsWith(SCHEMA_DIR) &&
    !/[\\/](tests?|__tests__|e2e)[\\/]|\.(test|spec)\.tsx?$/.test(f),
);
for (const file of files) {
  const src = fs.readFileSync(file, "utf8");
  if (!src.includes("sql`") && !src.includes("sql<")) continue;
  for (const { text, start } of sqlTemplates(src)) {
    const { map: aliases, positions } = aliasesOf(text);
    if (!aliases.size) continue;
    const checks = [];
    const inRe = /(?:\b(\w+)\.)?\b(\w+)\s+(?:NOT\s+)?IN\s*\(([^()]*)\)/gi;
    for (const m of text.matchAll(inRe)) {
      const items = m[3].split(",").map((s) => s.trim());
      if (!items.length || !items.every((s) => /^'[^']*'$/.test(s))) continue;
      checks.push({
        alias: m[1],
        col: m[2],
        literals: items.map((s) => s.slice(1, -1)),
        at: m.index,
      });
    }
    const eqRe = /(?:\b(\w+)\.)?\b(\w+)\s*(?:=|<>|!=)\s*'([^']*)'/g;
    for (const m of text.matchAll(eqRe)) {
      checks.push({ alias: m[1], col: m[2], literals: [m[3]], at: m.index });
    }
    for (const c of checks) {
      const candidates = c.alias
        ? [aliases.get(c.alias)].filter(Boolean)
        : tablesForUnqualified(positions, c.col, c.at);
      const enums = candidates
        .map((t) => ({ table: t, type: enumColumns.get(t)?.get(c.col) }))
        .filter((e) => e.type);
      if (!enums.length) continue;
      for (const literal of c.literals) {
        const validSomewhere = enums.some((e) =>
          enumValuesByName.get(e.type)?.has(literal),
        );
        if (validSomewhere) continue;
        const e = enums[0];
        violations.push({
          file: path.relative(ROOT, file).replace(/\\/g, "/"),
          line: lineOf(src, start + c.at),
          column: `${e.table}.${c.col}`,
          type: e.type,
          literal,
        });
      }
    }
  }
}

const count = violations.length;
const fatal = count > max;
if (asJson) {
  console.log(JSON.stringify({ count, max, violations }, null, 2));
} else {
  for (const v of violations) {
    console.log(
      `${v.file}:${v.line}  '${v.literal}' is not a value of ${v.type} (${v.column})`,
    );
  }
  console.log(
    `[audit-sql-enum-literals] ${count} invalid enum literal(s) in raw SQL` +
      (Number.isFinite(max)
        ? ` (budget ${max})`
        : " (advisory — no --max given)"),
  );
}
process.exit(fatal ? 1 : 0);
