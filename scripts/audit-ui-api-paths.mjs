#!/usr/bin/env node
/**
 * [OP-466]
 *
 * The web UI calls API paths under `/api/v1/...` by string. Nothing checked
 * that such a path has a `route.ts` under `apps/web/src/app/api/v1`, so a
 * typo or a route that lives elsewhere answers 404 in production and the
 * page shows an error or stays empty. Found 2026-10-27 with 78 references,
 * among them `controls/campaigns/:id` (the route is
 * `control-test-campaigns/[id]`) and `esg/reports/:year` (the routes are
 * `esg/report/[year]/...`).
 *
 * What the scan does:
 *   1. Builds the route tree from every `route.ts` under
 *      `apps/web/src/app/api/v1`. `[x]` is a parameter segment, `[...x]` a
 *      catch-all, `[[...x]]` an optional catch-all.
 *   2. Reads every string or template literal in `apps/web/src` (outside
 *      tests and outside the API routes themselves) that starts with
 *      `/api/v1/`, cut at the first `?`, `#`, quote or whitespace. Each
 *      `${...}` becomes an interpolated segment.
 *   3. Reports the reference when no route matches it.
 *
 * Matching rules:
 *   - A literal segment matches the same literal, or a parameter segment.
 *   - An interpolated segment matches a parameter segment.
 *   - The LAST segment, when interpolated, may also match a literal segment,
 *     but only one that exists in the tree at that position under the same
 *     prefix — an action name next to its sibling routes:
 *     `registrations/${id}/${action}` is matched because
 *     `registrations/[id]/approve|reject|resend` exist, and
 *     `budget/${year}/${action}` because `budget/[year]/submit|approve` do.
 *     The scan cannot tell which action names the code passes; it only
 *     proves that the prefix leads to routes. Two limits keep the rule from
 *     hiding real misses: it applies to the last segment only, and only when
 *     no earlier LITERAL segment of the reference had to be taken as a
 *     parameter — otherwise `budget/report/${year}` would pass as
 *     `budget/[year]/<action>`. `controls/campaigns/${id}` is still
 *     reported, because no route has `campaigns` after `controls`.
 *
 * Skipped, because they are not calls:
 *   - references inside comments;
 *   - placeholders such as `/api/v1/...` or `/api/v1/…`;
 *   - strings that end with `/` — prefix checks and concatenation heads
 *     (`"/api/v1/auth/"`, `"/api/v1/risks/" + id`);
 *   - files that hold path PREFIXES for request matching rather than calls
 *     (`PREFIX_FILES` below: the rate-limit policy table and the external
 *     auditor allow-list);
 *   - a segment that mixes text and interpolation (`foo-${x}`), and a path
 *     whose first segment is interpolated (`/api/v1/${module}/${id}`), which
 *     the scan cannot resolve.
 *
 * [OP-469] A `fetch(path, { method: "X" })` with a literal method is also
 * checked against the methods the matched route.ts exports; a route that
 * exists but lacks the method answers 405. Found 2026-10-27: PATCH to
 * PUT-only routes (asset, process, work-item status, comment resolution),
 * POST to the PUT-only materiality finalize, PUT to the POST-only budget
 * lines. Computed methods and catch-all routes are not checked.
 *
 * Not seen: a literal path that fits a parameter route without validation
 * (`/api/v1/controls/campaigns` matched `controls/[id]`).
 *
 * Usage:
 *   node scripts/audit-ui-api-paths.mjs [--json] [--root DIR] --max N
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

const API_DIR = path.join(ROOT, "apps/web/src/app/api/v1");
const SRC_DIR = path.join(ROOT, "apps/web/src");

// Files whose `/api/v1/...` strings are prefixes for request matching.
const PREFIX_FILES = new Set([
  "apps/web/src/lib/rate-limit.ts",
  "apps/web/src/lib/external-audit-access.ts",
]);

const INTERPOLATION = ":param";
const UUID_LIKE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const rel = (file) => path.relative(ROOT, file).replace(/\\/g, "/");

// ── 1. Route tree ───────────────────────────────────────────────────────────
function newNode() {
  return {
    literals: new Map(),
    param: null,
    isRoute: false,
    catchAll: false,
    optionalCatchAll: false,
  };
}

const tree = newNode();
for (const file of walk(API_DIR)) {
  if (path.basename(file) !== "route.ts") continue;
  const segs = path
    .relative(API_DIR, path.dirname(file))
    .split(path.sep)
    .filter(Boolean);
  let node = tree;
  let terminal = true;
  for (const seg of segs) {
    if (/^\[\[\.\.\..+\]\]$/.test(seg)) {
      node.optionalCatchAll = true;
      terminal = false;
      break;
    }
    if (/^\[\.\.\..+\]$/.test(seg)) {
      node.catchAll = true;
      terminal = false;
      break;
    }
    if (/^\[.+\]$/.test(seg)) {
      node.param ??= newNode();
      node.param.name ??= seg.slice(1, -1);
      node = node.param;
    } else {
      if (!node.literals.has(seg)) node.literals.set(seg, newNode());
      node = node.literals.get(seg);
    }
  }
  if (terminal) {
    node.isRoute = true;
    // [OP-469] The methods this route exports.
    node.methods = exportedMethods(fs.readFileSync(file, "utf8"));
    // A literal such as `costs` reaches `budget/[id]` and is rejected there
    // as "not a UUID" (400/500 on every call): /budget/costs, /budget/roi and
    // /budget/time did exactly that. A parameter whose own route.ts validates
    // a UUID therefore matches only interpolations, never a literal word.
    if (/^\[.+\]$/.test(segs[segs.length - 1] ?? "")) {
      const src = fs.readFileSync(file, "utf8");
      if (/requireUuidParam\(|\.uuid\(\)|isUuid\(/.test(src))
        node.uuidOnly = true;
    }
  }
}

/** [OP-469] HTTP methods a route.ts exports (`export const GET`, `export { GET }`). */
function exportedMethods(src) {
  const out = new Set();
  for (const m of src.matchAll(
    /export\s+(?:const|async\s+function|function)\s+(GET|POST|PUT|PATCH|DELETE)\b/g,
  )) {
    out.add(m[1]);
  }
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop();
      if (/^(GET|POST|PUT|PATCH|DELETE)$/.test(name)) out.add(name);
    }
  }
  return out;
}

// The marker for a match whose route is not one known node (a catch-all, or
// an interpolated action name next to several siblings): the path is fine,
// the method cannot be checked.
const SOME_ROUTE = { methods: null };

// `literalAsParam`: an earlier literal segment was matched by a parameter
// route segment, which rules out the action-name rule (see header).
function matches(node, segs, i, literalAsParam = false) {
  if (i === segs.length) {
    if (node.isRoute) return node;
    return node.optionalCatchAll ? SOME_ROUTE : null;
  }
  if (node.catchAll || node.optionalCatchAll) return SOME_ROUTE;
  const seg = segs[i];
  if (seg === INTERPOLATION) {
    const viaParam =
      node.param && matches(node.param, segs, i + 1, literalAsParam);
    if (viaParam) return viaParam;
    // An interpolated action name next to literal siblings (see header).
    if (i !== segs.length - 1 || literalAsParam) return null;
    for (const child of node.literals.values()) {
      if (child.isRoute || child.optionalCatchAll) return SOME_ROUTE;
    }
    return null;
  }
  const lit = node.literals.get(seg);
  const viaLiteral = lit && matches(lit, segs, i + 1, literalAsParam);
  if (viaLiteral) return viaLiteral;
  if (node.param === null) return null;
  // [OP-466] A literal word does not satisfy a UUID-validated parameter, nor
  // a `[year]` (`budget/[year]` answered "Invalid year" to /budget/costs).
  if (node.param.uuidOnly && i === segs.length - 1 && !UUID_LIKE.test(seg)) {
    return false;
  }
  if (node.param.name === "year" && !/^\d{4}$/.test(seg)) return false;
  return matches(node.param, segs, i + 1, true);
}

// ── 2. References in the UI ─────────────────────────────────────────────────
/**
 * [OP-469] The literal HTTP method of the fetch() call whose first argument
 * is the string literal starting at `index`, or null (no fetch call, no
 * options object, or a computed method).
 */
function fetchMethod(src, index) {
  if (!/fetch\(\s*$/.test(src.slice(Math.max(0, index - 40), index)))
    return null;
  const quote = src[index];
  let i = index + 1;
  while (i < src.length && src[i] !== quote) {
    if (src[i] === "\\") i += 2;
    else if (quote === "`" && src[i] === "$" && src[i + 1] === "{") {
      let depth = 1;
      i += 2;
      while (i < src.length && depth > 0) {
        if (src[i] === "{") depth++;
        else if (src[i] === "}") depth--;
        i++;
      }
    } else i++;
  }
  const rest = src.slice(i + 1, i + 600);
  const open = rest.match(/^\s*,\s*\{/);
  if (!open) return null;
  let depth = 1;
  let j = open[0].length;
  for (; j < rest.length && depth > 0; j++) {
    if (rest[j] === "{") depth++;
    else if (rest[j] === "}") depth--;
  }
  const opts = rest.slice(open[0].length, j);
  const mm = opts.match(/\bmethod:\s*["'`](GET|POST|PUT|PATCH|DELETE)["'`]/);
  return mm ? mm[1] : null;
}

/** True when the match at `index` sits inside a comment. */
function inComment(src, index) {
  const lineStart = src.lastIndexOf("\n", index - 1) + 1;
  const before = src.slice(lineStart, index);
  const trimmed = before.trimStart();
  if (
    trimmed.startsWith("//") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("/*")
  ) {
    return true;
  }
  // A `//` on the same line that is not part of a URL scheme (`https://`).
  if (/(^|[^:])\/\//.test(before)) return true;
  // A block comment opened earlier and closed only after the match.
  const open = src.lastIndexOf("/*", index);
  return open >= 0 && src.indexOf("*/", open) > index;
}

function toSegments(raw) {
  const p = raw.replace(/\$\{[^}]*\}/g, INTERPOLATION);
  if (p.includes("${")) return null; // template piece cut mid-expression
  if (p.endsWith("/")) return null; // prefix or concatenation head
  const segs = p
    .replace(/^\/api\/v1\/?/, "")
    .split("/")
    .filter(Boolean);
  if (segs.length === 0) return null;
  if (segs.some((s) => /^(\.\.\.|…)$/.test(s))) return null; // placeholder
  if (segs.some((s) => s.includes(INTERPOLATION) && s !== INTERPOLATION)) {
    return null; // partial segment
  }
  if (segs[0] === INTERPOLATION) return null; // module unknown
  return { display: `/api/v1/${segs.join("/")}`, segs };
}

const misses = [];
const sources = walk(SRC_DIR).filter(
  (f) =>
    /\.(tsx?|jsx?|mjs)$/.test(f) &&
    !/(__tests__|\.test\.|\.spec\.)/.test(f) &&
    !f.startsWith(API_DIR + path.sep) &&
    !PREFIX_FILES.has(rel(f)),
);
for (const file of sources) {
  const src = fs.readFileSync(file, "utf8");
  for (const m of src.matchAll(/["'`](\/api\/v1\/[^"'`\s?#]*)/g)) {
    if (inComment(src, m.index)) continue;
    const ref = toSegments(m[1]);
    if (!ref) continue;
    const node = matches(tree, ref.segs, 0);
    if (!node) {
      misses.push({
        file: rel(file),
        line: src.slice(0, m.index).split("\n").length,
        path: ref.display,
      });
      continue;
    }
    // [OP-469] A literal `method` in the options of this fetch() call must
    // be one the route exports; otherwise the call answers 405.
    const method = fetchMethod(src, m.index);
    if (method && node.methods && !node.methods.has(method)) {
      misses.push({
        file: rel(file),
        line: src.slice(0, m.index).split("\n").length,
        path: `${method} ${ref.display}`,
        kind: "method",
        routeMethods: [...node.methods].sort(),
      });
    }
  }
}

// ── 3. Report ───────────────────────────────────────────────────────────────
const count = misses.length;
const fatal = count > max;
if (asJson) {
  console.log(JSON.stringify({ count, max, misses }, null, 2));
} else {
  for (const m of misses) {
    console.log(
      `${m.file}:${m.line}  ${m.path}` +
        (m.kind === "method"
          ? `  (route exports ${m.routeMethods.join(", ")})`
          : ""),
    );
  }
  console.log(
    `[audit-ui-api-paths] ${count} UI reference(s) to /api/v1 paths without a route or with a method the route lacks` +
      (Number.isFinite(max)
        ? ` (budget ${max})`
        : " (advisory — no --max given)"),
  );
}
process.exit(fatal ? 1 : 0);
