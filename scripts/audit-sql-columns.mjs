#!/usr/bin/env node
/**
 * [OP-462]
 *
 * Raw SQL written with Drizzle's `sql` template is not type-checked against
 * the schema. A reference to a column or table that does not exist
 * (`d.dsr_type` on `dsr`, whose column is `request_type`; `FROM incident`,
 * whose table is `security_incident`) makes Postgres reject the statement,
 * and the route answers 500 on every call. An endpoint sweep of the test
 * server on 2026-10-26 found eleven such routes.
 *
 * What the scan does:
 *   1. Collects the columns of every table from `pgTable("t", { … })` in
 *      `packages/db/src/schema` and from the migrations (`CREATE TABLE`,
 *      `ALTER TABLE … ADD COLUMN`), so a column that exists only in the
 *      database is not reported. Views (`CREATE [MATERIALIZED] VIEW`) count
 *      as known relations with unknown columns.
 *   2. Extracts every `sql\`…\`` template outside tests and resolves the
 *      aliases of its FROM/JOIN clauses.
 *   3. Reports a FROM/JOIN relation that is neither a table, a view, nor a
 *      CTE or subquery alias of the same statement, and a qualified column
 *      `alias.col` whose table is known but has no such column.
 *
 * Unqualified columns are not checked: telling them apart from functions,
 * keywords and output aliases is guesswork.
 *
 * [OP-463] A third kind, "array": `ANY(${values})` with a JavaScript array.
 * Drizzle expands it to `ANY(($1, $2))`, which Postgres rejects. Accepted
 * inside ANY(…) are only `pgArray(…)` (`@grc/db`), a local `uuidArray(…)`,
 * `sql.raw(…)` and a column reference (`table.column`).
 *
 * Usage:
 *   node scripts/audit-sql-columns.mjs [--json] [--root DIR] --max N
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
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

// ── 1. Relations and their columns ──────────────────────────────────────────
/** table → Set of columns; a view maps to null (columns unknown). */
const relations = new Map();
const addColumn = (table, col) => {
  const set = relations.get(table) ?? new Set();
  set.add(col);
  relations.set(table, set);
};

const schemaFiles = walk(SCHEMA_DIR);
for (const file of schemaFiles) {
  const src = stripComments(fs.readFileSync(file, "utf8"));
  const starts = [...src.matchAll(/pgTable\(\s*"(\w+)"/g)];
  starts.forEach((m, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].index : src.length;
    const body = src.slice(m.index, end);
    // Column builders: `name: anything("col_name"` inside the table object.
    for (const c of body.matchAll(/^\s*\w+\s*:\s*[\w.]+\(\s*"(\w+)"/gm)) {
      addColumn(m[1], c[1]);
    }
    if (!relations.has(m[1])) relations.set(m[1], new Set());
  });
}

if (fs.existsSync(MIGRATIONS_DIR)) {
  for (const name of fs.readdirSync(MIGRATIONS_DIR)) {
    if (!name.endsWith(".sql")) continue;
    const src = fs.readFileSync(path.join(MIGRATIONS_DIR, name), "utf8");
    for (const m of src.matchAll(
      /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"?public"?\.)?"?(\w+)"?\s*\(([\s\S]*?)\n\s*\)\s*;/gi,
    )) {
      if (!relations.has(m[1])) relations.set(m[1], new Set());
      for (const line of m[2].split("\n")) {
        const c = line.match(/^\s*"?([a-z_][a-z0-9_]*)"?\s+[a-z]/i);
        if (
          c &&
          !/^(constraint|primary|unique|foreign|check|exclude)$/i.test(c[1])
        ) {
          addColumn(m[1], c[1]);
        }
      }
    }
    for (const m of src.matchAll(
      /ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:"?public"?\.)?"?(\w+)"?\s+([\s\S]*?);/gi,
    )) {
      for (const c of m[2].matchAll(
        /ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)"?/gi,
      )) {
        addColumn(m[1], c[1]);
      }
      for (const c of m[2].matchAll(
        /RENAME\s+COLUMN\s+"?\w+"?\s+TO\s+"?(\w+)"?/gi,
      )) {
        addColumn(m[1], c[1]);
      }
    }
    for (const m of src.matchAll(
      /CREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"?public"?\.)?"?(\w+)"?/gi,
    )) {
      relations.set(m[1], null);
    }
    for (const m of src.matchAll(
      /ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:"?public"?\.)?"?(\w+)"?\s+RENAME\s+TO\s+"?(\w+)"?/gi,
    )) {
      if (!relations.has(m[2]))
        relations.set(m[2], relations.get(m[1]) ?? new Set());
    }
  }
}

// ── 2. Raw SQL templates ────────────────────────────────────────────────────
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
    // SQL comments ("-- traverse outward from discovered nodes") are prose.
    // Replaced by spaces of the same length so offsets keep pointing at lines.
    text = text.replace(/--[^\n]*/g, (c) => " ".repeat(c.length));
    out.push({ text, start });
    re.lastIndex = i + 1;
  }
  return out;
}

const KEYWORDS = new Set(
  "where on join left right inner outer full cross group order limit offset using set and or as lateral natural union having window returning values select from when then else end not in is null with only".split(
    " ",
  ),
);

const lineOf = (src, offset) => src.slice(0, offset).split("\n").length;

// [OP-465] `FROM table [alias] WHERE` with nothing between: one table only.
const SINGLE_TABLE_WHERE =
  /\bFROM\s+(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?(?:\s+(?:AS\s+)?([a-z_][a-z0-9_]*))?\s+WHERE\b/gi;
// An identifier, not after `.`, `::`, `$` or a quote, followed by a comparison
// (`=>` is a named argument: make_interval(days => 7)).
const UNQUALIFIED_COMPARED =
  /(^|[^\w.:$"'])([a-z_][a-z0-9_]*)\s*(?:=(?!>)|<>|!=|<=|>=|<|>|@>|&&|\bIS\b|\bIN\b|\bNOT\s+IN\b|\bBETWEEN\b|\bI?LIKE\b)/gi;
const NON_COLUMNS = new Set(
  "and or not null true false is in like ilike between exists any all some case when then else end now current_date current_timestamp current_time localtimestamp interval x".split(
    " ",
  ),
);

/**
 * [OP-468] Every `SELECT <list> FROM <one table>` in `text`: the table, the
 * bare identifiers of its list and the offset of the SELECT. A list item
 * counts only when it is a plain identifier, optionally `AS alias`; the FROM
 * must name one relation (no JOIN, no comma) and the list must not hold a
 * subquery.
 */
function singleTableSelects(text) {
  const out = [];
  for (const m of text.matchAll(/\bSELECT\b/gi)) {
    let depth = 0;
    let fromAt = -1;
    for (let i = m.index + 6; i < text.length; i++) {
      const ch = text[i];
      if (ch === "(") depth++;
      else if (ch === ")") {
        if (depth === 0) break;
        depth--;
      } else if (
        depth === 0 &&
        /^FROM\b/i.test(text.slice(i, i + 5)) &&
        /\W/.test(text[i - 1] ?? " ")
      ) {
        fromAt = i;
        break;
      }
    }
    if (fromAt < 0) continue;
    const list = text.slice(m.index + 6, fromAt);
    if (/\bSELECT\b/i.test(list)) continue;
    const rel = text
      .slice(fromAt + 4)
      .match(
        /^\s+(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?(?:\s+(?:AS\s+)?([a-z_][a-z0-9_]*))?(\s*(?:,|\bJOIN\b|\bLEFT\b|\bINNER\b|\bCROSS\b|\bRIGHT\b|\bFULL\b|\())?/i,
      );
    if (!rel || rel[3]) continue; // a second relation or a function
    if (
      rel[2] &&
      !KEYWORDS.has(rel[2].toLowerCase()) &&
      /,|JOIN/i.test(text.slice(fromAt, fromAt + 200).split(/\bWHERE\b/i)[0])
    ) {
      continue;
    }
    // Split the list at top-level commas.
    const items = [];
    let d = 0;
    let cur = "";
    for (const ch of list) {
      if (ch === "(") d++;
      if (ch === ")") d--;
      if (ch === "," && d === 0) {
        items.push(cur);
        cur = "";
      } else cur += ch;
    }
    items.push(cur);
    const columns = [];
    for (const raw of items) {
      const item = raw.trim().replace(/^DISTINCT\s+/i, "");
      const bare = item.match(
        /^"?([a-z_][a-z0-9_]*)"?(?:\s+(?:AS\s+)?"?[A-Za-z_][A-Za-z0-9_]*"?)?$/i,
      );
      if (bare) columns.push(bare[1]);
    }
    out.push({ table: rel[1], columns, at: m.index });
  }
  return out;
}

/**
 * The WHERE condition starting at `from`: up to the parenthesis that closes
 * the enclosing subquery or the next clause keyword, with nested
 * subqueries and string literals blanked out.
 */
function whereBody(text, from) {
  let depth = 0;
  let end = text.length;
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(") depth++;
    else if (ch === ")") {
      if (depth === 0) {
        end = i;
        break;
      }
      depth--;
    } else if (
      depth === 0 &&
      /\W/.test(text[i - 1] ?? " ") &&
      /^(GROUP|ORDER|LIMIT|HAVING|UNION|RETURNING|OFFSET|WINDOW|FOR\s+UPDATE)\b/i.test(
        text.slice(i, i + 12),
      )
    ) {
      end = i;
      break;
    }
  }
  let body = text.slice(from, end).replace(/'(?:[^']|'')*'/g, "''");
  // Blank nested subqueries innermost first; other parentheses keep their text.
  for (let guard = 0; guard < 50; guard++) {
    const next = body.replace(/\(([^()]*)\)/g, (_, inner) =>
      /\bSELECT\b/i.test(inner) ? " 0 " : `⟮${inner}⟯`,
    );
    if (next === body) break;
    body = next;
  }
  return body.replace(/⟮/g, "(").replace(/⟯/g, ")");
}

/**
 * [OP-538] The columns an INSERT or UPDATE in `text` writes: the column list
 * of `INSERT INTO t (a, b)` and the assignment targets of `UPDATE t SET a =
 * …, b = …`. Only plain identifiers count; an interpolated list (`$X`), a
 * tuple assignment `(a, b) = (…)` and anything else are skipped.
 */
function writtenColumns(text) {
  const out = [];
  const ident = /^\s*"?([a-z_][a-z0-9_]*)"?\s*$/i;
  for (const m of text.matchAll(
    /\bINSERT\s+INTO\s+(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?\s*(?:AS\s+[a-z_][a-z0-9_]*\s*)?\(([^()]*)\)/gi,
  )) {
    const columns = [];
    for (const item of m[2].split(",")) {
      const c = item.match(ident);
      if (c) columns.push(c[1]);
    }
    out.push({ table: m[1], columns, at: m.index });
  }
  for (const m of text.matchAll(
    /\bUPDATE\s+(?:ONLY\s+)?(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?(?:\s+(?:AS\s+)?(?!SET\b)[a-z_][a-z0-9_]*)?\s+SET\s/gi,
  )) {
    // The SET list: up to WHERE/FROM/RETURNING at depth 0, or the
    // parenthesis that closes an enclosing statement.
    let depth = 0;
    let end = text.length;
    const from = m.index + m[0].length;
    for (let i = from; i < text.length; i++) {
      const ch = text[i];
      if (ch === "(") depth++;
      else if (ch === ")") {
        if (depth === 0) {
          end = i;
          break;
        }
        depth--;
      } else if (
        depth === 0 &&
        /\W/.test(text[i - 1] ?? " ") &&
        /^(WHERE|FROM|RETURNING)\b/i.test(text.slice(i, i + 10))
      ) {
        end = i;
        break;
      }
    }
    const list = text.slice(from, end).replace(/'(?:[^']|'')*'/g, "''");
    const items = [];
    let d = 0;
    let cur = "";
    for (const ch of list) {
      if (ch === "(") d++;
      if (ch === ")") d--;
      if (ch === "," && d === 0) {
        items.push(cur);
        cur = "";
      } else cur += ch;
    }
    items.push(cur);
    const columns = [];
    for (const item of items) {
      const c = item.match(/^\s*"?([a-z_][a-z0-9_]*)"?\s*=(?!>)/i);
      if (c) columns.push(c[1]);
    }
    out.push({ table: m[1], columns, at: m.index });
  }
  return out;
}

// Every column name of every table: `EXTRACT(year FROM created_at)` and
// `SUBSTRING(x FROM y)` put a column after FROM.
const anyColumn = new Set();
for (const cols of relations.values())
  for (const c of cols ?? []) anyColumn.add(c);

const violations = [];
const files = SCAN_ROOTS.flatMap((root) => walk(root)).filter(
  (f) =>
    !f.startsWith(SCHEMA_DIR) &&
    // Seed files carry catalogue prose in their templates.
    !/[\\/]seed[^\\/]*\.ts$/.test(f) &&
    !/[\\/](tests?|__tests__|e2e)[\\/]|\.(test|spec)\.tsx?$/.test(f),
);

for (const file of files) {
  const src = fs.readFileSync(file, "utf8");
  if (!src.includes("sql`") && !src.includes("sql<")) continue;
  const templates = sqlTemplates(src);
  // CTE names and derived-table aliases of the whole file: a CTE is often
  // defined in one fragment and used in another that is interpolated into it.
  const local = new Set();
  for (const { text } of templates) {
    // `name AS (`, and `name(col, …) AS (` of a recursive CTE.
    for (const m of text.matchAll(
      /\b(\w+)\s*(?:\([^()]*\))?\s+AS\s*(?:NOT\s+)?(?:MATERIALIZED\s+)?\(/gi,
    )) {
      local.add(m[1].toLowerCase());
    }
    for (const m of text.matchAll(/\)\s+(?:AS\s+)?(\w+)/gi)) {
      local.add(m[1].toLowerCase());
    }
  }
  for (const { text, start } of templates) {
    // [OP-538] The column list of an INSERT and the targets of an UPDATE
    // … SET. Both are unqualified, and an `INSERT … VALUES` has no FROM, so
    // the checks below never looked at them: `INSERT INTO risk (…,
    // inherent_score, …)` in two ERM sync routes failed with 42703 on every
    // call. Both lists name columns of exactly one table, so an unknown name
    // is a defect, not a guess.
    for (const w of writtenColumns(text)) {
      const cols = relations.get(w.table);
      if (!cols || cols.size === 0) continue;
      for (const col of w.columns) {
        if (cols.has(col)) continue;
        violations.push({
          file: path.relative(ROOT, file).replace(/\\/g, "/"),
          line: lineOf(src, start + w.at),
          kind: "column",
          ref: `${w.table}.${col}`,
        });
      }
    }

    // Only statements: a fragment without FROM/JOIN has nothing to resolve.
    if (!/\b(FROM|JOIN)\b/i.test(text)) continue;

    const aliases = new Map(); // alias → table
    const relRe =
      /\b(FROM|JOIN)\s+(?:LATERAL\s+)?(?:ONLY\s+)?(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?(\s*\(|\.)?(?:\s+(?:AS\s+)?([a-z_][a-z0-9_]*))?/gi;
    for (const m of text.matchAll(relRe)) {
      const name = m[2];
      // `(` — a function: generate_series(…); `.` — another schema
      // (information_schema.columns) or a qualified column in EXTRACT(… FROM t.col).
      if (m[3]) continue;
      if (KEYWORDS.has(name.toLowerCase())) continue;
      if (/^\$X/.test(name) || /^pg_/.test(name)) continue;
      if (!relations.has(name) && anyColumn.has(name)) continue;
      const alias = m[4] && !KEYWORDS.has(m[4].toLowerCase()) ? m[4] : null;
      if (!relations.has(name) && !local.has(name.toLowerCase())) {
        violations.push({
          file: path.relative(ROOT, file).replace(/\\/g, "/"),
          line: lineOf(src, start + m.index),
          kind: "relation",
          ref: name,
        });
        continue;
      }
      aliases.set(name, name);
      if (alias) aliases.set(alias, name);
    }

    for (const m of text.matchAll(
      /\b([a-z_][a-z0-9_]*)\.("?)([a-z_][a-z0-9_]*)\2(?!\s*\()/gi,
    )) {
      const table = aliases.get(m[1]);
      if (!table) continue;
      const cols = relations.get(table);
      if (!cols || cols.size === 0) continue; // a view, or a table we know no columns of
      if (m[3] === "*" || cols.has(m[3])) continue;
      violations.push({
        file: path.relative(ROOT, file).replace(/\\/g, "/"),
        line: lineOf(src, start + m.index),
        kind: "column",
        ref: `${table}.${m[3]}`,
      });
    }

    // [OP-465] Unqualified columns where they cannot belong to anything else:
    // the WHERE clause of a statement or subquery that reads ONE table
    // (`(SELECT COUNT(*) FROM dsr WHERE … AND due_date < now())` — the
    // OP-464 defect). Only identifiers followed by a comparison are checked.
    for (const m of text.matchAll(SINGLE_TABLE_WHERE)) {
      const table = m[1];
      if (m[2] && KEYWORDS.has(m[2].toLowerCase())) continue;
      const cols = relations.get(table);
      if (!cols || cols.size === 0) continue;
      const body = whereBody(text, m.index + m[0].length);
      for (const c of body.matchAll(UNQUALIFIED_COMPARED)) {
        const col = c[2];
        if (cols.has(col) || NON_COLUMNS.has(col.toLowerCase())) continue;
        violations.push({
          file: path.relative(ROOT, file).replace(/\\/g, "/"),
          line: lineOf(src, start + m.index),
          kind: "column",
          ref: `${table}.${col}`,
        });
      }
    }

    // [OP-468] The SELECT list of a statement that reads one table: a bare
    // column (`SELECT id, title, risk_level FROM risk` — `risk` has no
    // risk_level). Expressions, functions and literals are skipped.
    for (const sel of singleTableSelects(text)) {
      const cols = relations.get(sel.table);
      if (!cols || cols.size === 0) continue;
      for (const col of sel.columns) {
        if (cols.has(col) || NON_COLUMNS.has(col.toLowerCase())) continue;
        violations.push({
          file: path.relative(ROOT, file).replace(/\\/g, "/"),
          line: lineOf(src, start + sel.at),
          kind: "column",
          ref: `${sel.table}.${col}`,
        });
      }
    }
  }

  // [OP-463] JavaScript arrays in ANY(${…}), read from the source itself
  // (the templates above have their interpolations replaced).
  const code = src.replace(/^\s*(\/\/|\*).*$/gm, (c) => " ".repeat(c.length));
  for (const m of code.matchAll(
    /ANY\s*\(\s*\$\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g,
  )) {
    const expr = m[1].trim();
    if (/^(pgArray|uuidArray|sql\.raw)\(/.test(expr)) continue;
    if (/^[A-Za-z_]\w*\.\w+$/.test(expr)) continue; // a Drizzle column
    violations.push({
      file: path.relative(ROOT, file).replace(/\\/g, "/"),
      line: lineOf(src, m.index),
      kind: "array",
      ref: expr,
    });
  }
}

const count = violations.length;
const fatal = count > max;
if (asJson) {
  console.log(JSON.stringify({ count, max, violations }, null, 2));
} else {
  for (const v of violations) {
    console.log(
      `${v.file}:${v.line}  ${
        v.kind === "relation"
          ? "unknown table or view"
          : v.kind === "array"
            ? "JS array in ANY(), use pgArray:"
            : "unknown column"
      } ${v.ref}`,
    );
  }
  console.log(
    `[audit-sql-columns] ${count} unknown table/column reference(s) or array parameter(s) in raw SQL` +
      (Number.isFinite(max)
        ? ` (budget ${max})`
        : " (advisory — no --max given)"),
  );
}
process.exit(fatal ? 1 : 0);
