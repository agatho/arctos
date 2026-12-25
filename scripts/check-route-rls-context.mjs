#!/usr/bin/env node
/**
 * check-route-rls-context.mjs — RLS request-context coverage ratchet.
 *
 * Background (#SEC-F01b-RUN, PR #414): under the Next.js App Router runtime a
 * route handler's bare `db.*` reads only run inside the request-scoped RLS
 * context when the handler is wrapped in `withErrorHandler` (which opens the
 * `requestDbStorage.run(...)` frame that `withAuth` → establishRequestScopedContext
 * mutates). A route that calls `withAuth` and issues bare `db.select/query/
 * insert/update/delete/execute` WITHOUT either:
 *    - `withErrorHandler` (opens the ALS frame), or
 *    - a read/audit-context helper (withReadContext / withAuditContext /
 *      withOrgReadContext / withUserReadContext — these open their own
 *      SET LOCAL transaction and don't need the ALS frame)
 * runs context-less. Under the non-superuser `grc_app` role RLS then filters
 * every row (empty 200) or faults (empty-body 500). This is fail-CLOSED — no
 * cross-tenant leak — but the route is functionally broken.
 *
 * This guard is a RATCHET: the set of offending routes lives in
 * `route-rls-context-baseline.txt` and may only SHRINK.
 *   - A NEW offender (not in the baseline) fails CI → wrap it in withErrorHandler.
 *   - A FIXED offender (in the baseline but no longer matching) fails CI → remove
 *     it from the baseline so the ratchet tightens.
 *
 * Run:  node scripts/check-route-rls-context.mjs
 * Auto-refresh baseline (local, after fixing/adding intentionally):
 *       node scripts/check-route-rls-context.mjs --write-baseline
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, "..");
const API_DIR = path.join(REPO, "apps", "web", "src", "app", "api");
const BASELINE = path.join(__dirname, "route-rls-context-baseline.txt");

const RE_AUTH = /\bwithAuth\b/;
const RE_WEH = /\bwithErrorHandler\b/;
// [ARCTOS-FULL-2026-08-31 · OP-084] `runWithRequestContext` was missing from
// this list. It is the EXPLICIT frame from packages/db/src/request-context.ts:
// it reserves a connection of its own, sets the GUCs on it and returns it
// afterwards — exactly what the three read helpers do too, only without
// their read filter. A route using it (the iCal feed does) was therefore
// reported as a finding, although it takes the stronger of the two paths.
const RE_RC =
  /\b(with(Read|Audit|OrgRead|UserRead)Context|runWithRequestContext)\b/;
const RE_DBREAD = /\bdb\.(select|query|insert|update|delete|execute)\b/;

/**
 * [ARCTOS-FULL-2026-08-31 · OP-084] Strip comments and strings BEFORE
 * matching.
 *
 * The guard read the file raw. With this rule set that is fatal, because the
 * justifications in this repository QUOTE the forbidden form: the iCal feed
 * explains in its header comment that it "uses no `withAuth`" and what the
 * former `db.execute(...)` looked like — both patterns matched, neither of
 * them is code. A guard that reads comments too punishes the documentation of
 * a fixed defect like the defect itself; an author learns from it not to
 * write the reason down. Exactly the class of perverse incentive this audit
 * found at several gates.
 *
 * Deliberately a character scanner and not a parser: it only needs to know
 * where code ends, not what the code means. Template literals stay —
 * `db.execute(sql`…`)` is IN the code and is meant to match.
 */
function stripCommentsAndStrings(src) {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    if (c === "/" && c2 === "/") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && c2 === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (c === '"' || c === "'") {
      const quote = c;
      i++;
      while (i < n && src[i] !== quote) {
        if (src[i] === "\\") i++;
        i++;
      }
      i++;
      out += '""';
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** Recursively collect every route.ts under API_DIR. */
function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const fp = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(fp, out);
    else if (ent.name === "route.ts") out.push(fp);
  }
  return out;
}

function rel(fp) {
  return path.relative(API_DIR, fp).split(path.sep).join("/");
}

/** A route "offends" if it authenticates + reads db directly but opens no context frame. */
function offends(rawSrc) {
  const src = stripCommentsAndStrings(rawSrc);
  return (
    RE_AUTH.test(src) &&
    RE_DBREAD.test(src) &&
    !RE_WEH.test(src) &&
    !RE_RC.test(src)
  );
}

const current = walk(API_DIR)
  .filter((fp) => offends(fs.readFileSync(fp, "utf8")))
  .map(rel)
  .sort();

if (process.argv.includes("--write-baseline")) {
  const header = fs.existsSync(BASELINE)
    ? fs
        .readFileSync(BASELINE, "utf8")
        .split("\n")
        .filter((l) => l.trimStart().startsWith("#"))
        .join("\n") + "\n"
    : "";
  fs.writeFileSync(
    BASELINE,
    header + current.join("\n") + (current.length ? "\n" : ""),
  );
  console.log(`baseline rewritten: ${current.length} entries`);
  process.exit(0);
}

const baseline = fs.existsSync(BASELINE)
  ? fs
      .readFileSync(BASELINE, "utf8")
      .split("\n")
      .map((l) => l.trim())
      // [ARCTOS-FULL-2026-08-31 · OP-084] Allow comment lines. Since this wave
      // the list has 0 entries; without header text the file would be empty
      // and nobody would know that the 0 is a measurement and not a loss.
      .filter((l) => l && !l.startsWith("#"))
  : [];
const baseSet = new Set(baseline);
const curSet = new Set(current);

const newOffenders = current.filter((f) => !baseSet.has(f));
const fixed = baseline.filter((f) => !curSet.has(f));

let bad = false;
if (newOffenders.length) {
  bad = true;
  console.error(
    `\n✗ ${newOffenders.length} NEW route(s) do authenticated bare db.* reads ` +
      `without a request-scoped RLS context frame.\n` +
      `  Wrap the handler(s) in withErrorHandler (from @/lib/api-wrapper) or use a\n` +
      `  withReadContext/withAuditContext helper. See #SEC-F01b-RUN / PR #414.\n`,
  );
  for (const f of newOffenders) console.error(`    + ${f}`);
}
if (fixed.length) {
  bad = true;
  console.error(
    `\n✗ ${fixed.length} baseline route(s) no longer offend — tighten the ratchet\n` +
      `  by removing them from scripts/route-rls-context-baseline.txt\n` +
      `  (or run: node scripts/check-route-rls-context.mjs --write-baseline).\n`,
  );
  for (const f of fixed) console.error(`    - ${f}`);
}

if (bad) process.exit(1);
console.log(
  `✓ route RLS-context ratchet holds — ${current.length} known-unwrapped ` +
    `route(s) in baseline, 0 new.`,
);
