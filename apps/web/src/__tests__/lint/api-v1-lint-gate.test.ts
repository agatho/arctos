// [ARCTOS-FULL-2026-08-31 / Wave 4b · Strand 3 — OP-076, OP-077, OP-152]
//
// `apps/web/eslint.config.mjs` had its own configuration object for
// `src/app/api/v1/**` that switched off two rules, and the `no-console`
// rule left this directory out. Measured on 2026-09-03, before this
// wave:
//
//   @typescript-eslint/no-unused-vars   500
//   @typescript-eslint/no-explicit-any  128
//   no-console                           53
//
// All three are at 0, the exceptions are gone. Without a gate this does not
// hold: the next copy template brings back the next `as any[]` and the
// next `console.error(err)`, and because `apps/web` is the only
// workspace WITHOUT a lint ratchet (OP-173), nobody would count it.
//
// The test therefore makes two independent statements, like the gate in
// `apps/worker/tests/lib/no-console-gate.test.ts`:
//
//   1. **About the resolved configuration** — what ESLint actually switches on
//      for a route file. That is a statement about the
//      RESOLUTION of the flat config, not about its text; a later
//      block that switches the rule off again is caught here.
//      For `no-console` it is additionally checked that NO `allow` list is
//      inherited: flat config inherits rule OPTIONS when a later
//      block only sets the severity — exactly how the ratchet in
//      Wave 4b-2 missed things (23 counted findings for 88 calls).
//
//   2. **About the tree** — no `console.*` CALL under `api/v1`. This
//      also covers what a future `ignores` would hide from ESLint's
//      view.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";

const WEB = path.join(__dirname, "../../..");
const API_V1 = path.join(WEB, "src/app/api/v1");

// `cwd` is DELIBERATELY `apps/web` and not the root: the root configuration
// explicitly excludes `apps/web/**` ("own, stricter rule set"),
// and `calculateConfigForFile` returns `undefined` for an excluded file.
// What is checked is therefore exactly the configuration that really applies
// to these files: `apps/web/eslint.config.mjs`.

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = path.join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(entry)) out.push(p);
  }
  return out;
}

const FILES = walk(API_V1);

/** Calls, not mentions: comments and strings do not count. */
const CONSOLE_CALL_RE =
  /(^|[^.\w$])console\s*\.\s*(log|warn|error|info|debug|trace|table|dir|group|groupEnd|time|timeEnd|assert|count)\s*\(/;

// [OP-257] The alternation was ambiguous: the catch-all class also matched
// the dollar sign and the curly braces, so an
// interpolation could be swallowed either by its own branch or character by
// character. Exactly this overlap makes the expression exponential on a never
// closed template — measured: a backtick followed by
// 26 empty interpolations took 971 ms, with each four more
// sixteen times as long; after the change 0 ms. The dollar sign is now out of
// the catch-all class and has its own branches, so that no two branches
// can match the same character. The output is unchanged on all 1,522
// checked files (re-measured).
function stripCommentsAndStrings(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1 ")
    .replace(/`(?:\\.|\$\{[^}]*\}|\$(?!\{)|[^`\\$])*`/g, '""')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, '""');
}

async function rulesFor(file: string): Promise<Record<string, unknown>> {
  const eslint = new ESLint({ cwd: WEB });
  const config = (await eslint.calculateConfigForFile(file)) as {
    rules?: Record<string, unknown>;
  };
  return config.rules ?? {};
}

/** ESLint normalises the severity to the number: 0 = off, 1 = warn, 2 = error. */
function severityOf(entry: unknown): unknown {
  return Array.isArray(entry) ? entry[0] : entry;
}

// An ordinary route file as a probe — no special form, no `_lib`.
const PROBE = path.join(API_V1, "processes/audit-pack/route.ts");

describe("Wave 4b/3 — the gate over apps/web/src/app/api/v1", () => {
  it("found route files at all (otherwise the rest checks nothing)", () => {
    expect(FILES.length).toBeGreaterThan(1000);
  });

  it("no-unused-vars is an error here (exception OP-077 removed)", async () => {
    const rules = await rulesFor(PROBE);
    expect(severityOf(rules["@typescript-eslint/no-unused-vars"])).toBe(2);
  });

  it("no-explicit-any is an error here (exception OP-076 removed)", async () => {
    const rules = await rulesFor(PROBE);
    expect(severityOf(rules["@typescript-eslint/no-explicit-any"])).toBe(2);
  });

  it("no-console is an error here, without an allow list (OP-152)", async () => {
    const rules = await rulesFor(PROBE);
    const entry = rules["no-console"];
    expect(severityOf(entry)).toBe(2);
    // Flat config inherits rule OPTIONS. An `allow` list from an
    // earlier block would let through exactly the levels at which one
    // logs an error object — the form that OP-152 is about.
    const options = Array.isArray(entry) ? entry.slice(1) : [];
    expect(JSON.stringify(options)).not.toContain("allow");
  });

  it("the exception for test code remains", async () => {
    // A gate that drags the test bench along gets bypassed instead of obeyed:
    // in mocks and fixtures `any` is the honest form.
    const rules = await rulesFor(
      path.join(__dirname, "api-v1-lint-gate.test.ts"),
    );
    expect(severityOf(rules["@typescript-eslint/no-explicit-any"])).toBe(0);
  });

  it("no route file calls console.*", () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const code = stripCommentsAndStrings(readFileSync(file, "utf8"));
      if (CONSOLE_CALL_RE.test(code)) offenders.push(path.relative(WEB, file));
    }
    expect(offenders).toEqual([]);
  });

  it("no route file writes `any`", () => {
    // Cross-check of the configuration statement above: the rule could be
    // armed and the existing code still be in place if an
    // `eslint-disable` is hanging somewhere. Checked line by line, comments and
    // strings removed.
    const ANY_RE = /(^|[^.\w$])any(?![\w$])/;
    const offenders: string[] = [];
    for (const file of FILES) {
      const code = stripCommentsAndStrings(readFileSync(file, "utf8"));
      code.split("\n").forEach((line, i) => {
        // `as any`, `: any`, `<any>`, `any[]` — all type positions.
        if (/\b(as|:|<)\s*any\b|\bany\[\]/.test(line) && ANY_RE.test(line)) {
          offenders.push(`${path.relative(WEB, file)}:${i + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  it("no `eslint-disable` for the three rules under api/v1", () => {
    // The simplest way to bypass a gate is the line next to it.
    const offenders: string[] = [];
    for (const file of FILES) {
      const src = readFileSync(file, "utf8");
      if (
        /eslint-disable[^\n]*(no-console|no-explicit-any|no-unused-vars)/.test(
          src,
        )
      ) {
        offenders.push(path.relative(WEB, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
