// [OP-465] No route file may be excluded from the Docker build context.
//
// `.dockerignore` excluded `**/tests/` to keep test suites out of the image,
// and with them the API folder `app/api/v1/controls/[id]/tests`: the route
// existed in the repository, every unit test passed, and in production the
// control detail page got a 404 for its test list. Found by a detail-endpoint
// sweep of the test server on 2026-10-27.
//
// The test applies the .dockerignore rules the way Docker does (in order,
// the last matching rule wins, `!` re-includes) to every route.ts and page.tsx
// under apps/web/src/app.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const REPO = path.resolve(__dirname, "../../../../..");
const APP = path.join(REPO, "apps/web/src/app");

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "route.ts" || e.name === "page.tsx") out.push(p);
  }
  return out;
}

/** A .dockerignore pattern as a regular expression over a relative path. */
function toRegExp(pattern: string): RegExp {
  const p = pattern.replace(/^\/+/, "").replace(/\/+$/, "");
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const ch = p[i]!;
    if (ch === "*" && p[i + 1] === "*") {
      re += ".*";
      i++;
      if (p[i + 1] === "/") i++;
    } else if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else re += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  // A pattern also excludes everything below a matching directory.
  return new RegExp(`^${re}(/.*)?$`);
}

const rules = readFileSync(path.join(REPO, ".dockerignore"), "utf8")
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => ({
    negate: l.startsWith("!"),
    re: toRegExp(l.startsWith("!") ? l.slice(1) : l),
  }));

function excluded(rel: string): boolean {
  let out = false;
  for (const r of rules) if (r.re.test(rel)) out = !r.negate;
  return out;
}

describe("[OP-465] .dockerignore and app routes", () => {
  it("keeps every route.ts and page.tsx in the build context", () => {
    const files = walk(APP).map((f) =>
      path.relative(REPO, f).split(path.sep).join("/"),
    );
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter(excluded)).toEqual([]);
  });

  it("still excludes test suites", () => {
    expect(excluded("packages/db/tests/unit/x.test.ts")).toBe(true);
    expect(excluded("apps/web/src/__tests__/lib/x.test.ts")).toBe(true);
  });
});
