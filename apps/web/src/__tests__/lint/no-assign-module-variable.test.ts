// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-078]
//
// Six routes under `src/app/api/v1/**` declared a local
// `const module = searchParams.get("module")`. That is the application's
// module key ("risk", "isms", …) and has nothing to do with the CommonJS
// `module` — which is exactly the problem: the binding shadows it. Next.js
// reports this via `@next/next/no-assign-module-variable`; the rule was
// switched off for `src/app/api/v1/**` because at the time of WP12 the routes
// belonged to a different package.
//
// Why this needs a gate and not just a rename: the exception was
// an open door for 1,355 route files, not for six lines. A
// test that only checks the six names would overlook the seventh. Hence two
// independent assurances:
//
//   1. ESLint itself — the effective configuration of a file from the
//      former exception area has the rule back on "error". That is
//      a statement about the RESOLUTION of the flat config, not about its
//      text: a later block that switches the rule off again is caught
//      here, a reformatted comment is not.
//   2. The tree — no route file declares a binding named `module`.
//      This also covers the files that a future `ignores` would take out
//      of ESLint's field of view.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";

const WEB = path.join(__dirname, "../../..");
const API_ROOT = path.join(WEB, "src/app/api");
const RULE = "@next/next/no-assign-module-variable";

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = path.join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(entry)) out.push(p);
  }
  return out;
}

const ROUTE_FILES = walk(API_ROOT);

describe("OP-078 — `module` stays the CommonJS binding", () => {
  it("found route files at all (otherwise the rest checks nothing)", () => {
    expect(ROUTE_FILES.length).toBeGreaterThan(500);
  });

  it("ESLint runs the rule as an error again in the former exception area", async () => {
    const eslint = new ESLint({ cwd: WEB });
    // A file from exactly the area the exception applied to.
    const probe = path.join(WEB, "src/app/api/v1/catalogs/route.ts");
    const config = (await eslint.calculateConfigForFile(probe)) as {
      rules?: Record<string, unknown>;
    };
    const severity = Array.isArray(config.rules?.[RULE])
      ? (config.rules[RULE] as unknown[])[0]
      : config.rules?.[RULE];
    // ESLint normalises to the number: 0 = off, 1 = warn, 2 = error.
    expect(severity).not.toBe(0);
    expect(severity).not.toBe("off");
    expect(severity).toBeTruthy();
  });

  it("no route file declares a binding named `module`", () => {
    const offenders: string[] = [];
    for (const file of ROUTE_FILES) {
      const src = readFileSync(file, "utf8");
      src.split("\n").forEach((line, i) => {
        // Declaration, not use: `pluginHook.module` or
        // `searchParams.get("module")` are harmless.
        if (/\b(?:const|let|var)\s+module\b/.test(line)) {
          offenders.push(`${path.relative(WEB, file)}:${i + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
