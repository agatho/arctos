// [OP-529] Every page under a module directory renders behind <ModuleGate>.
//
// A page sweep with several modules switched off found 33 pages that
// rendered their content anyway: their API calls failed with 404 (the
// server-side module guard) and the user saw broken pages instead of the
// module teaser. This test found seven more (RCSA, compliance culture,
// risk-quantification overview). The module directories are derived from the pages that are
// already gated, so a new page next to a gated sibling cannot slip through.
//
// A page counts as gated when it renders <ModuleGate> itself or when an
// ancestor `layout.tsx` does. A pure redirect (a `redirect()` call and no
// JSX) is exempt: it renders nothing and fetches nothing.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP = path.join(__dirname, "../../app");

/**
 * Pages under a module directory that are intentionally not gated, keyed by
 * their path relative to `src/app` (forward slashes), with the reason.
 */
// [OP-367] The only entry was the static /compliance placeholder, which is
// gone; the map stays as the place for a justified exception.
const EXCEPTIONS: Record<string, string> = {};

function pages(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (dir === APP && e.name === "api") continue;
      pages(p, out);
    } else if (e.name === "page.tsx") out.push(p);
  }
  return out;
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const rendersGate = (file: string) =>
  /<ModuleGate[\s>]/.test(stripComments(fs.readFileSync(file, "utf8")));

const rel = (file: string) =>
  path.relative(APP, file).split(path.sep).join("/");

/** First route segment, ignoring route groups such as `(dashboard)`. */
function moduleDir(file: string): string {
  return rel(file)
    .split("/")
    .filter((s) => !/^\(.*\)$/.test(s))[0];
}

function gatedByLayout(file: string): boolean {
  let dir = path.dirname(file);
  while (dir.startsWith(APP) && dir !== APP) {
    const layout = path.join(dir, "layout.tsx");
    if (fs.existsSync(layout) && rendersGate(layout)) return true;
    dir = path.dirname(dir);
  }
  return false;
}

function isPureRedirect(file: string): boolean {
  const src = stripComments(fs.readFileSync(file, "utf8"));
  return (
    /\b(redirect|permanentRedirect)\(/.test(src) && !/<[A-Za-z>]/.test(src)
  );
}

const ALL = pages(APP);
const MODULE_DIRS = new Set(ALL.filter(rendersGate).map(moduleDir));
const ungated = (file: string) =>
  !rendersGate(file) && !gatedByLayout(file) && !isPureRedirect(file);

describe("module gate coverage", () => {
  it("derives the module directories from the gated pages", () => {
    for (const dir of ["ai-act", "control-testing", "dora", "isms", "tax-cms"])
      expect(MODULE_DIRS.has(dir)).toBe(true);
  });

  it("every page under a module directory renders behind ModuleGate", () => {
    const offenders = ALL.filter(
      (f) => MODULE_DIRS.has(moduleDir(f)) && ungated(f),
    )
      .map(rel)
      .filter((r) => !(r in EXCEPTIONS));
    expect(offenders).toEqual([]);
  });

  it("every exception still exists and is still ungated", () => {
    const stale = Object.keys(EXCEPTIONS).filter((r) => {
      const file = path.join(APP, r);
      return !fs.existsSync(file) || !ungated(file);
    });
    expect(stale).toEqual([]);
  });

  it("recognises a pure redirect and a gate in a comment", () => {
    expect(
      isPureRedirect(
        path.join(APP, "(dashboard)/ai-act/annual-report/page.tsx"),
      ),
    ).toBe(true);
    expect(stripComments('// <ModuleGate moduleKey="x">\n')).not.toMatch(
      /<ModuleGate/,
    );
  });
});
