/**
 * [ARCTOS-FULL-2026-08-31 / Wave 8b · OP-202, OP-203]
 *
 * Wave 6b quantified two leftovers instead of fixing them, and both are
 * addressed here:
 *
 *   OP-203 — 18 files formatted money with `new Intl.NumberFormat("de-DE",
 *            { style: "currency" })`. Wave 6b provided the remedy
 *            (`formatCurrency` in `lib/format-date.ts`); it was wired up in
 *            exactly ONE place.
 *   OP-202 — 11 files bound next-intl to an identifier and never called it.
 *            The counter has recognised this form since Wave 6b
 *            (`bindsButNeverCalls`), so they are included in the 118.
 *
 * Checked are PROPERTIES, not imports — the same rule as in Wave 5a and 6b,
 * and it is the reason OP-202 was found at all: a `useTranslations` that
 * nobody calls lowers the ratchet and changes nothing on the screen.
 *
 *   §1 The 18 money sites use `formatCurrency` and no longer format with a
 *      hard-wired locale.
 *   §2 NO path in the screen area formats with `Intl.*Format("xx-XX")` any
 *      more — without an exemption list. Wave 6b had to list 18 files by
 *      name; with this wave the list goes.
 *   §3 The 11 converted surfaces bind next-intl, CALL the binding and no
 *      longer carry any sentence-shaped text.
 *   §4 NO file in the screen area binds next-intl without calling at least
 *      one binding — tree-wide, without exception.
 *   §5 Every key of the namespaces touched lies in BOTH catalogues, and DE
 *      and EN are not word-for-word identical (OP-072).
 *   §6 `risks/[id]` formatted money with `"en-US"` — the reverse case of
 *      OP-203: a GERMAN reader saw "€1,234". The function now takes the
 *      locale as a parameter.
 *   §7 The catalogue was already there here too:
 *      `dpms.tia.legalBasisValues.*`, `assets.tiers.*`,
 *      `isms.vulnerabilityStatus.*` existed in both languages and were
 *      displaced by a German second version.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";

const WEB = path.join(__dirname, "../../..");
const SRC = path.join(WEB, "src");
const MESSAGES = path.join(WEB, "messages");

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const LINE_COMMENT = /(^|[^:])\/\/[^\n]*/g;

function code(rel: string): string {
  const p = path.join(SRC, rel);
  if (!existsSync(p)) throw new Error(`file missing: ${rel}`);
  return readFileSync(p, "utf8")
    .replace(BLOCK_COMMENT, "")
    .replace(LINE_COMMENT, "$1");
}

/** The 18 files from §4.2 of `docs/UMSETZUNG-WELLE-6B.md`. */
const CURRENCY_FILES = [
  "app/(dashboard)/bcms/bia/[id]/page.tsx",
  "app/(dashboard)/bcms/strategies/page.tsx",
  "app/(dashboard)/billing/page.tsx",
  "app/(dashboard)/billing/plans/page.tsx",
  "app/(dashboard)/contracts/[id]/page.tsx",
  "app/(dashboard)/contracts/list/page.tsx",
  "app/(dashboard)/contracts/page.tsx",
  "app/(dashboard)/eam/dashboards/cost-management/page.tsx",
  "app/(dashboard)/erm/fair/compare/page.tsx",
  "app/(dashboard)/erm/fair/portfolio/page.tsx",
  "app/(dashboard)/erm/fair/top-risks/page.tsx",
  "app/(dashboard)/erm/risks/[id]/fair/page.tsx",
  "app/(dashboard)/erm/risks/[id]/fair/results/page.tsx",
  "app/(dashboard)/esg/climate-scenarios/page.tsx",
  "app/(dashboard)/esg/taxonomy/page.tsx",
  "app/(dashboard)/risks/[id]/page.tsx",
  "app/(dashboard)/tax-cms/audit-preps/page.tsx",
  "app/(dashboard)/tax-cms/page.tsx",
];

/** The 11 files with a sham binding from §4.1 of Wave 6b. */
const FAKE_BINDING_FILES = [
  "app/(dashboard)/access-reviews/page.tsx",
  "app/(dashboard)/connectors/[id]/page.tsx",
  "app/(dashboard)/dpms/tia/[id]/page.tsx",
  "app/(dashboard)/esg/climate-scenarios/page.tsx",
  "app/(dashboard)/esg/materiality/page.tsx",
  "app/(dashboard)/esg/taxonomy/page.tsx",
  "app/(dashboard)/isms/assets/[id]/page.tsx",
  "app/(dashboard)/isms/threats/[id]/page.tsx",
  "app/(dashboard)/isms/vulnerabilities/[id]/page.tsx",
  "app/(dashboard)/tprm/risks/page.tsx",
  "components/catalog/catalog-workqueue.tsx",
];

const FIXED_LOCALE = /Intl\.[A-Za-z]*Format\(\s*["'][a-z]{2}-[A-Z]{2}["']/;

/**
 * Sentence-shaped text — the same definition as in Wave 5a and 6b.
 * `CODEISH` keeps TypeScript generics (`useState<Foo>(null)`) out.
 */
const TAILWINDISH = /^[a-z0-9:/[\]\-.%()#&_,'"+*<>=@!~ ]+$/;
const CODEISH = /[=;(){}[\]]|^[,).]|\.\w+\(|=>/;

/**
 * Named exemptions, each with its reason — deliberately HERE and not in the
 * source. This wave needs exactly one.
 */
const ALLOWED: Record<string, string[]> = {
  // NOT display text: the string is the comparison value of a data field
  // (`catalogType === "risk"`), not the label. The label next to it comes
  // from `catalogs.workqueue.createRisk` / `…createControl` — deliberately
  // TWO keys instead of one composed string, because "Create risk" in other
  // languages is not a concatenation of "risk" and "create".
  "components/catalog/catalog-workqueue.tsx": [],
};

function literalText(rel: string, src: string): string[] {
  const allowed = ALLOWED[rel] ?? [];
  const found: string[] = [];
  for (const m of src.matchAll(/>\s*([^<>{}\n][^<>{}]*)</g)) {
    const t = m[1].trim();
    if (CODEISH.test(t)) continue;
    if (/\p{Lu}/u.test(t) && /\s/.test(t)) found.push(t);
  }
  for (const m of src.matchAll(
    /["'`]([^"'`\n]*\p{L}[^"'`\n]* [^"'`\n]*\p{L}[^"'`\n]*)["'`]/gu,
  )) {
    const t = m[1].trim();
    if (!TAILWINDISH.test(t) && /^\p{Lu}/u.test(t)) found.push(t);
  }
  return found.filter((t) => !allowed.includes(t));
}

/**
 * The same rule as `bindsButNeverCalls` in `scripts/audit-i18n-usage.mjs`,
 * with two tightenings and one clarification.
 *
 * Tightened: the check is per BINDING, not "all bindings of a file". A file
 * with one used and one dead `t` goes unnoticed by the counter and is still
 * the same matter — three files looked like that.
 *
 * Clarified: "used" here means that the identifier OCCURS at all outside
 * its own declaration, not that it is CALLED on the spot. `assets/page.tsx`
 * passes `tCia` as a prop to three child components, which call it there —
 * the binding is alive, just not in this file. A rule that reports that as
 * a finding gets switched off; the dead binding can be recognised anyway,
 * because it occurs exactly once: on its own line.
 */
function deadBindings(src: string): string[] {
  const names = [
    ...src.matchAll(
      /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\s*\(/g,
    ),
  ].map((m) => m[1]);
  return names.filter(
    (n) =>
      [...src.matchAll(new RegExp(`(?<![\\w$.])${escapeRegex(n)}\\b`, "g"))]
        .length <= 1,
  );
}

function walkTsx(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkTsx(p, out);
    else if (/\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p)) out.push(p);
  }
  return out;
}

const SCREEN_ROOTS = [
  path.join(SRC, "app/(dashboard)"),
  path.join(SRC, "app/(portal)"),
  path.join(SRC, "components"),
];

// ── Catalogue ──────────────────────────────────────────────────────────────

function leaves(obj: unknown, prefix: string, out: Set<string>): void {
  if (!obj || typeof obj !== "object") return;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) leaves(v, key, out);
    else out.add(key);
  }
}

function readNs(locale: string, file: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(MESSAGES, locale, `${file}.json`), "utf8"),
  ) as Record<string, unknown>;
}

function nsLeaves(locale: string, file: string): Set<string> {
  const out = new Set<string>();
  leaves(readNs(locale, file), "", out);
  return out;
}

// ───────────────────────────────────────────────────────────────────────────

/** Complete escaping for an identifier interpolated into a RegExp.
 *  Same form as `escapeRegex` in
 *  `src/components/bpmn/arctos-grc-extractor.ts`. Previously this read
 *  `name.replace(/\$/g, "\\$")` — only `$`, and therefore an assertion that
 *  holds less than it claims (OP-257, js/incomplete-sanitization). */
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("Wave 8b §1 — OP-203: the 18 money formatters", () => {
  for (const rel of CURRENCY_FILES) {
    it(`${rel} formats money through the shared helper`, () => {
      const src = code(rel);
      expect(src).toMatch(/formatCurrency|useDateFormat/);
      expect(FIXED_LOCALE.test(src)).toBe(false);
    });
  }
});

describe("Wave 8b §2 — no fixed locale, without an exemption list", () => {
  it("no path in the screen area formats with Intl.*Format('xx-XX')", () => {
    const offenders: string[] = [];
    for (const root of SCREEN_ROOTS) {
      for (const p of walkTsx(root)) {
        const src = readFileSync(p, "utf8")
          .replace(BLOCK_COMMENT, "")
          .replace(LINE_COMMENT, "$1");
        if (FIXED_LOCALE.test(src)) offenders.push(path.relative(SRC, p));
      }
    }
    // Wave 6b listed 18 files here BY NAME and checked for equality. With
    // this wave the list is empty — and that is why it is no longer here.
    // An exemption list that nobody needs any more is an invitation to
    // write the next exemption into it.
    expect(offenders.sort()).toEqual([]);
  });

  it("the helper exists and takes the currency code as a required argument", () => {
    const lib = code("lib/format-date.ts");
    expect(lib).toMatch(/export function formatCurrency\(/);
    expect(lib).toMatch(/currency: string,/);
    expect(lib).toMatch(/formatCurrency: \(/);
  });
});

describe("Wave 8b §3 — OP-202: the 11 surfaces with a sham binding", () => {
  for (const rel of FAKE_BINDING_FILES) {
    it(`${rel} binds next-intl AND calls the binding`, () => {
      const src = code(rel);
      expect(src).toMatch(/useTranslations\s*\(/);
      expect(deadBindings(src)).toEqual([]);
    });

    it(`${rel} no longer carries sentence-like text`, () => {
      expect(literalText(rel, code(rel))).toEqual([]);
    });
  }
});

describe("Wave 8b §4 — no dead next-intl binding in the screen area", () => {
  it("every bound identifier is called at least once", () => {
    const offenders: string[] = [];
    for (const root of SCREEN_ROOTS) {
      for (const p of walkTsx(root)) {
        const src = readFileSync(p, "utf8")
          .replace(BLOCK_COMMENT, "")
          .replace(LINE_COMMENT, "$1");
        const dead = deadBindings(src);
        if (dead.length)
          offenders.push(`${path.relative(SRC, p)}: ${dead.join(",")}`);
      }
    }
    // Stricter than the counter: `bindsButNeverCalls` requires ALL bindings
    // of a file to be dead. Three files carried a dead one NEXT TO a used
    // one — invisible to the counter, the ideal spot for the next sham
    // binding.
    expect(offenders.sort()).toEqual([]);
  });
});

describe("Wave 8b §5 — OP-072: both catalogues, and not identical", () => {
  for (const ns of ["common", "connectors", "esg-advanced"]) {
    it(`${ns}: DE and EN carry the same keys`, () => {
      const de = [...nsLeaves("de", ns)].sort();
      const en = [...nsLeaves("en", ns)].sort();
      expect(de.filter((k) => !en.includes(k))).toEqual([]);
      expect(en.filter((k) => !de.includes(k))).toEqual([]);
    });
  }

  it("the new nodes are translated, not copied", () => {
    const de = readNs("de", "common") as Record<string, never>;
    const en = readNs("en", "common") as Record<string, never>;
    const paths = [
      ["accessReview", "title"],
      ["tprm", "riskOverview", "title"],
      ["assets", "detail", "notClassified"],
      ["isms", "vulnDetail", "noAsset"],
      ["dpms", "tia", "detail", "riskMedium"],
      ["catalogs", "workqueue", "empty"],
    ];
    for (const p of paths) {
      const pick = (o: unknown) =>
        p.reduce<unknown>(
          (acc, k) => (acc as Record<string, unknown> | undefined)?.[k],
          o,
        );
      const d = pick(de);
      const e = pick(en);
      expect(typeof d, p.join(".")).toBe("string");
      expect(typeof e, p.join(".")).toBe("string");
      expect(d, p.join(".")).not.toBe(e);
    }
  });
});

describe("Wave 8b §6 — the reverse case of OP-203", () => {
  it("risks/[id] no longer formats money fixed to en-US", () => {
    const src = code("app/(dashboard)/risks/[id]/page.tsx");
    expect(src).not.toMatch(/["']en-US["']/);
    // The function sits outside the component; the locale comes in as a
    // parameter — not from a hook it cannot read.
    expect(src).toMatch(/function formatCurrency\(\s*locale: string,/);
  });
});

describe("Wave 8b §7 — the catalogue was already there", () => {
  // Wave 5a measured that 185 "dead" keys stood word-for-word as literals
  // in the pages that counted as "without i18n". Wave 6b measured for its
  // four areas that this does NOT repeat there. Here it repeats: three
  // finished, bilingual nodes were displaced by a German second version in
  // the source.
  const reuse: Array<[string, string]> = [
    ["app/(dashboard)/dpms/tia/[id]/page.tsx", "tia.legalBasisValues."],
    ["app/(dashboard)/isms/assets/[id]/page.tsx", "tiers."],
    [
      "app/(dashboard)/isms/vulnerabilities/[id]/page.tsx",
      "vulnerabilityStatus.",
    ],
  ];
  for (const [rel, key] of reuse) {
    it(`${rel} uses ${key}* instead of a second copy`, () => {
      expect(code(rel)).toContain(key);
    });
  }

  it("the displaced nodes exist in both languages", () => {
    for (const locale of ["de", "en"]) {
      const l = nsLeaves(locale, "common");
      expect(l.has("dpms.tia.legalBasisValues.adequacy")).toBe(true);
      expect(l.has("assets.tiers.primary_asset")).toBe(true);
      expect(l.has("isms.vulnerabilityStatus.accepted_risk")).toBe(true);
    }
  });
});
