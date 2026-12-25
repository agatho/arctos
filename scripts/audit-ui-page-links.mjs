#!/usr/bin/env node
/**
 * [OP-520]
 *
 * Pages link to other pages by string (`href`, `router.push`, nav entries).
 * Nothing checked that such a path has a `page.tsx`, so a link could lead
 * to a 404: on 2026-10-31 nineteen links did, among them "Report breach"
 * (`/dpms/breaches/new`, read by the detail page as an id), the API key
 * pages of the developer portal and four risk quantification lists.
 *
 * What the scan does:
 *   1. Builds the page tree from every `page.tsx` under `apps/web/src/app`.
 *      Route groups `(x)` and parallel slots `@x` are not part of the URL;
 *      `[x]` is a parameter segment, `[...x]` and `[[...x]]` catch-alls.
 *   2. Reads every string or template literal in `apps/web/src` (outside
 *      tests and API routes) that is the target of `href=`, `href:`,
 *      `router.push(`, `router.replace(` or `router.prefetch(` and starts
 *      with `/` (not `/api/`). The path is cut at `?` and `#`; a segment
 *      containing `${...}` is a parameter.
 *   3. Reports the link when no page matches it. A literal segment matches
 *      the same literal or a parameter segment; an interpolated segment
 *      matches a parameter segment or, as the scan cannot know its value,
 *      any literal at that position.
 *
 * Usage:
 *   node scripts/audit-ui-page-links.mjs [--json] [--root DIR] --max N
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const rootArg = args.indexOf("--root");
const maxArg = args.indexOf("--max");
const repo =
  rootArg >= 0
    ? path.resolve(args[rootArg + 1])
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const max = maxArg >= 0 ? Number(args[maxArg + 1]) : Infinity;

const appDir = path.join(repo, "apps/web/src/app");
const srcDir = path.join(repo, "apps/web/src");

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "__tests__") continue;
      walk(p, out);
    } else out.push(p);
  }
  return out;
}

// ── 1. Page tree ────────────────────────────────────────────────────────────
// Each page as a list of segments: a literal, ":" (parameter) or "*"
// (catch-all, matches the rest including nothing).
const pages = [];
for (const file of walk(appDir)) {
  if (path.basename(file) !== "page.tsx") continue;
  const segs = path
    .relative(appDir, path.dirname(file))
    .split(path.sep)
    .filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith("@"))
    .map((s) => (/^\[\[?\.\.\./.test(s) ? "*" : /^\[.*\]$/.test(s) ? ":" : s));
  if (segs[0] === "api") continue;
  pages.push(segs);
}

function pageMatches(page, link) {
  for (let i = 0; i < page.length; i++) {
    if (page[i] === "*") return true;
    if (i >= link.length) return false;
    if (page[i] === ":" || link[i] === ":" || page[i] === link[i]) continue;
    return false;
  }
  return page.length === link.length;
}

// ── 2. Links ────────────────────────────────────────────────────────────────
function inComment(src, index) {
  const lineStart = src.lastIndexOf("\n", index) + 1;
  const before = src.slice(lineStart, index);
  if (/^\s*(\/\/|\*)/.test(before)) return true;
  const open = src.lastIndexOf("/*", index);
  return open >= 0 && src.indexOf("*/", open) > index;
}

// [OP-531] A template literal may hold whitespace inside `${...}`, e.g.
// `/eam/applications/${app.element?.id ?? app.id}`. The former pattern
// stopped at any whitespace, so such a link was never read and its missing
// page went unreported. Quoted strings still end at whitespace.
const LINK =
  /(?:href=\{?|href:\s*|router\.(?:push|replace|prefetch)\(\s*)(?:`(\/(?:[^`$\s]|\$\{[^}]*\}|\$(?!\{))*)`|(["'])(\/[^"'\s]*)\2)/g;

const rel = (f) => path.relative(repo, f).split(path.sep).join("/");
const misses = [];
for (const file of walk(srcDir)) {
  if (!/\.(tsx?|jsx?)$/.test(file)) continue;
  if (rel(file).startsWith("apps/web/src/app/api/")) continue;
  const src = fs.readFileSync(file, "utf8");
  for (const m of src.matchAll(LINK)) {
    if (inComment(src, m.index)) continue;
    const raw = m[1] ?? m[3];
    if (raw.startsWith("/api/") || raw.startsWith("//")) continue;
    const link = raw
      .replace(/\$\{[^}]*\}/g, "\u0000")
      .split(/[?#]/)[0]
      .split("/")
      .filter(Boolean)
      .map((s) => (s.includes("\u0000") ? ":" : s));
    if (link.length === 0) continue;
    if (pages.some((p) => pageMatches(p, link))) continue;
    misses.push({
      file: rel(file),
      line: src.slice(0, m.index).split("\n").length,
      path: raw,
    });
  }
}

// ── 3. Report ───────────────────────────────────────────────────────────────
const count = misses.length;
if (asJson) {
  console.log(JSON.stringify({ count, max, misses }, null, 2));
} else {
  for (const m of misses) console.log(`${m.file}:${m.line}  ${m.path}`);
  console.log(
    `[audit-ui-page-links] ${count} link(s) to pages without a page.tsx` +
      (Number.isFinite(max)
        ? ` (budget ${max})`
        : " (advisory — no --max given)"),
  );
}
process.exit(count > max ? 1 : 0);
