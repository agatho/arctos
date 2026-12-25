/**
 * [ARCTOS-FULL-2026-08-31 / Wave 5a · OP-070]
 *
 * OP-070 counts files "without i18n wiring". That number is a proxy, and a
 * proxy can be satisfied without the matter getting better: a
 * `useTranslations` import that nobody uses lowers the ratchet and changes
 * nothing on screen. This file therefore does not check the import but three
 * verifiable properties of the surfaces converted in this wave:
 *
 *   1. They wire up next-intl AND no longer contain any sentence-like text in
 *      the source (§1).
 *   2. They do not format numbers and dates with a hard-wired locale (§2).
 *   3. Every key they address lives in BOTH catalogues (§3) — that is the
 *      defect from OP-072: if the key is missing in one language, the user
 *      sees the raw key.
 *
 * And §4 records the finding that made the conversion possible in the first
 * place: the translations of the portal pages were already complete in the
 * catalogue and were reached by no call site.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";

// [ARCTOS-FULL-2026-08-31 · Wave 8d] Up to this point the rule knew only half
// the form. `toLocaleString("de-DE")` was caught, `new Intl.NumberFormat(
// "de-DE")` was not — the same effect, a different call. Exactly that way 20
// monetary amounts slipped through in Wave 6b. The rule now covers both
// forms; `g` is deliberately NOT set, because a `RegExp` with `g` keeps its
// `lastIndex` between calls and then swallows every second match — the copy
// for `matchAll` is created at the call site.
const FIXED_LOCALE_SOURCE =
  "(?:toLocale[A-Za-z]*|Intl\\.(?:NumberFormat|DateTimeFormat|RelativeTimeFormat|ListFormat|PluralRules|Collator))\\(\\s*[\"'][a-z]{2}-[A-Z]{2}[\"']";
const FIXED_LOCALE = () => new RegExp(FIXED_LOCALE_SOURCE, "g");

const WEB = path.join(__dirname, "../../..");
const SRC = path.join(WEB, "src");
const MESSAGES = path.join(WEB, "messages");

/** The surfaces that Wave 5a converted. */
const CONVERTED = [
  // Frame that runs along on EVERY page
  "components/layout/legal-footer.tsx",
  "components/layout/header.tsx",
  "components/ui/data-table.tsx",
  "components/ui/dialog.tsx",
  "components/ui/empty-cell.tsx",
  "components/ui/tag-input.tsx",
  // External, not signed-in visitors
  "app/(portal)/layout.tsx",
  "app/(portal)/dd/expired/page.tsx",
  "app/(portal)/dd/[token]/complete/page.tsx",
  "app/(portal)/report/[orgCode]/page.tsx",
  "app/(portal)/report/mailbox/[token]/page.tsx",
  "app/(portal)/trust/[orgCode]/page.tsx",
  // Home screen
  "components/dashboard/dashboard-widget-frame.tsx",
  "components/dashboard/widgets/countdown-widget.tsx",
  "components/dashboard/widgets/data-table-widget.tsx",
];

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const LINE_COMMENT = /(^|[^:])\/\/[^\n]*/g;

function code(rel: string): string {
  const p = path.join(SRC, rel);
  if (!existsSync(p)) throw new Error(`file missing: ${rel}`);
  return readFileSync(p, "utf8")
    .replace(BLOCK_COMMENT, "")
    .replace(LINE_COMMENT, "$1");
}

/**
 * Sentence-like text: a JSX text node or a string literal with at least two
 * words that starts with a capital letter and is not a Tailwind class chain.
 * Deliberately narrower than the proxy in `scripts/audit-i18n-usage.mjs` —
 * here it is meant to point at REAL text.
 *
 * `CODEISH` is the reason this test is more than a `grep`: a TypeScript
 * generic such as `useState<Foo>(null)` looks like a JSX text node to a naive
 * "between `>` and `<`" rule. Without this filter the test reports a hit in
 * EVERY file with generic state, and a test that always reports gets
 * switched off.
 */
const TAILWINDISH = /^[a-z0-9:/[\]\-.%()#&_,'"+*<>=@!~ ]+$/;
const CODEISH = /[=;(){}[\]]|^[,).]|\.\w+\(|=>/;

/**
 * Named exceptions, each with its reason. The list is deliberately short and
 * deliberately HERE and not in the components' source: an exception that
 * lives in the test has to be justified when the test is read.
 */
const ALLOWED: Record<string, string[]> = {
  // NOT display text: the string is COMPARED with the route's error key
  // (`error === "Module not activated"`) to choose between two catalogue
  // messages. What belongs translated is the result of the comparison, not
  // its operand.
  "components/dashboard/dashboard-widget-frame.tsx": ["Module not activated"],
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

describe("[OP-070] Wave 5a — the converted surfaces", () => {
  // ── §1 ───────────────────────────────────────────────────────────────────
  it.each(CONVERTED)("%s wires up next-intl", (rel) => {
    expect(code(rel)).toMatch(/\b(useTranslations|getTranslations)\s*\(/);
  });

  it.each(CONVERTED)("%s no longer carries sentence-like text", (rel) => {
    expect(literalText(rel, code(rel))).toEqual([]);
  });

  // ── §2 ───────────────────────────────────────────────────────────────────
  //
  // The second, less visible half of OP-070. A file can take every sentence
  // from the catalogue and still show the English reader "1.234,5" and
  // "31.12.2026" if it writes `toLocaleString("de-DE")`. The i18n ratchet
  // does not see that: it checks the import, not the locale.
  const LOCALE_SENSITIVE = [
    ...CONVERTED,
    "components/dashboard/widgets/bar-chart-widget.tsx",
    "components/dashboard/widgets/line-chart-widget.tsx",
    "components/dashboard/widgets/donut-chart-widget.tsx",
    "components/dashboard/widgets/radar-chart-widget.tsx",
    "components/dashboard/widgets/gauge-widget.tsx",
    "components/dashboard/widgets/kpi-card-widget.tsx",
  ];

  it.each(LOCALE_SENSITIVE)(
    "%s does not format with a hard-wired locale",
    (rel) => {
      const hits = [...code(rel).matchAll(FIXED_LOCALE())].map((m) => m[0]);
      expect(hits).toEqual([]);
    },
  );

  /**
   * And the same sentinel for the whole tree this wave reached. `app/api/**`
   * and `src/lib/**` lie outside Wave 5a's file ownership and are therefore
   * excluded — with their count, so that the exception is quantified on the
   * next reading and not merely asserted.
   */
  it("no screen path under app/(dashboard) and components formats with a fixed locale", () => {
    const roots = [
      path.join(SRC, "app/(dashboard)"),
      path.join(SRC, "app/(portal)"),
      path.join(SRC, "components"),
    ];
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(p) && !p.endsWith(".test.tsx")) {
          const src = readFileSync(p, "utf8")
            .replace(BLOCK_COMMENT, "")
            .replace(LINE_COMMENT, "$1");
          for (const m of src.matchAll(FIXED_LOCALE())) {
            offenders.push(`${path.relative(SRC, p)}: ${m[0]}`);
          }
        }
      }
    };
    roots.forEach(walk);
    // [Wave 6b] A named exception used to stand here: `admin/rls-audit` ran
    // its own bilingualism (`const t = (de, en) => …`) and chose the matching
    // tag in EACH of the two branches — `de-DE` in the German one, `en-US` in
    // the English one. A `numberLocale` at this point did not make the file
    // more correct but inconsistent, and Wave 5a therefore reverted its
    // partial change there: all or nothing.
    //
    // Wave 6b converted it fully. The exception is thus moot and DELETED —
    // not commented out, not set to `[]`. An exception list that nobody needs
    // any more is an invitation to write the next exception into it.
    expect(offenders).toEqual([]);
  });

  // ── §3 ───────────────────────────────────────────────────────────────────
  //
  // OP-072: a key that exists in only one language renders its own path as
  // visible text in the other. The check runs against the namespace FILES,
  // not against the built bundle — a stale bundle must not turn this test
  // green.
  function leaves(obj: unknown, prefix: string, out: Set<string>): void {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === "object" && !Array.isArray(v)) leaves(v, key, out);
      else out.add(key);
    }
  }

  function catalogue(locale: string): Set<string> {
    const out = new Set<string>();
    for (const file of ["common", "dashboard"]) {
      const p = path.join(MESSAGES, locale, `${file}.json`);
      const json = JSON.parse(readFileSync(p, "utf8"));
      // `common.json` is spread into the ROOT in `src/i18n/request.ts` and
      // additionally kept as `common`; `dashboard.json` only under its own
      // name.
      leaves(json, file === "common" ? "" : file, out);
      if (file === "common") leaves(json, "common", out);
    }
    return out;
  }

  /** The namespaces this wave populates, new or extended. */
  const TOUCHED_NAMESPACES = [
    "table",
    "footer",
    "a11y",
    "tags",
    "localeSwitch",
    "portal",
    "wbPortal",
    "trust",
    "dashboard.widget",
  ];

  it("every key of the touched namespaces exists in DE and EN", () => {
    const de = catalogue("de");
    const en = catalogue("en");
    const inScope = (k: string) =>
      TOUCHED_NAMESPACES.some((ns) => k === ns || k.startsWith(`${ns}.`));

    const onlyDe = [...de].filter((k) => inScope(k) && !en.has(k));
    const onlyEn = [...en].filter((k) => inScope(k) && !de.has(k));

    expect({ onlyDe, onlyEn }).toEqual({ onlyDe: [], onlyEn: [] });
  });

  it("no touched namespace is missing or empty in either language", () => {
    for (const locale of ["de", "en"]) {
      const p = path.join(MESSAGES, locale, "common.json");
      const json = JSON.parse(readFileSync(p, "utf8")) as Record<
        string,
        unknown
      >;
      for (const ns of ["portal", "wbPortal", "trust", "localeSwitch"]) {
        const node = json[ns];
        expect(node, `${locale}: ${ns} missing`).toBeTruthy();
        const out = new Set<string>();
        leaves(node, "", out);
        expect(out.size, `${locale}: ${ns} is empty`).toBeGreaterThan(0);
      }
    }
  });

  // ── §4 ───────────────────────────────────────────────────────────────────
  //
  // The finding that carries this wave: the portal texts did NOT have to be
  // translated. They lay ready in the catalogue, in both languages, and the
  // pages carried their own hard-wired second version alongside. This test
  // records that the pages now use the catalogue — specifically for the
  // messages whose English version used to stand WORD FOR WORD in the source
  // of `dd/expired`.
  it("dd/expired uses the catalogue messages instead of a second copy", () => {
    const src = code("app/(portal)/dd/expired/page.tsx");
    const de = JSON.parse(
      readFileSync(path.join(MESSAGES, "de", "common.json"), "utf8"),
    );
    const en = JSON.parse(
      readFileSync(path.join(MESSAGES, "en", "common.json"), "utf8"),
    );

    for (const key of ["expired", "expiredMessage", "expiredNoContact"]) {
      expect(src).toContain(`t("${key}")`);
      expect(de.portal[key]).toBeTruthy();
      expect(en.portal[key]).toBeTruthy();
      // And the two versions really differ — a catalogue in which EN repeats
      // the German string would be OP-070 with extra steps.
      expect(en.portal[key]).not.toBe(de.portal[key]);
    }
  });
});
