// [ARCTOS-FULL-2026-08-31 · OP-049] Contrast of foreground AND background
// when both are in the same class string.
//
// ── What OP-049 really is ────────────────────────────────────────────
//
// Reported as "`bg-red-500` + small white text was never searched for
// systematically; only `notification-bell.tsx` is fixed" (`E2E-TRIAGE-4.md`
// §9). The item is in the register as a TEST GAP, and that is exactly right:
// the individual case was fixed, the question was never asked.
//
// Nor could it be asked. The existing contrast guard
// (`theme-contrast.test.ts`, S14-11) measures text colours against the PAGE
// SURFACE and skips every class string that brings its own `bg-*` — with an
// explicit and correct justification: measured against white,
// `text-blue-100` would be a false alarm, even though it only ever appears
// next to `bg-blue-600`. But the skipped bucket is exactly the one that
// holds `bg-red-500 text-white`. This file empties it: it takes the pairs
// the other guard deliberately leaves alone and measures them against each
// other instead of against the surface.
//
// ── Where the colour values come from ────────────────────────────────
//
// From the same source the browser takes them from, and in the same order of
// precedence: first `@theme` from `styles/globals.css` (the design system's
// overrides for gray/slate/blue), then `@theme default` from
// `node_modules/tailwindcss/theme.css` for everything else (red, green,
// yellow, orange …). No copied colour table — a copied table measures
// something other than what the product shows from the next `npm update`
// onwards.
//
// ── Why only the light default theme ─────────────────────────────────
//
// Because EN 301 549 assesses the SHIPPED default setting; that is how
// `theme-contrast.test.ts` justifies it for the `.high-contrast` variant, and
// the same justification applies here. The run over `.dark` has been done
// and yields 189 further pairs — but almost all from ONE cause: the pages
// write `bg-white` as a literal instead of `bg-surface`, and `white` does not
// flip on a theme change, while `--color-gray-*` inverts. That is a separate,
// larger finding about the Obsidian theme and not a collection of 189
// individual defects; it is recorded in the Wave 1c log and passed on,
// instead of being written here into a baseline that nobody can work
// through.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const WEB = process.cwd(); // vitest root = apps/web
const SRC = path.join(WEB, "src");
const UI = path.join(WEB, "..", "..", "packages", "ui", "src");
const BASELINE = path.join(
  SRC,
  "__tests__",
  "a11y",
  "contrast-pairs.baseline.json",
);

const GLOBALS = readFileSync(path.join(SRC, "styles", "globals.css"), "utf8");
const TAILWIND = readFileSync(
  path.join(WEB, "..", "..", "node_modules", "tailwindcss", "theme.css"),
  "utf8",
);

// ── Colour arithmetic (identical to theme-contrast.test.ts) ─────────────────

type Rgb = [number, number, number];

function oklchToSrgb(L: number, C: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  const enc = (x: number) => {
    const v =
      x <= 0.0031308
        ? 12.92 * x
        : 1.055 * Math.pow(Math.max(x, 0), 1 / 2.4) - 0.055;
    return Math.min(1, Math.max(0, v));
  };
  return [
    enc(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    enc(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    enc(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

function relativeLuminance([r, g, b]: Rgb): number {
  const f = (c: number) =>
    c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(fg: Rgb, bg: Rgb): number {
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Reads `--color-<name>: oklch(…)` from a block. Tailwind writes the
 * lightness as a percentage (`oklch(63.7% …)`), `globals.css` as a fraction
 * (`oklch(0.548 …)`) — both notations are valid CSS and both occur here.
 */
function tokensIn(css: string, blockStart: string): Map<string, Rgb> {
  const start = css.indexOf(blockStart);
  if (start < 0) throw new Error(`Block not found: ${blockStart}`);
  const open = css.indexOf("{", start);
  let depth = 0;
  let end = open;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  const body = css.slice(open, end);
  const out = new Map<string, Rgb>();
  const rx =
    /--color-([a-z0-9-]+):\s*oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(body))) {
    const L = m[3] === "%" ? Number(m[2]) / 100 : Number(m[2]);
    out.set(m[1]!, oklchToSrgb(L, Number(m[4]), Number(m[5])));
  }
  return out;
}

const TAILWIND_PALETTE = tokensIn(TAILWIND, "@theme default");
const DESIGN_SYSTEM = tokensIn(GLOBALS, "@theme");

/** Resolution in the browser's order of precedence: design system beats Tailwind. */
function resolve(name: string): Rgb | null {
  if (name === "white") return [1, 1, 1];
  if (name === "black") return [0, 0, 0];
  // `--color-slate-*: var(--color-gray-*)` in the @theme block.
  const key = name.replace(/^slate-/, "gray-");
  return DESIGN_SYSTEM.get(key) ?? TAILWIND_PALETTE.get(key) ?? null;
}

// ── Threshold per occurrence ───────────────────────────────────────────────

const SIZE_PX: Record<string, number> = {
  "text-xs": 12,
  "text-sm": 14,
  "text-base": 16,
  "text-lg": 18,
  "text-xl": 20,
  "text-2xl": 24,
  "text-3xl": 30,
  "text-4xl": 36,
  "text-5xl": 48,
  "text-6xl": 60,
  "text-7xl": 72,
  "text-8xl": 96,
  "text-9xl": 128,
};

/**
 * WCAG 1.4.3: 4,5:1, except for "large text" — from 18 pt (24 px) regular or
 * 14 pt (18,66 px) bold; then 3:1 is enough. Without a size class the base
 * font applies, 16 px.
 *
 * The exception is deliberately drawn narrowly here: `text-lg` is 18 px, and
 * 18 px bold is 13,5 pt — just BELOW the limit. A guard that rounds
 * generously acquits occurrences that axe reports in the browser.
 */
function threshold(classes: string): {
  px: number;
  bold: boolean;
  min: number;
} {
  let px = 16;
  const arb = classes.match(
    /(?:^|\s)(?:[a-z0-9-]+:)*text-\[(\d+(?:\.\d+)?)px\]/,
  );
  if (arb) px = Number(arb[1]);
  else {
    for (const [cls, size] of Object.entries(SIZE_PX)) {
      if (new RegExp(`(?:^|\\s)(?:[a-z0-9-]+:)*${cls}\\b`).test(classes)) {
        px = size;
        break;
      }
    }
  }
  const bold =
    /(?:^|\s)(?:[a-z0-9-]+:)*font-(semibold|bold|extrabold|black)\b/.test(
      classes,
    );
  const large = px >= 24 || (bold && px >= 18.66);
  return { px, bold, min: large ? 3.0 : 4.5 };
}

// ── Occurrence search ──────────────────────────────────────────────────────

const PALETTES =
  "gray|slate|blue|red|green|yellow|amber|orange|emerald|teal|cyan|sky|indigo|violet|purple|fuchsia|pink|rose|lime|stone|neutral|zinc";
const COLOR = `(?:white|black|(?:${PALETTES})-\\d{2,3})`;

interface Pair {
  file: string;
  line: number;
  fg: string;
  bg: string;
  ratio: number;
  min: number;
  px: number;
  bold: boolean;
}

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "__tests__") continue;
    const p = path.join(dir, entry);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (p.endsWith(".tsx") || p.endsWith(".ts")) out.push(p);
  }
  return out;
}

/**
 * The last mention wins — that is also how CSS behaves at equal
 * specificity, and that is how the files write it:
 * `cn("bg-gray-100", aktiv && "bg-blue-600")`. Explicitly NOT considered are
 * variants with a prefix (`hover:`, `dark:`, `group-hover:`): they describe a
 * different state or a different theme and cannot be mixed with the base
 * state without inventing pairs that never exist at the same time.
 */
function lastUnprefixed(classes: string, util: string): string | null {
  const rx = new RegExp(
    `(?:^|\\s)${util}-(${COLOR})(?:\\/\\d+)?(?=\\s|$)`,
    "g",
  );
  let m: RegExpExecArray | null;
  let last: string | null = null;
  while ((m = rx.exec(classes))) last = m[1]!;
  return last;
}

function scan(): Pair[] {
  const found: Pair[] = [];
  const classRx =
    /(?:className\s*=\s*|["'`])([^"'`]*\b(?:text|bg|from|to)-[a-z]+(?:-\d{2,3})?\b[^"'`]*)["'`]/g;

  const roots: Array<[string, string]> = [
    [SRC, ""],
    [UI, "packages/ui/src/"],
  ];
  for (const [root, prefix] of roots) {
    for (const file of sources(root)) {
      const text = readFileSync(file, "utf8");
      const lineStarts = [0];
      for (let i = 0; i < text.length; i++)
        if (text[i] === "\n") lineStarts.push(i + 1);
      const lineOf = (idx: number) => {
        let lo = 0;
        let hi = lineStarts.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (lineStarts[mid]! <= idx) lo = mid;
          else hi = mid - 1;
        }
        return lo + 1;
      };

      classRx.lastIndex = 0;
      let cm: RegExpExecArray | null;
      while ((cm = classRx.exec(text))) {
        const classes = cm[1]!;
        const fgName = lastUnprefixed(classes, "text");
        if (!fgName) continue;
        // A gradient has no single background — both ends count, because
        // the text sits over both (`from-red-500 to-red-600`).
        const bgNames = ["bg", "from", "to"]
          .map((u) => lastUnprefixed(classes, u))
          .filter((n): n is string => n !== null);
        if (bgNames.length === 0) continue;
        const fg = resolve(fgName);
        if (!fg) continue;
        const th = threshold(classes);
        for (const bgName of new Set(bgNames)) {
          const bg = resolve(bgName);
          if (!bg) continue;
          const ratio = contrast(fg, bg);
          if (ratio < th.min) {
            found.push({
              file:
                prefix + path.relative(root, file).split(path.sep).join("/"),
              line: lineOf(cm.index),
              fg: fgName,
              bg: bgName,
              ratio: Math.round(ratio * 100) / 100,
              min: th.min,
              px: th.px,
              bold: th.bold,
            });
          }
        }
      }
    }
  }
  return found;
}

// ── The guard ──────────────────────────────────────────────────────────────

describe("OP-049 · foreground/background pairs in the light default theme", () => {
  const pairs = scan();
  const counts: Record<string, number> = {};
  for (const p of pairs) counts[p.file] = (counts[p.file] ?? 0) + 1;

  if (process.env.CONTRAST_PAIRS_UPDATE === "1") {
    const sorted: Record<string, number> = {};
    for (const f of Object.keys(counts).sort()) sorted[f] = counts[f]!;
    writeFileSync(BASELINE, JSON.stringify({ files: sorted }, null, 2) + "\n");
  }
  const baseline: Record<string, number> = JSON.parse(
    readFileSync(BASELINE, "utf8"),
  ).files;

  it("the colour tables are present (otherwise everything else checks nothing)", () => {
    // Without this assertion an empty `@theme default` block would be a
    // green run instead of a failure — exactly the trap Wave 0 fell into
    // with two other gates.
    expect(TAILWIND_PALETTE.size).toBeGreaterThan(200);
    expect(DESIGN_SYSTEM.get("gray-400")).toBeDefined();
    // The measurement itself, against the value axe reported on the running
    // instance: white on `bg-red-500` (#fb2c36) = 3,8:1
    // (E2E-TRIAGE-4 §6.2.2).
    const whiteOnRed500 = contrast([1, 1, 1], resolve("red-500")!);
    expect(whiteOnRed500).toBeGreaterThan(3.75);
    expect(whiteOnRed500).toBeLessThan(3.9);
    // and the remedy chosen there, likewise recalculated: 6,5:1.
    expect(contrast([1, 1, 1], resolve("red-700")!)).toBeGreaterThan(6.3);
  });

  it("the search finds any pairs at all (a guard over the guard)", () => {
    // `scan()` returns only VIOLATIONS. If the stock ever stays at zero,
    // this assertion must be replaced by one about the number of CHECKED
    // pairs — until then an empty result is a sign that the class search no
    // longer works, not that everything has been fixed.
    expect(Object.keys(baseline).length).toBeGreaterThan(0);
  });

  it("the design-system building blocks are clean — no tolerance there", () => {
    // `components/**` and `packages/ui/**` are the places where a single
    // class pair ends up in hundreds of pages. The destructive button and
    // the destructive badge were both on `red-500`; that was the same
    // combination as on the notification counter, only with a far greater
    // reach.
    const rest = Object.keys(counts).filter(
      (f) => f.startsWith("components/") || f.startsWith("packages/ui/"),
    );
    expect(rest).toEqual([]);
  });

  it("no NEW file with pairs below the threshold", () => {
    const added = Object.keys(counts)
      .filter((f) => baseline[f] === undefined)
      .sort();
    expect(
      added,
      `New occurrences:\n${pairs
        .filter((p) => baseline[p.file] === undefined)
        .map(
          (p) =>
            `  ${p.file}:${p.line}  text-${p.fg} on bg-${p.bg} = ${p.ratio}:1 ` +
            `(required ${p.min}:1 at ${p.px}px${p.bold ? " bold" : ""})`,
        )
        .join("\n")}`,
    ).toEqual([]);
  });

  it("no file with MORE pairs below the threshold than in the baseline", () => {
    const increased = Object.entries(counts)
      .filter(([f, n]) => baseline[f] !== undefined && n > baseline[f]!)
      .map(([f, n]) => `${f}: ${baseline[f]} → ${n}`);
    expect(increased).toEqual([]);
  });

  it("the baseline names no file that is clean", () => {
    const resolved = Object.entries(baseline)
      .filter(([f, n]) => (counts[f] ?? 0) < n)
      .map(([f, n]) => `${f}: ${n} → ${counts[f] ?? 0}`);
    expect(
      resolved,
      "Fixed — please update contrast-pairs.baseline.json " +
        "(CONTRAST_PAIRS_UPDATE=1 npx vitest run src/__tests__/a11y/contrast-pairs.test.ts).",
    ).toEqual([]);
  });
});
