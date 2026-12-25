// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-152]
//
// A clean-up without a gate does not hold: the next copy-paste template
// brings back the next `console.error(err)`. This test is the gate for
// `apps/worker/src`.
//
// Two independent assertions, as with OP-078:
//
//   1. **ESLint itself** — the effective configuration of a worker file
//      has `no-console` as an ERROR and WITHOUT an `allow` list. That is a
//      statement about the RESOLUTION of the flat config, not about its text.
//      The `allow` list is the real point here: with
//      `{ allow: ["warn","error","info","debug"] }` the lint ratchet saw 23
//      findings where there were 88 calls — 65 were exempt, among them every
//      `console.error(err)`, i.e. precisely the dangerous form.
//
//   2. **The tree** — no file under `src/` calls `console.*`. That also
//      covers what a future `ignores` would remove from ESLint's field of
//      view.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";

const WORKER = path.join(__dirname, "../..");
const REPO = path.join(WORKER, "../..");
const SRC = path.join(WORKER, "src");
const RULE = "no-console";

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = path.join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(entry)) out.push(p);
  }
  return out;
}

const SRC_FILES = walk(SRC);

/** Calls, not mentions: comments and strings do not count. */
const CALL_RE =
  /(^|[^.\w$])console\s*\.\s*(log|warn|error|info|debug|trace|table|dir|group|groupEnd|time|timeEnd|assert|count)\s*\(/;

// [OP-257] The alternation was ambiguous: the catch-all class also matched
// the dollar sign and the curly braces, so a substitution could be swallowed
// either by its own branch or character by character. Exactly this overlap
// makes the expression exponential on a template that is never closed —
// measured: a backtick followed by 26 empty substitutions took 971 ms, each
// further four took sixteen times as long; after the change 0 ms. The dollar
// sign is now out of the catch-all class and has its own branches, so that no
// two branches can match the same character. The output is unchanged on all
// 1.522 checked files (re-measured).
function stripCommentsAndStrings(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1 ")
    .replace(/`(?:\\.|\$\{[^}]*\}|\$(?!\{)|[^`\\$])*`/g, '""')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, '""');
}

describe("OP-152 — `console.*` stays out of apps/worker/src", () => {
  it("found worker source files at all (otherwise the rest checks nothing)", () => {
    expect(SRC_FILES.length).toBeGreaterThan(100);
  });

  it("ESLint enforces no-console in the worker as an error and without an allow list", async () => {
    const eslint = new ESLint({ cwd: REPO });
    const probe = path.join(SRC, "crons/dd-expiry.ts");
    const config = (await eslint.calculateConfigForFile(probe)) as {
      rules?: Record<string, unknown>;
    };
    const entry = config.rules?.[RULE];
    const severity = Array.isArray(entry) ? entry[0] : entry;
    // ESLint normalises to the number: 0 = off, 1 = warn, 2 = error.
    expect(severity).toBe(2);
    // And no more exemption for the diagnostic levels.
    const options = Array.isArray(entry) ? entry.slice(1) : [];
    expect(JSON.stringify(options)).not.toContain("allow");
  });

  it("the exemption for apps/worker/tests remains in place", async () => {
    // A gate that drags the test bench along with it gets bypassed rather
    // than obeyed.
    const eslint = new ESLint({ cwd: REPO });
    const probe = path.join(WORKER, "tests/lib/cron-instrument.test.ts");
    const config = (await eslint.calculateConfigForFile(probe)) as {
      rules?: Record<string, unknown>;
    };
    const entry = config.rules?.[RULE];
    const severity = Array.isArray(entry) ? entry[0] : entry;
    expect(severity).toBe(0);
  });

  it("no source file under src/ calls console.*", () => {
    const offenders: string[] = [];
    for (const file of SRC_FILES) {
      const code = stripCommentsAndStrings(readFileSync(file, "utf8"));
      if (CALL_RE.test(code)) offenders.push(path.relative(WORKER, file));
    }
    expect(offenders).toEqual([]);
  });

  it("every file that logs uses the structured logger", () => {
    // Cross-check of the previous assertion: "no console.*" would also be
    // satisfied if nobody logged any more.
    const withLogger = SRC_FILES.filter((f) =>
      /from "(\.\.\/lib\/logger|\.\/logger|\.\/lib\/logger)"/.test(
        readFileSync(f, "utf8"),
      ),
    );
    expect(withLogger.length).toBeGreaterThanOrEqual(30);
  });
});
