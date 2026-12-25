/**
 * [ARCTOS-FULL-2026-08-31 · Wave 8d]
 *
 * `formatCompactEUR` existed as a BYTE-FOR-BYTE identical copy in four FAIR
 * pages and had two defects — only one of them was the locale:
 *
 *   1. `(v / 1000).toFixed(0) + "k"` rounds to whole thousands. 999,999
 *      thus became "1000k" — directly below a tick labelled "1.0M".
 *      12,500 became "13k". That is wrong in EVERY language.
 *   2. The decimal separator was hard-wired to the English point, although
 *      the surface next to it formatted in German.
 *
 * This test guards both and additionally counts the declarations — the copy
 * came about precisely because four pages each brought along the same
 * function.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { formatCompactCurrency } from "@/lib/format-date";

const SRC = path.join(__dirname, "../..");

/**
 * The same rule as in `wave5a-surfaces.test.ts`: both call forms with which a
 * locale can be hard-wired. `g` is created afresh per call, because a shared
 * `RegExp` with `g` keeps its `lastIndex`.
 */
const FIXED_LOCALE = () =>
  new RegExp(
    "(?:toLocale[A-Za-z]*|Intl\\.(?:NumberFormat|DateTimeFormat|RelativeTimeFormat|ListFormat|PluralRules|Collator))\\(\\s*[\"'][a-z]{2}-[A-Z]{2}[\"']",
    "g",
  );

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const LINE_COMMENT = /(^|[^:])\/\/.*$/gm;

/** Source without comments — otherwise the justification counts as a hit. */
function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(BLOCK_COMMENT, "")
    .replace(LINE_COMMENT, "$1");
}

/**
 * `path.relative()` returns backslash-separated paths on Windows; the
 * expected literals in this file are written with forward slashes (same
 * normalisation already applied further down, §2). Without it, every path
 * built here fails to match on Windows.
 */
function relPosix(from: string, to: string): string {
  return path.relative(from, to).split(path.sep).join("/");
}

function allSources(dir: string, acc: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) allSources(p, acc);
    else if (/\.tsx?$/.test(p)) acc.push(p);
  }
  return acc;
}

describe("Wave 8d — compact currency display", () => {
  it('no longer abbreviates in whole thousands (the defect that turned 999,999 into "1000k")', () => {
    // The old version, verbatim, as a cross-check within the test itself:
    const oldVersion = (v: number) =>
      v >= 1_000_000
        ? `${(v / 1_000_000).toFixed(1)}M`
        : v >= 1_000
          ? `${(v / 1_000).toFixed(0)}k`
          : v.toFixed(0);
    expect(oldVersion(999_999)).toBe("1000k");
    expect(oldVersion(12_500)).toBe("13k");

    // And what comes out now: no thousands tick above one million.
    expect(formatCompactCurrency("en", 999_999, "EUR")).toBe("\u20AC1M");
    expect(formatCompactCurrency("en", 12_500, "EUR")).toBe("\u20AC12.5K");
  });

  it("formats German as German and English as English", () => {
    // NBSP (U+00A0), not a space: `Intl` joins number, abbreviation and
    // currency symbol non-breakingly. Spelled out, because a test that expects
    // an ordinary space here fails with two seemingly identical
    // strings — exactly what happened while writing it.
    expect(formatCompactCurrency("de", 15_600_000, "EUR")).toBe(
      "15,6\u00A0Mio.\u00A0\u20AC",
    );
    expect(formatCompactCurrency("en", 15_600_000, "EUR")).toBe("\u20AC15.6M");
    // Below one million, German per CLDR does not abbreviate at all — that is
    // correct German, not a missing abbreviation.
    expect(formatCompactCurrency("de", 12_500, "EUR")).toBe(
      "12.500\u00A0\u20AC",
    );
  });

  it('shows "0 €" on the zero line, not "0,0 €"', () => {
    expect(formatCompactCurrency("de", 0, "EUR")).toBe("0\u00A0\u20AC");
    expect(formatCompactCurrency("en", 0, "EUR")).toBe("\u20AC0");
  });

  it('returns a dash for missing values instead of "NaN"', () => {
    expect(formatCompactCurrency("de", null, "EUR")).toBe("—");
    expect(formatCompactCurrency("de", undefined, "EUR")).toBe("—");
    expect(formatCompactCurrency("de", Number.NaN, "EUR")).toBe("—");
  });

  it("is declared exactly once, and `formatCompactEUR` not at all any more", () => {
    const sources = allSources(SRC).filter((p) => !p.includes("__tests__"));
    const declarations = sources.filter((p) =>
      /^\s*export function formatCompactCurrency\b/m.test(code(p)),
    );
    expect(declarations.map((p) => relPosix(SRC, p))).toEqual([
      "lib/format-date.ts",
    ]);

    // The old name must no longer appear in the source; it remains in the
    // COMMENT of `format-date.ts`, because that is where it is explained what
    // it got wrong. Hence `code()` and not the raw text.
    const oldCopies = sources.filter((p) => /formatCompactEUR/.test(code(p)));
    expect(oldCopies.map((p) => relPosix(SRC, p))).toEqual([]);
  });
});

/**
 * §2 — The hard-wired locale outside the screen paths.
 *
 * Waves 5a and 6b enforced the rule "no hard-wired locale" for
 * `app/(dashboard)`, `app/(portal)` and `components`. What remains lives in
 * export paths — and there the switch is NOT a formatting question: the
 * documents are written in German throughout ("Created on", "Organisation",
 * "Status as of"). An English-formatted date in a German report does not make
 * it more correct, only inconsistent — the same argument with which Wave 5a
 * withdrew its partial change to `admin/rls-audit`: all or nothing.
 *
 * This test is therefore not a ban but a QUANTIFICATION. It pins the list so
 * that it does not grow and so that the exception is counted rather than
 * asserted. Whoever translates a file removes it here — whoever adds a new
 * one is caught.
 */
describe("Wave 8d — fixed locale outside the screen paths", () => {
  // [OP-497] The export documents take the reader's language now (see
  // lib/output-locale.ts); the PDF routes, lib/pdf.ts, the certificate and
  // lib/ropa-export.ts left this list; it is empty now. `src/__tests__/i18n/server-output-locale.test.ts` keeps
  // fixed locale tags out of server code altogether.
  const QUANTIFIED: Record<string, number> = {};

  it("the list of export paths with a fixed locale is unchanged", () => {
    const measured: Record<string, number> = {};
    for (const p of allSources(SRC)) {
      if (p.includes("__tests__")) continue;
      const rel = path.relative(SRC, p).split(path.sep).join("/");
      // Screen paths are already covered by wave5a-surfaces.test.ts.
      if (
        rel.startsWith("app/(dashboard)") ||
        rel.startsWith("app/(portal)") ||
        rel.startsWith("components/")
      )
        continue;
      const n = [...code(p).matchAll(FIXED_LOCALE())].length;
      if (n > 0) measured[rel] = n;
    }
    expect(measured).toEqual(QUANTIFIED);
  });

  it("the deadline notice no longer states the date ambiguously", () => {
    // An English sentence with a German date: `acknowledge by 01.12.2026`
    // reads to the English recipient as 12 January. Now ISO 8601.
    const src = code(
      path.join(
        SRC,
        "app/api/v1/policies/distributions/[id]/activate/route.ts",
      ),
    );
    expect(src).toContain("Please read and acknowledge by");
    expect(src).not.toMatch(/acknowledge by \$\{[^}]*toLocale/);
    expect(src).toMatch(/toISOString\(\)\.slice\(0, 10\)/);
  });
});
