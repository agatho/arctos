/**
 * [OP-532] No German text in the code of `apps/web/src`.
 *
 * German belongs in `apps/web/messages/de/*.json`. Code — page text, API
 * protocol text, report labels, console output, diagnostics — is English;
 * what a user reads in German comes from the catalogues (next-intl on pages,
 * `outputTranslator` on the server, `detailCode` for API errors).
 *
 * The check parses every non-test source file with the TypeScript compiler
 * and looks at string literals, template-literal parts and JSX text — never
 * at comments. A literal counts as German when it contains an umlaut or ß,
 * a word that only German uses (STRONG_WORDS, including the ae/oe/ue
 * transliterations that slipped in where umlauts were avoided), or at least
 * two common German function words (WEAK_WORDS). It is a heuristic: it
 * cannot see a German noun on its own, and it is tuned so that no English
 * sentence in the code trips it.
 *
 * Data that is German by nature stays, named below with the reason.
 *
 * [OP-546] The same check runs over the source of every workspace package
 * (`packages/<name>/src`) and the worker (`apps/worker/src`), with its own
 * list of data paths. Until then German in those trees — state-machine
 * messages, the BPMN engine's announcements, AI notices — reached users
 * unchecked.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const SRC = path.join(__dirname, "../..");

const UMLAUT = /[äöüÄÖÜß]/;

/** Words no English sentence contains. */
const STRONG_WORDS = new Set([
  "nicht",
  "bitte",
  "keine",
  "kein",
  "keinen",
  "keiner",
  "werden",
  "wird",
  "wurde",
  "wurden",
  "sollte",
  "muss",
  "zuerst",
  "bereits",
  "gefunden",
  "geladen",
  "gespeichert",
  "erfolgreich",
  "ausreichend",
  "dass",
  "wenn",
  "oder",
  "und",
  "ist",
  "sind",
  "noch",
  "fuer",
  "ueber",
  "moeglich",
  "noetig",
  "erfuellt",
  "gemaess",
  "zulaessig",
  "luecken",
  "waehlen",
  "pruefung",
  "gueltig",
  "loeschen",
  "ergaenzen",
  "pruefen",
  "anlegen",
  "automatisch",
  "synchronisiert",
  "fehlgeschlagen",
  "erforderlich",
  "validierung",
  "neues",
  "passt",
]);

/** Common German function words; two of them in one literal count. */
const WEAK_WORDS = new Set([
  "der",
  "die",
  "das",
  "den",
  "dem",
  "des",
  "eine",
  "einen",
  "einem",
  "einer",
  "mit",
  "von",
  "zu",
  "zum",
  "zur",
  "auf",
  "aus",
  "bei",
  "nach",
  "im",
  "nur",
  "auch",
  "als",
  "wie",
  "sich",
  "diese",
  "dieser",
  "dieses",
  "kann",
]);

/**
 * German that is data, not text: file (relative to src/) and the literals
 * in it that may stay. Every entry names its reason.
 */
const DATA_EXCEPTIONS: Array<{ file: string; allow: RegExp; reason: string }> =
  [
    {
      file: "app/(dashboard)/organizations/new/page.tsx",
      allow: /./,
      reason:
        "German legal forms (GmbH, UG (haftungsbeschränkt), KöR …) and the stored industry values; their labels come from the catalogue by key",
    },
    {
      file: "app/api/v1/programmes/journeys/[id]/steps/[stepId]/evidence/suggest/route.ts",
      allow: /^[a-zäöüß]+$/,
      reason:
        "German stopword list for matching evidence titles; single lowercase words only",
    },
    {
      file: "lib/legal.ts",
      allow: /Deutschland/,
      reason:
        "default imprint country for an operator in Germany, overridable through IMPRINT_COUNTRY",
    },
    {
      file: "lib/pdf.ts",
      allow: /^[äöüÄÖÜß]$/,
      reason: "HTML entity map (&auml; → ä …) of the PDF text extraction",
    },
  ];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "node_modules") continue;
      walk(full, out);
    } else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.(test|spec)\.tsx?$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts")
    ) {
      out.push(full);
    }
  }
  return out;
}

function looksGerman(text: string): boolean {
  if (UMLAUT.test(text)) return true;
  const words = text.toLowerCase().match(/[a-zäöüß]+/g) ?? [];
  let weak = 0;
  for (const w of words) {
    if (STRONG_WORDS.has(w)) return true;
    if (WEAK_WORDS.has(w)) weak++;
  }
  return weak >= 2;
}

interface Finding {
  file: string;
  line: number;
  text: string;
}

function scan(rel: string, source: string): Finding[] {
  const sf = ts.createSourceFile(
    rel,
    source,
    ts.ScriptTarget.Latest,
    true,
    rel.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const findings: Finding[] = [];
  const visit = (node: ts.Node) => {
    let text: string | null = null;
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      // Module specifiers are paths, not text.
      const parent = node.parent;
      const isSpecifier =
        parent &&
        (ts.isImportDeclaration(parent) ||
          ts.isExportDeclaration(parent) ||
          ts.isExternalModuleReference(parent) ||
          (ts.isCallExpression(parent) &&
            parent.expression.kind === ts.SyntaxKind.ImportKeyword));
      if (!isSpecifier) text = node.text;
    } else if (ts.isJsxText(node)) {
      text = node.getText();
    }
    if (text !== null && looksGerman(text)) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      findings.push({ file: rel, line, text: text.trim().slice(0, 120) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return findings;
}

function allowed(f: Finding): boolean {
  return DATA_EXCEPTIONS.some((e) => e.file === f.file && e.allow.test(f.text));
}

describe("no German text in code", () => {
  it("the heuristic recognises German and leaves English alone", () => {
    expect(looksGerman("Prüferliste nicht geladen")).toBe(true);
    expect(looksGerman("Run status must be in_progress (ist: draft)")).toBe(
      true,
    );
    expect(looksGerman("Aktiviere zuerst ein Framework")).toBe(true);
    expect(looksGerman("Zeit wird knapp -- Extension dokumentieren")).toBe(
      true,
    );
    expect(looksGerman("Kritische Luecken im Training")).toBe(true);
    expect(looksGerman("Frist im Blick behalten mit der Behörde")).toBe(true);
    expect(looksGerman("RFC 3161 timestamp (DER-encoded)")).toBe(false);
    expect(looksGerman("The die is cast for the release")).toBe(false);
    expect(looksGerman("Ask an administrator to set one up.")).toBe(false);
    expect(looksGerman("Ludwig von Mises")).toBe(false);
  });

  it("every exception names an existing file and a reason", () => {
    const files = new Set(
      walk(SRC).map((f) => path.relative(SRC, f).split(path.sep).join("/")),
    );
    for (const e of DATA_EXCEPTIONS) {
      expect(files.has(e.file), e.file).toBe(true);
      expect(e.reason.length).toBeGreaterThan(20);
    }
  });

  it("finds no German string literal outside the data exceptions", () => {
    const findings: Finding[] = [];
    for (const file of walk(SRC)) {
      const rel = path.relative(SRC, file).split(path.sep).join("/");
      findings.push(
        ...scan(rel, readFileSync(file, "utf8")).filter((f) => !allowed(f)),
      );
    }
    expect(
      findings.map((f) => `${f.file}:${f.line}  ${f.text}`),
      "German text belongs in apps/web/messages/de/*.json",
    ).toEqual([]);
  });
});

// ── [OP-546] Workspace packages and the worker ──────────────────────────

const REPO = path.join(SRC, "../../..");

/** Source trees outside apps/web that the same rule covers. */
function packageSourceRoots(): string[] {
  const roots = [path.join(REPO, "apps/worker/src")];
  for (const entry of readdirSync(path.join(REPO, "packages"), {
    withFileTypes: true,
  })) {
    if (entry.isDirectory())
      roots.push(path.join(REPO, "packages", entry.name, "src"));
  }
  return roots.filter((r) => {
    try {
      return readdirSync(r).length > 0;
    } catch {
      return false;
    }
  });
}

/**
 * German that is data in the packages: a path (relative to the repository)
 * or a directory prefix ending in "/", and the reason. Kept to whole files
 * on purpose — each of them is data from top to bottom.
 */
const PACKAGE_DATA_PATHS: Array<{
  path: string;
  /** Only literals matching this stay; without it the whole file is data. */
  allow?: RegExp;
  reason: string;
}> = [
  {
    path: "packages/bpmn/src/verify/shadow.ts",
    allow: /\bSub_Pruefung\b/,
    reason:
      "English verification notes that name a BPMN element id of the test corpus (Sub_Pruefung)",
  },
  {
    path: "packages/db/src/seeds/",
    reason:
      "Programme and CIS templates seeded into tenants: German reference content, like the catalogue seeds",
  },
  {
    path: "packages/db/src/seed.ts",
    reason:
      "Demo seed: German organisation data (supervisory authority, module names) of the demo tenant",
  },
  {
    path: "packages/db/src/seed-catalog.ts",
    reason: "Seeded catalogue rows with their German titles and descriptions",
  },
  {
    path: "packages/db/src/seed-control.ts",
    reason: "Seeded demo controls and documents with German titles",
  },
  {
    path: "packages/email/src/messages/",
    reason:
      "The mail and notification catalogue: the German half of each DE/EN pair (messages.test.ts holds the pairs together)",
  },
  {
    path: "packages/email/src/templates/",
    reason:
      "Mail templates carrying their own DE and EN dictionaries; the recipient's language picks one",
  },
  {
    path: "packages/email/src/template-registry.ts",
    reason: "Mail subjects per template key, one German and one English each",
  },
  {
    path: "packages/shared/src/portfolio-csv.ts",
    reason:
      "Recognises German column headers and values of an imported CSV; never shown to anyone",
  },
  {
    path: "packages/bpmn/src/verify/random.ts",
    reason:
      "Deliberately awkward names (umlauts, German words) for the round-trip property tests",
  },
  {
    path: "packages/ai/src/prompts/",
    reason:
      "Prompt parts used only when the requested output language is German; they shape the German document",
  },
];

function isPackageData(rel: string, text?: string): boolean {
  return PACKAGE_DATA_PATHS.some(
    (d) =>
      (d.path.endsWith("/") ? rel.startsWith(d.path) : rel === d.path) &&
      (d.allow === undefined
        ? text === undefined
        : text !== undefined && d.allow.test(text)),
  );
}

/**
 * SQL text is not prose: the alias `er` (entity_reference) and keywords
 * such as `IN`/`AS` read as German function words to the heuristic.
 */
function isSql(text: string): boolean {
  return /\b(SELECT|INSERT|UPDATE|DELETE|WITH RECURSIVE|FROM|WHERE|JOIN)\b/.test(
    text,
  );
}

describe("no German text in the package and worker source (OP-546)", () => {
  it("covers the worker and the workspace packages", () => {
    const roots = packageSourceRoots().map((r) =>
      path.relative(REPO, r).split(path.sep).join("/"),
    );
    expect(roots).toContain("apps/worker/src");
    expect(roots).toContain("packages/shared/src");
    expect(roots).toContain("packages/bpmn/src");
  });

  it("every data path exists and names a reason", () => {
    for (const d of PACKAGE_DATA_PATHS) {
      const full = path.join(REPO, d.path);
      expect(() => readdirSync(path.dirname(full)), d.path).not.toThrow();
      expect(
        d.path.endsWith("/")
          ? readdirSync(full).length > 0
          : readdirSync(path.dirname(full)).includes(path.basename(full)),
        d.path,
      ).toBe(true);
      expect(d.reason.length).toBeGreaterThan(20);
    }
  });

  it("finds no German string literal outside the data paths", () => {
    const findings: string[] = [];
    for (const root of packageSourceRoots()) {
      for (const file of walk(root)) {
        const rel = path.relative(REPO, file).split(path.sep).join("/");
        if (isPackageData(rel)) continue;
        for (const f of scan(rel, readFileSync(file, "utf8"))) {
          if (!isSql(f.text) && !isPackageData(rel, f.text))
            findings.push(`${f.file}:${f.line}  ${f.text}`);
        }
      }
    }
    expect(
      findings,
      "German text belongs in a catalogue: apps/web/messages/de, the bpmn engine catalogue, or the mail catalogue",
    ).toEqual([]);
  });
});
