/**
 * [OP-497] Server-generated output takes its language from the reader.
 *
 * Exports, PDFs and notifications used to be formatted with a fixed
 * `"de-DE"` tag, or with `toLocaleString()` and no tag at all — which formats
 * in the locale of the server process, i.e. of nobody. The rule now lives in
 * `lib/output-locale.ts` (who the output is for) and `lib/output-i18n.ts` /
 * `lib/format.ts` (how it is written). This gate keeps the two shapes out of
 * server code: every `.ts`/`.tsx` under `apps/web/src/lib`,
 * `apps/web/src/app/api` and `apps/worker/src`, comments excluded.
 *
 *   de-DE      a string literal `"de-DE"` / `'de-DE'` / `` `de-DE` ``
 *   toLocale   `.toLocaleString()`, `.toLocaleDateString()`,
 *              `.toLocaleTimeString()` without a locale, or with `undefined`
 *   intl       `new Intl.DateTimeFormat()` / `new Intl.NumberFormat()`
 *              without a locale
 *
 * Tags belong in `LOCALE_INTL_TAGS` (`@grc/shared/locales`); output code
 * reaches them through the formatting helpers.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const WEB_SRC = path.join(__dirname, "../..");
const REPO = path.join(WEB_SRC, "../../..");
const ROOTS = [
  path.join(WEB_SRC, "lib"),
  path.join(WEB_SRC, "app/api"),
  path.join(REPO, "apps/worker/src"),
];

/**
 * Deliberate exceptions, `relative/path:rule` → reason. Keep it near-empty:
 * a new entry needs a reason a reviewer accepts.
 */
const ALLOWLIST = new Map<string, string>([]);

const RULES: Array<{ id: string; re: RegExp }> = [
  { id: "de-DE", re: /["'`]de-DE["'`]/ },
  {
    id: "toLocale",
    re: /\.toLocale(?:Date|Time)?String\(\s*(?:undefined\s*[,)]|\))/,
  },
  { id: "intl", re: /new Intl\.(?:DateTimeFormat|NumberFormat)\(\s*\)/ },
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "node_modules" || name === "__tests__") continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

/** The source with comments blanked, line structure kept. */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

function scan(): string[] {
  const hits: string[] = [];
  for (const root of ROOTS) {
    for (const file of walk(root)) {
      const rel = path.relative(REPO, file).replace(/\\/g, "/");
      const lines = stripComments(readFileSync(file, "utf8")).split("\n");
      lines.forEach((line, i) => {
        for (const rule of RULES) {
          if (!rule.re.test(line)) continue;
          if (ALLOWLIST.has(`${rel}:${rule.id}`)) continue;
          hits.push(`${rel}:${i + 1} [${rule.id}] ${line.trim()}`);
        }
      });
    }
  }
  return hits;
}

describe("OP-497 server output locale gate", () => {
  it("finds no hard-coded de-DE tag and no locale-less toLocale*String in server code", () => {
    expect(scan()).toEqual([]);
  });

  it("detects the shapes it is meant to detect", () => {
    const sample = [
      'd.toLocaleDateString("de-DE")',
      "n.toLocaleString()",
      "d.toLocaleTimeString(undefined, { hour: '2-digit' })",
      "new Intl.NumberFormat()",
    ];
    for (const line of sample) {
      expect(RULES.some((r) => r.re.test(line))).toBe(true);
    }
    expect(RULES.some((r) => r.re.test("d.toLocaleDateString(tag, {})"))).toBe(
      false,
    );
    expect(stripComments('// d.toLocaleDateString("de-DE")').trim()).toBe("");
  });

  it("keeps its allowlist near-empty", () => {
    expect(ALLOWLIST.size).toBeLessThanOrEqual(3);
  });
});
