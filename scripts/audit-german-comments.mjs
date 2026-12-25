#!/usr/bin/env node
/**
 * [OP-541] German comments in the code.
 *
 * The owner's rule is "no German in the code". OP-532 cleaned strings,
 * template parts and JSX, and `i18n/no-german-in-code.test.ts` checks those;
 * it deliberately does not look at comments. This script does, and it is a
 * ratchet: the number of German comment lines may fall, never rise, and ends
 * at 0.
 *
 * What is read: every tracked file (`git ls-files`, so build output and
 * node_modules are never seen) of a type that has comments:
 *   - .ts .tsx .mts .cts .js .jsx .mjs .cjs, tsconfig*.json and .jsonc --
 *     comments found with the TypeScript parser, so a `//` inside a string,
 *     a template literal or a regular expression is never mistaken for one;
 *   - shell, YAML, TOML, Python, Dockerfiles, Caddyfiles, ignore files,
 *     CODEOWNERS and *.example env files -- `#` comments;
 *   - SQL outside the migrations -- `--` comments;
 *   - CSS -- block comments.
 * The line-based readers skip a marker that sits inside a quoted string on
 * the same line; that is a heuristic, which is enough for counting.
 *
 * What is NOT read, and why:
 *   - packages/db/drizzle/ (the SQL migrations): their checksums are recorded
 *     in `_arctos_migrations` of every installed database, so editing a
 *     comment there would fail the next update.
 *   - apps/web/messages/ and Markdown: the catalogues are German by design,
 *     and documents are not code.
 *
 * When a line counts as German: it contains at least one word that is German
 * and never English (STRONG), or at least three of the weaker German function
 * words (WEAK). The threshold of three keeps a German proper noun inside an
 * English sentence from counting on its own.
 *
 * A comment may still quote German on purpose -- a misspelt UI string that is
 * the defect being described, or a constant whose German name is still in
 * the code. Those lines are listed in ALLOWED with a reason. An entry that no
 * longer matches anything fails the run, so the list cannot go stale.
 *
 * Usage:
 *   node scripts/audit-german-comments.mjs [--list] [--files] [--max N]
 *     --list   print every German comment line as file:line: text
 *     --files  print the count per file, highest first
 *     --max N  exit 1 when more than N lines are found
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), "..");
const SKIP_PREFIXES = ["packages/db/drizzle/", "apps/web/messages/"];

// Words no English sentence uses. Words that are also English ("die",
// "will", "also", "war", "bin", "falls", "was", "so", "man", "am", "ins")
// are left out on purpose.
const STRONG = new Set([
  "nicht",
  "wird",
  "werden",
  "wurde",
  "wurden",
  "worden",
  "bleibt",
  "bleiben",
  "weil",
  "dass",
  "daß",
  "keine",
  "kein",
  "keinen",
  "keiner",
  "sonst",
  "damit",
  "wenn",
  "noch",
  "schon",
  "auch",
  "jetzt",
  "hier",
  "muss",
  "müssen",
  "muessen",
  "soll",
  "sollte",
  "sollen",
  "darf",
  "dürfen",
  "duerfen",
  "kann",
  "können",
  "koennen",
  "sind",
  "ist",
  "nur",
  "oder",
  "aber",
  "denn",
  "gibt",
  "steht",
  "stehen",
  "liegt",
  "geht",
  "dabei",
  "dafür",
  "dafuer",
  "dazu",
  "davon",
  "darum",
  "deshalb",
  "daher",
  "bereits",
  "immer",
  "nie",
  "niemals",
  "zwischen",
  "ohne",
  "gegen",
  "durch",
  "unter",
  "sowie",
  "jede",
  "jeder",
  "jedes",
  "alle",
  "allen",
  "dieser",
  "diese",
  "dieses",
  "diesen",
  "diesem",
  "welche",
  "welcher",
  "welches",
  "hat",
  "haben",
  "hatte",
  "sein",
  "seine",
  "ihre",
  "ihren",
  "beim",
  "zum",
  "zur",
  "vom",
  "einem",
  "einen",
  "einer",
  "eines",
  "nämlich",
  "naemlich",
  "bzw",
  "usw",
  "ggf",
  "sowohl",
  "weder",
  "bis",
  "seit",
  "statt",
  "anstatt",
  "sobald",
  "solange",
  "obwohl",
  "während",
  "waehrend",
]);
const WEAK = new Set([
  "für",
  "fuer",
  "über",
  "ueber",
  "und",
  "mit",
  "bei",
  "der",
  "das",
  "den",
  "dem",
  "des",
  "ein",
  "eine",
  "nach",
  "auf",
  "aus",
  "von",
  "zu",
  "im",
  "es",
  "er",
  "sie",
  "wir",
  "wie",
  "wo",
  "da",
]);
const WORD = /[A-Za-zÄÖÜäöüß]+/g;

/**
 * Comment lines that quote German on purpose: [file, exact trimmed line,
 * reason]. Keep this list short; a sentence in German is never a reason.
 */
const ALLOWED = [
  [
    "scripts/audit-german-comments.mjs",
    null,
    "this file's own word lists and their documentation",
  ],
  [
    "apps/web/src/__tests__/i18n/no-german-in-code.test.ts",
    null,
    "the string check's own word lists and their documentation",
  ],
  [
    "apps/web/src/app/(portal)/report/[orgCode]/page.tsx",
    '// "moeglich", "koennen", "pruefen", "Fuer" — umlauts as ae/oe/ue. The',
    "quotes the misspelt UI text that was the defect",
  ],
  [
    "apps/web/src/__tests__/i18n/login-notice-keys.test.ts",
    '// The first version of these strings was written "koennen",',
    "quotes the misspelt UI text that was the defect",
  ],
  [
    "apps/web/src/__tests__/i18n/no-raw-api-error-text.test.ts",
    '* reader saw "Budget ist gesperrt".',
    "quotes the German server text an English reader saw, the defect the test exists for",
  ],
  [
    "apps/web/src/__tests__/api/ai-assist-routes.test.ts",
    '// `message: "Es ist kein KI-Provider konfiguriert."` ("No AI',
    "quotes a code literal the test asserts against, with its English meaning",
  ],
  [
    "packages/db/sql/fix_umlauts_v3.sql",
    "-- Fix 'koennen' -> 'können'",
    "names the data value the UPDATE below rewrites",
  ],
];

export function isGermanLine(text) {
  const lower = text.toLowerCase();
  if (/\bz\.\s?b\./.test(lower)) return true;
  let weak = 0;
  for (const w of lower.match(WORD) ?? []) {
    if (STRONG.has(w)) return true;
    if (WEAK.has(w)) weak += 1;
    if (weak >= 3) return true;
  }
  return false;
}

const JS = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const JSONC = /(^|\/)tsconfig[^/]*\.json$|\.jsonc$/;
const HASH =
  /\.(sh|bash|ya?ml|toml|py|conf)$|(^|\/)(Dockerfile[^/]*|Caddyfile[^/]*|\.gitignore|\.prettierignore|\.dockerignore|\.gitleaksignore|CODEOWNERS)$|\.example$/;
const SQL = /\.sql$/;
const CSS = /\.css$/;

/** The comment syntax of a path, or null when its comments are not read. */
export function syntaxOf(file) {
  if (SKIP_PREFIXES.some((p) => file.startsWith(p))) return null;
  if (file.endsWith(".d.ts")) return null;
  if (JS.test(file)) return "js";
  if (JSONC.test(file)) return "jsonc";
  if (HASH.test(file)) return "hash";
  if (SQL.test(file)) return "sql";
  if (CSS.test(file)) return "css";
  return null;
}

function scriptKind(file) {
  if (/\.(tsx)$/.test(file)) return ts.ScriptKind.TSX;
  if (/\.(ts|mts|cts)$/.test(file)) return ts.ScriptKind.TS;
  if (/\.json$/.test(file) || JSONC.test(file)) return ts.ScriptKind.JSON;
  return ts.ScriptKind.JSX;
}

function jsRanges(file, text) {
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(file),
  );
  const seen = new Map();
  const add = (ranges) => {
    for (const r of ranges ?? []) seen.set(r.pos, { pos: r.pos, end: r.end });
  };
  const visit = (node) => {
    // JSX text is not trivia: scanning it for comments would read
    // "a // b" inside markup as a comment.
    if (node.kind === ts.SyntaxKind.JsxText) return;
    add(ts.getLeadingCommentRanges(text, node.pos));
    add(ts.getTrailingCommentRanges(text, node.end));
    for (const child of node.getChildren(sf)) visit(child);
  };
  visit(sf);
  return [...seen.values()];
}

/** Line comments introduced by `marker`, skipping markers inside quotes. */
function lineRanges(text, marker, { needsSpaceBefore }) {
  const out = [];
  let lineStart = 0;
  for (const line of text.split("\n")) {
    let quote = null;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") {
        quote = c;
        continue;
      }
      if (
        line.startsWith(marker, i) &&
        (!needsSpaceBefore || i === 0 || /\s/.test(line[i - 1]))
      ) {
        if (!(marker === "#" && line.startsWith("#!", i) && lineStart === 0)) {
          out.push({ pos: lineStart + i, end: lineStart + line.length });
        }
        break;
      }
    }
    lineStart += line.length + 1;
  }
  return out;
}

function blockRanges(text) {
  const out = [];
  const re = /\/\*[\s\S]*?\*\//g;
  let m;
  while ((m = re.exec(text)))
    out.push({ pos: m.index, end: m.index + m[0].length });
  return out;
}

/** Every comment span of a file, sorted, each once. */
export function commentRanges(file, text) {
  const syntax = syntaxOf(file) ?? "js";
  let ranges;
  if (syntax === "js" || syntax === "jsonc") ranges = jsRanges(file, text);
  else if (syntax === "hash")
    ranges = lineRanges(text, "#", { needsSpaceBefore: true });
  else if (syntax === "sql")
    ranges = lineRanges(text, "--", { needsSpaceBefore: false });
  else ranges = blockRanges(text);
  return ranges.sort((a, b) => a.pos - b.pos);
}

function lineOf(text, pos) {
  let n = 1;
  for (
    let i = text.indexOf("\n");
    i !== -1 && i < pos;
    i = text.indexOf("\n", i + 1)
  )
    n++;
  return n;
}

export function germanCommentLines(file, text) {
  const out = [];
  for (const r of commentRanges(file, text)) {
    const first = lineOf(text, r.pos);
    text
      .slice(r.pos, r.end)
      .split("\n")
      .forEach((line, i) => {
        if (isGermanLine(line))
          out.push({ line: first + i, text: line.trim().replace(/\r$/, "") });
      });
  }
  return out;
}

function trackedFiles() {
  return execFileSync("git", ["-C", ROOT, "ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  })
    .split("\0")
    .filter((f) => f && syntaxOf(f));
}

function main() {
  const args = process.argv.slice(2);
  const maxIdx = args.indexOf("--max");
  const max = maxIdx >= 0 ? Number(args[maxIdx + 1]) : null;
  const used = new Set();
  const perFile = [];
  let total = 0;
  for (const rel of trackedFiles()) {
    let text;
    try {
      text = fs.readFileSync(path.join(ROOT, rel), "utf8");
    } catch {
      continue; // deleted in the working tree
    }
    const lines = germanCommentLines(rel, text).filter((l) => {
      const i = ALLOWED.findIndex(
        ([f, t]) => f === rel && (t === null || t === l.text),
      );
      if (i === -1) return true;
      used.add(i);
      return false;
    });
    if (lines.length) {
      perFile.push({ rel, lines });
      total += lines.length;
    }
  }
  const stale = ALLOWED.filter(
    (_, i) => !used.has(i) && ALLOWED[i][1] !== null,
  );
  if (args.includes("--list")) {
    for (const f of perFile)
      for (const l of f.lines) console.log(`${f.rel}:${l.line}: ${l.text}`);
  }
  if (args.includes("--files")) {
    for (const f of [...perFile].sort(
      (a, b) => b.lines.length - a.lines.length,
    )) {
      console.log(`${String(f.lines.length).padStart(5)}  ${f.rel}`);
    }
  }
  console.log(
    `[audit-german-comments] ${total} German comment line(s) in ${perFile.length} file(s)${max === null ? "" : ` (budget ${max})`}`,
  );
  for (const [f, t] of stale)
    console.error(
      `[audit-german-comments] stale ALLOWED entry, matches nothing: ${f}: ${t}`,
    );
  if (stale.length) process.exit(1);
  if (max !== null && total > max) {
    console.error(
      `[audit-german-comments] ${total} > ${max}: write the new comments in English (OP-541).`,
    );
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) main();
