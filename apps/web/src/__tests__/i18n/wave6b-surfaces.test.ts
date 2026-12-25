/**
 * [ARCTOS-FULL-2026-08-31 / Wave 6b · OP-070]
 *
 * Wave 5a fixed the order for the rest of OP-070:
 * `ai-act` → `settings` → `admin` → `admin/rls-audit`. This file checks the
 * four areas by the same standards as `wave5a-surfaces.test.ts` — that is,
 * PROPERTIES and not imports, because a `useTranslations` that nobody uses
 * lowers the ratchet and changes nothing on the screen:
 *
 *   §1 The 36 converted pages bind next-intl AND no longer carry any
 *      sentence-shaped text.
 *   §2 NO path in the screen area formats with a hard-wired locale any
 *      more — without exception. Wave 5a had to exempt `admin/rls-audit` by
 *      name; this wave converted the file, and with it the exemption goes.
 *   §3 Every key of the namespaces touched lies in BOTH catalogues
 *      (OP-072), and the new namespace `admin` is registered.
 *   §4 The finding from Wave 5a repeats itself: `admin/connectors` rebuilt
 *      "3 hrs ago" by hand, although `common.dashboard.timeAgo.*` has always
 *      been in the catalogue in both languages. The page now uses the
 *      catalogue.
 *   §5 No page of the four areas carries its OWN second mechanism any more
 *      (`titleDe`/`titleEn`, `const t = (de, en) => …`). For the user that
 *      was bilingual, for every tool invisible.
 *   §6 The year of the annual report goes into ICU as a STRING — passed as a
 *      number, the German locale would show "2.026" there.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";

// [ARCTOS-FULL-2026-08-31 · Wave 8d] Up to this point the rule knew only
// half the form. `toLocaleString("de-DE")` was caught, `new Intl.NumberFormat(
// "de-DE")` was not — the same effect, a different call. Exactly that is how
// 20 money amounts slipped through in Wave 6b. The rule now covers both
// forms; `g` is deliberately NOT set, because a `RegExp` with `g` keeps its
// `lastIndex` between calls and then swallows every second match — the copy
// for `matchAll` is created at the point of use.
const FIXED_LOCALE_SOURCE =
  "(?:toLocale[A-Za-z]*|Intl\\.(?:NumberFormat|DateTimeFormat|RelativeTimeFormat|ListFormat|PluralRules|Collator))\\(\\s*[\"'][a-z]{2}-[A-Z]{2}[\"']";
const FIXED_LOCALE = () => new RegExp(FIXED_LOCALE_SOURCE, "g");

const WEB = path.join(__dirname, "../../..");
const SRC = path.join(WEB, "src");
const MESSAGES = path.join(WEB, "messages");

/** The surfaces that Wave 6b converted. */
const CONVERTED = [
  // 1. `ai-act` — largest single block, regulatorily exposed.
  //
  // The first nine were on the ratchet list. The seven after them were NOT:
  // they bound `useTranslations("aiAct")` to `_t` and never used the
  // binding — for the counter they counted as translated, on the screen
  // there was hard-wired German. The last four use `t`, but also carried
  // leftover English labels.
  "app/(dashboard)/ai-act/annual-report/[year]/page.tsx",
  "app/(dashboard)/ai-act/corrective-actions/[id]/page.tsx",
  "app/(dashboard)/ai-act/frias/[id]/page.tsx",
  "app/(dashboard)/ai-act/gpai/[id]/page.tsx",
  "app/(dashboard)/ai-act/gpai/[id]/compliance-wizard/page.tsx",
  "app/(dashboard)/ai-act/incidents/[id]/page.tsx",
  "app/(dashboard)/ai-act/incidents/monitor/page.tsx",
  "app/(dashboard)/ai-act/systems/[id]/page.tsx",
  "app/(dashboard)/ai-act/systems/[id]/compliance-wizard/page.tsx",
  "app/(dashboard)/ai-act/authority/page.tsx",
  "app/(dashboard)/ai-act/corrective-actions/page.tsx",
  "app/(dashboard)/ai-act/gpai/page.tsx",
  "app/(dashboard)/ai-act/incidents/page.tsx",
  "app/(dashboard)/ai-act/penalties/page.tsx",
  "app/(dashboard)/ai-act/prohibited/page.tsx",
  "app/(dashboard)/ai-act/qms/page.tsx",
  "app/(dashboard)/ai-act/conformity-assessments/page.tsx",
  "app/(dashboard)/ai-act/framework-mappings/page.tsx",
  "app/(dashboard)/ai-act/frias/page.tsx",
  "app/(dashboard)/ai-act/oversight-logs/page.tsx",
  // 2. `settings` — was already bilingual via `titleDe`/`titleEn`
  "app/(dashboard)/settings/page.tsx",
  "app/(dashboard)/settings/modules/[moduleKey]/page.tsx",
  "app/(dashboard)/settings/ai-providers/page.tsx",
  // 3. `admin`
  "app/(dashboard)/admin/approvals/page.tsx",
  "app/(dashboard)/admin/approvals/requests/page.tsx",
  "app/(dashboard)/admin/connectors/page.tsx",
  "app/(dashboard)/admin/connectors/sync-log/page.tsx",
  "app/(dashboard)/admin/content-requests/page.tsx",
  "app/(dashboard)/admin/data-links/page.tsx",
  "app/(dashboard)/admin/data-quality/page.tsx",
  "app/(dashboard)/admin/messaging/page.tsx",
  "app/(dashboard)/admin/reminders/page.tsx",
  "app/(dashboard)/admin/review-cycles/page.tsx",
  "app/(dashboard)/admin/roles/page.tsx",
  // 4. the last case with a fixed locale
  "app/(dashboard)/admin/rls-audit/page.tsx",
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
 * Sentence-shaped text — the same definition as in Wave 5a: a JSX text node
 * or a literal with at least two words that starts with a capital letter and
 * is not a Tailwind class chain. `CODEISH` keeps TypeScript generics
 * (`useState<Foo>(null)`) out; without this filter the test reported a
 * finding in every file with generic state.
 */
const TAILWINDISH = /^[a-z0-9:/[\]\-.%()#&_,'"+*<>=@!~ ]+$/;
const CODEISH = /[=;(){}[\]]|^[,).]|\.\w+\(|=>/;

/**
 * Named exemptions, each with its reason — deliberately HERE and not in the
 * source: an exemption that lives in the test has to be justified when the
 * test is read.
 */
const ALLOWED: Record<string, string[]> = {
  // NOT display text: `throw new Error("Failed to load")` marks the non-200
  // case inside the `try`; the `catch` next to it discards the message and
  // sets a catalogue text (`…loadError`) or an empty list respectively. What
  // needs translating is what the user sees — and that is the catalogue text.
  //
  // The cross-check: in the SIX files whose `catch` really puts `e.message`
  // on the screen (`annual-report`, `frias`, `incidents/monitor`,
  // `settings/modules`, `settings/ai-providers`, `admin/rls-audit`), this
  // string is NOT in this list — there it was switched to
  // `common.httpError`.
  "app/(dashboard)/admin/approvals/page.tsx": ["Failed to load"],
  "app/(dashboard)/admin/approvals/requests/page.tsx": ["Failed to load"],
  "app/(dashboard)/admin/messaging/page.tsx": ["Failed to load"],
  "app/(dashboard)/admin/reminders/page.tsx": ["Failed to load"],
  "app/(dashboard)/admin/review-cycles/page.tsx": ["Failed to load"],
  "app/(dashboard)/admin/content-requests/page.tsx": [
    "Failed to load requests",
  ],
  // NOT display text: "Cloud Security" is the identifier under which the
  // API delivers the category (`ct.category`), and at the same time the key
  // of three tables in the source. It is no longer displayed —
  // `CATEGORY_SLUG` maps it to `connectors.category.cloud_security`.
  "app/(dashboard)/admin/connectors/page.tsx": ["Cloud Security"],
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

/**
 * The message tree as `src/i18n/request.ts` builds it: `common.json` spread
 * once into the ROOT and carried once as `common`. Exactly this duplication
 * is the matter from the OP-073 addendum; whoever takes a shortcut here
 * checks a tree the application never sees.
 */
function catalogue(locale: string): Set<string> {
  const out = new Set<string>();
  const common = readNs(locale, "common");
  leaves(common, "", out);
  leaves(common, "common", out);
  leaves(readNs(locale, "admin"), "admin", out);
  leaves(readNs(locale, "ai-act"), "aiAct", out);
  return out;
}

/** Complete escaping for an identifier interpolated into a RegExp.
 *  Same form as `escapeRegex` in
 *  `src/components/bpmn/arctos-grc-extractor.ts`. Previously this read
 *  `name.replace(/\$/g, "\\$")` — only `$`, and therefore an assertion that
 *  holds less than it claims (OP-257, js/incomplete-sanitization). */
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("[OP-070] Wave 6b — ai-act, settings, admin, rls-audit", () => {
  // ── §1 ───────────────────────────────────────────────────────────────────
  it.each(CONVERTED)("%s wires up next-intl", (rel) => {
    expect(code(rel)).toMatch(/\b(useTranslations|getTranslations)\s*\(/);
  });

  it.each(CONVERTED)("%s no longer carries sentence-like text", (rel) => {
    expect(literalText(rel, code(rel))).toEqual([]);
  });

  // ── §2 ───────────────────────────────────────────────────────────────────
  //
  // The second, less visible half of OP-070. Wave 5a brought it down from 70
  // to 2 occurrences and had to exempt the last two by name:
  // `admin/rls-audit` chose the matching tag in EVERY branch of its own
  // bilingualism, and a partial change would have made the file
  // inconsistent. This wave converted it completely — the exemption is gone,
  // and the guard stands without it.
  it("NO path under app/(dashboard), app/(portal) and components formats with a fixed locale", () => {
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
    expect(offenders).toEqual([]);
  });

  // ── §3 ───────────────────────────────────────────────────────────────────
  //
  // OP-072: a key that exists in only one language renders its own path as
  // visible text in the other. Checked against the namespace FILES, not
  // against the built bundle — a stale bundle must not turn this test
  // green.
  const TOUCHED_NAMESPACES = [
    "admin",
    "aiAct",
    "settings.hub",
    "settings.aiProviders",
    "modules.detail",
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

  it("the new namespace `admin` is registered in request.ts and exists in both languages", () => {
    const request = readFileSync(path.join(SRC, "i18n/request.ts"), "utf8");
    expect(request).toContain('["admin", "admin"]');
    for (const locale of ["de", "en"]) {
      const out = new Set<string>();
      leaves(readNs(locale, "admin"), "", out);
      expect(out.size, `${locale}/admin.json is empty`).toBeGreaterThan(100);
    }
  });

  it("the DE and EN versions of the new namespaces are not identical", () => {
    // A catalogue in which EN repeats the German string would be OP-070
    // with extra steps. Checked on sentences (at least two words) — proper
    // names and abbreviations are rightly identical.
    // Only the nodes that THIS wave wrote.
    // [OP-540] `aiAct.title` is no longer left out as a "proper name": the
    // German page showed "EU AI Act Governance" and now reads
    // "Governance nach KI-Verordnung".
    const WAVE_NODES: Record<string, string[]> = {
      admin: [""],
      "ai-act": [
        "shared",
        "systemDetail",
        "incidentDetail",
        "correctiveAction",
        "fria",
        "gpai",
        "gpaiWizard",
        "systemWizard",
        "monitor",
        "annualReport",
      ],
    };
    for (const ns of ["admin", "ai-act"]) {
      const de = readNs("de", ns);
      const en = readNs("en", ns);
      const prefixes = WAVE_NODES[ns];
      const written = (k: string) =>
        prefixes.some((p) => p === "" || k === p || k.startsWith(`${p}.`));
      const dl = new Set<string>();
      leaves(de, "", dl);
      let sentences = 0;
      let identical = 0;
      for (const key of dl) {
        const pick = (o: Record<string, unknown>) =>
          key
            .split(".")
            .reduce<unknown>(
              (acc, part) => (acc as Record<string, unknown>)?.[part],
              o,
            );
        const d = pick(de);
        const e = pick(en);
        if (typeof d !== "string" || typeof e !== "string") continue;
        if (!written(key)) continue;
        if (d.split(/\s+/).length < 3) continue;
        sentences++;
        if (d === e) identical++;
      }
      expect(sentences, `${ns}: no sentences found`).toBeGreaterThan(20);
      expect(identical, `${ns}: ${identical} sentences identical`).toBe(0);
    }
  });

  // ── §4 ───────────────────────────────────────────────────────────────────
  //
  // The finding from Wave 5a, here for the second time: the translation was
  // there. `admin/connectors` rebuilt "3 hrs ago" and "2 days ago" by hand —
  // including a home-made plural (`Tag${days > 1 ? "en" : ""}`) — although
  // `common.dashboard.timeAgo.*` has always been in the catalogue in BOTH
  // languages, with correct ICU plural forms. "Never" also already existed
  // as `common.users.never`.
  it("admin/connectors uses the existing timeAgo messages instead of a second copy", () => {
    const src = code("app/(dashboard)/admin/connectors/page.tsx");
    for (const key of [
      "dashboard.timeAgo.justNow",
      "dashboard.timeAgo.minutesAgo",
      "dashboard.timeAgo.hoursAgo",
      "dashboard.timeAgo.daysAgo",
      "users.never",
    ]) {
      expect(src, `${key} is not used`).toContain(`"${key}"`);
    }
    // And the German second version is really gone.
    expect(src).not.toMatch(/vor \$\{/);
    expect(src).not.toContain('"Nie"');

    const de = readNs("de", "common");
    const en = readNs("en", "common");
    const timeAgoDe = (de.dashboard as Record<string, unknown>)
      .timeAgo as Record<string, string>;
    const timeAgoEn = (en.dashboard as Record<string, unknown>)
      .timeAgo as Record<string, string>;
    for (const k of ["justNow", "minutesAgo", "hoursAgo", "daysAgo"]) {
      expect(timeAgoDe[k]).toBeTruthy();
      expect(timeAgoEn[k]).toBeTruthy();
      expect(timeAgoEn[k]).not.toBe(timeAgoDe[k]);
    }
  });

  // ── §5 ───────────────────────────────────────────────────────────────────
  //
  // The second mechanism. These pages WERE bilingual — via
  // `titleDe`/`titleEn` pairs and a page-local helper
  // `const t = (de, en) => locale === "de" ? de : en`. For the user that
  // worked; for the ratchet, every tool and every translation loop it was
  // invisible, and a request for a third language would have hit every page
  // individually.
  it("no page of the four areas still runs its own second mechanism", () => {
    const offenders: string[] = [];
    for (const rel of CONVERTED) {
      const src = code(rel);
      // Deliberately narrowed to the PROPERTY DEFINITION (`titleDe:`), not
      // to every occurrence: `config.descriptionDe` in
      // `settings/modules/[moduleKey]` is a DATABASE field
      // (`module_config`), i.e. tenant-specific content and not catalogue
      // text. That is not a remnant of the second mechanism.
      if (
        /(?<![.\w])(titleDe|titleEn|labelDe|labelEn|descriptionDe|descriptionEn)\s*:/.test(
          src,
        )
      )
        offenders.push(`${rel}: De/En pairs`);
      if (/const t = \(\s*de\s*:/.test(src))
        offenders.push(`${rel}: const t = (de, en) => …`);
    }
    expect(offenders).toEqual([]);
  });

  it("settings/page.tsx carries a key on the badge, not German text", () => {
    // Before: `badge: "neu"` — the finished TEXT was in the table, and an
    // English-speaking user read "NEU" ("NEW") on the English page.
    const src = code("app/(dashboard)/settings/page.tsx");
    expect(src).not.toMatch(/badge\??:\s*"neu"/);
    expect(src).toContain("settings.hub.badge.");
    const de = readNs("de", "common");
    const en = readNs("en", "common");
    const badgeDe = (
      (de.settings as Record<string, unknown>).hub as Record<string, unknown>
    ).badge as Record<string, string>;
    const badgeEn = (
      (en.settings as Record<string, unknown>).hub as Record<string, unknown>
    ).badge as Record<string, string>;
    expect(badgeDe.new).toBe("neu");
    expect(badgeEn.new).toBe("new");
  });

  // ── §6 ───────────────────────────────────────────────────────────────────
  //
  // The pitfall from Wave 5a, cut 1: ICU sends a bare `{year}` through
  // `Intl.NumberFormat`. Passed as a number, the annual report would show
  // "2.026" — in the title of the document the organisation hands out.
  it("the annual report passes the year to ICU as a string", () => {
    const src = code("app/(dashboard)/ai-act/annual-report/[year]/page.tsx");
    expect(src).toContain("year: String(year)");
    expect(src).not.toMatch(/annualReport\.title",\s*\{\s*year\s*\}/);
  });

  // ── §7 ───────────────────────────────────────────────────────────────────
  //
  // The most serious finding of this wave. The i18n ratchet counts files
  // that do NOT import `useTranslations`. Seven pages of the ai-act module
  // wrote `const _t = useTranslations("aiAct");` and never used the
  // binding — the underscore at the same time made sure that
  // `no-unused-vars` stayed silent. For the counter they were translated, on
  // the screen there was hard-wired German.
  //
  // That is exactly the failure mode Wave 5a warned about ("a
  // `useTranslations` that nobody uses lowers the ratchet and changes
  // nothing on the screen") — it was already real back then, just uncounted.
  it("none of the converted pages binds next-intl without using the binding", () => {
    const offenders: string[] = [];
    for (const rel of CONVERTED) {
      const src = code(rel);
      for (const m of src.matchAll(
        /const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\s*\(/g,
      )) {
        const name = m[1];
        const uses = [
          ...src.matchAll(
            new RegExp(`(?<![\\w$.])${escapeRegex(name)}\\s*\\(`, "g"),
          ),
        ].length;
        if (uses === 0) offenders.push(`${rel}: ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the whole ai-act module no longer carries hard-wired text", () => {
    // Not only the listed pages: the whole folder. `ai-act` is the most
    // regulatorily exposed part of the product, and the ratchet missed seven
    // pages there (§7) and let four more through with leftover English
    // labels.
    const dir = path.join(SRC, "app/(dashboard)/ai-act");
    const offenders: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith(".tsx")) {
          const rel = path.relative(SRC, p);
          const found = literalText(rel, code(rel));
          if (found.length) offenders.push(`${rel}: ${found.join(" | ")}`);
        }
      }
    };
    walk(dir);
    expect(offenders).toEqual([]);
  });

  // ── §8 ───────────────────────────────────────────────────────────────────
  //
  // Here stood the list of the 18 files that still formatted money with
  // `new Intl.NumberFormat("de-DE", { style: "currency" })`, checked for
  // EQUALITY — "quantified instead of claimed", and at the same time the
  // brake against growth.
  //
  // [Wave 8b · OP-203] All 18 are converted. The list is therefore empty,
  // and that is why it is no longer here: an exemption list that nobody
  // needs any more is an invitation to write the next exemption into it —
  // the same reasoning with which Wave 6b struck the exemption from
  // `wave5a-surfaces.test.ts`. The assertion itself has not gone away but
  // become sharper: it lives in `wave8b-surfaces.test.ts` §2 and checks the
  // whole screen area WITHOUT an exemption list.

  it("the remedy for the fixed locale on money exists and is used", () => {
    // Wave 5a made the same finding twice: the remedy was there and not
    // wired up. A remedy that is used NOWHERE is the precursor of that —
    // which is why this test checks both.
    const lib = readFileSync(path.join(SRC, "lib/format-date.ts"), "utf8");
    expect(lib).toMatch(/export function formatCurrency\(/);
    expect(lib).toMatch(/formatCurrency: \(/);
    expect(code("app/(dashboard)/ai-act/penalties/page.tsx")).toContain(
      "formatCurrency",
    );
  });
});
