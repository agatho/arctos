// [OP-367] Placeholder pages and invented results must not come back silently.
//
// The inventory of 2026-10-21 found 41 placeholder pages (a fake loading
// spinner followed by a "--" card, "Coming Soon" notices, static shells) and
// routes that reported values nobody had measured (Math.random() coverage, a
// fixed RTO coverage of 75 %, a fixed line-of-defense split, a constant AVV
// score of 100). They were implemented, converted to an honest refusal or
// removed under OP-362 to OP-414 and in the OP-367 close-out. This test scans
// the tree for the shapes those defects had, so that the next copy of one
// fails CI instead of shipping:
//
//   fake-loading   setTimeout(() => setLoading(false)) — a spinner that
//                  waits for nothing
//   coming-soon    "Coming soon" / "available in Sprint N" in UI code or in
//                  the message catalogues
//   dash-card      a large KPI value that is the literal "--"
//   random         Math.random() — a value that changes on every request
//   fixed-score    a score, percentage, coverage, rate or maturity assigned
//                  a non-zero literal in a route or a worker job
//
// An occurrence that is legitimate goes into ALLOWED with its reason. An
// entry that no longer matches fails the last test, so the list cannot rot.
// A capability that is not built yet answers with the documented refusal
// (HTTP 501, see docs/feature-catalog.md), not with a placeholder.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const WEB = path.join(__dirname, "../../..");
const REPO = path.join(WEB, "../..");

type Rule =
  "fake-loading" | "coming-soon" | "dash-card" | "random" | "fixed-score";

const PATTERNS: Record<Rule, RegExp> = {
  "fake-loading": /setTimeout\(\s*\(\)\s*=>\s*set\w*Loading\(\s*false\s*\)/,
  "coming-soon":
    /coming\s*soon|comingSprint\d*|(available|verfügbar) in sprint/i,
  "dash-card": /font-bold[^"]*">\s*--\s*</,
  random: /Math\.random\(/,
  "fixed-score":
    /\b\w*(Score|Percent|Coverage|Rate|Maturity)\s*[:=]\s*[1-9]\d*(\.\d+)?\s*[,;})]/,
};

/** Rules per source area: UI code renders, result code computes. */
const UI_RULES: Rule[] = ["fake-loading", "coming-soon", "dash-card", "random"];
const RESULT_RULES: Rule[] = ["random", "fixed-score"];

/**
 * `<path relative to the repository>::<rule>` → why the occurrence is not a
 * placeholder or an invented result.
 */
const ALLOWED: Record<string, string> = {
  "apps/web/src/app/api/v1/audit-mgmt/analytics/imports/[id]/analyze/route.ts::random":
    "Statistical sampling: a random start for systematic sampling and a " +
    "Fisher-Yates shuffle for random sampling select real rows of the import.",
  "apps/web/src/app/api/v1/processes/[id]/simulation/run/route.ts::random":
    "Monte Carlo simulation of the process model: the random draws are the method.",
  "apps/web/src/app/api/v1/processes/[id]/simulation/cost/route.ts::random":
    "Monte Carlo cost simulation: the random draws are the method.",
  "apps/worker/src/crons/invoice-generation.ts::random":
    "Random suffix of an invoice number, an identifier and not a result.",
  "apps/web/src/app/(dashboard)/audit/executions/[id]/page.tsx::random":
    "Client-side key for a new, unsaved list entry when crypto.randomUUID " +
    "is unavailable; never shown or stored as a value.",
  "apps/web/src/app/api/v1/portal/dd/[token]/submit/route.ts::fixed-score":
    "progressPercent 100 is written when the questionnaire is submitted, " +
    "which is the definition of complete.",
  "apps/web/src/app/api/v1/vendors/[id]/assessments/schema/route.ts::fixed-score":
    "Example request body of the schema endpoint (documentation for API " +
    "clients), not a stored or reported score.",
};

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "__tests__") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name))
      out.push(p);
  }
  return out;
}

/** Comments may describe a former placeholder; only code counts. */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

const rel = (file: string) =>
  path.relative(REPO, file).split(path.sep).join("/");

const APP = path.join(WEB, "src/app");
const API = path.join(APP, "api");
const UI_FILES = [
  ...walk(APP).filter((f) => !f.startsWith(API + path.sep)),
  ...walk(path.join(WEB, "src/components")),
];
const RESULT_FILES = [
  ...walk(API),
  ...walk(path.join(REPO, "apps/worker/src")),
];

function findings(files: string[], rules: Rule[]): string[] {
  const out: string[] = [];
  for (const file of files) {
    const code = stripComments(fs.readFileSync(file, "utf8"));
    for (const rule of rules) {
      if (PATTERNS[rule].test(code)) out.push(`${rel(file)}::${rule}`);
    }
  }
  return out;
}

const UI_FINDINGS = findings(UI_FILES, UI_RULES);
const RESULT_FINDINGS = findings(RESULT_FILES, RESULT_RULES);

/** Catalogue keys and texts that announce a feature instead of showing it. */
const CATALOGUE_KEY = /^(comingSoon|comingSprint\d*|placeholderPage)$/;
const CATALOGUE_TEXT =
  /coming soon|demnächst verfügbar|kommt in sprint|(available|verfügbar) in sprint|in sprint \d|folgt in sprint/i;

function catalogueFindings(): string[] {
  const out: string[] = [];
  for (const locale of ["de", "en"]) {
    const dir = path.join(WEB, "messages", locale);
    for (const name of fs.readdirSync(dir).filter((n) => n.endsWith(".json"))) {
      const visit = (node: unknown, trail: string[]) => {
        if (typeof node === "string") {
          if (CATALOGUE_TEXT.test(node))
            out.push(`${locale}/${name}: ${trail.join(".")}`);
          return;
        }
        if (node && typeof node === "object") {
          for (const [k, v] of Object.entries(node)) {
            if (CATALOGUE_KEY.test(k))
              out.push(`${locale}/${name}: ${[...trail, k].join(".")}`);
            visit(v, [...trail, k]);
          }
        }
      };
      visit(JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")), []);
    }
  }
  return out;
}

describe("no placeholder surfaces (OP-367)", () => {
  it("scans a real tree", () => {
    // A broken walk would find nothing and pass vacuously.
    expect(UI_FILES.length).toBeGreaterThan(400);
    expect(RESULT_FILES.length).toBeGreaterThan(1000);
  });

  it("each pattern recognises the shape it guards against", () => {
    const samples: Record<Rule, string> = {
      "fake-loading": "const timer = setTimeout(() => setLoading(false), 100);",
      "coming-soon": '<p>{t("governance.comingSoon")}</p>',
      "dash-card": '<p className="text-2xl font-bold">--</p>',
      random: "coverage: fw.coverage + Math.floor(Math.random() * 20 - 10),",
      "fixed-score": "rtoCoveragePercent: 75,",
    };
    for (const [rule, sample] of Object.entries(samples))
      expect(PATTERNS[rule as Rule].test(sample), rule).toBe(true);
    expect(CATALOGUE_TEXT.test("Kommt in Sprint 2")).toBe(true);
    // Zero is a starting value, not an invented result.
    expect(PATTERNS["fixed-score"].test("let totalScore = 0;")).toBe(false);
    expect(stripComments("// rtoCoveragePercent: 75,\n")).not.toMatch(
      PATTERNS["fixed-score"],
    );
  });

  it("UI code has no fake loading, coming-soon notice or dash card", () => {
    expect(UI_FINDINGS.filter((f) => !(f in ALLOWED))).toEqual([]);
  });

  it("routes and worker jobs report no random or fixed values", () => {
    expect(RESULT_FINDINGS.filter((f) => !(f in ALLOWED))).toEqual([]);
  });

  it("the message catalogues announce no future sprint or coming feature", () => {
    expect(catalogueFindings()).toEqual([]);
  });

  it("every allowed occurrence still exists", () => {
    const found = new Set([...UI_FINDINGS, ...RESULT_FINDINGS]);
    expect(Object.keys(ALLOWED).filter((k) => !found.has(k))).toEqual([]);
  });
});
