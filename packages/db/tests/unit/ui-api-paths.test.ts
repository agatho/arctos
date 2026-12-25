// [OP-466] The gate against UI calls to /api/v1 paths that have no route.
// Such a call answers 404 in production; 78 of them were found on
// 2026-10-27, among them `controls/campaigns/:id` for a route that lives
// under `control-test-campaigns/[id]`.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const SCRIPT = path.resolve(
  __dirname,
  "../../../../scripts/audit-ui-api-paths.mjs",
);

interface Miss {
  file: string;
  line: number;
  path: string;
}

let root: string;

function write(rel: string, content: string) {
  const p = path.join(root, rel);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, content);
}

const ROUTE = "export const GET = () => new Response();";
const PAGE = "apps/web/src/app/(dashboard)/x/page.tsx";

function scan(): Miss[] {
  const out = execFileSync(
    process.execPath,
    [SCRIPT, "--json", "--root", root],
    { encoding: "utf8" },
  );
  return (JSON.parse(out) as { misses: Miss[] }).misses;
}

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), "ui-api-paths-"));
  const api = "apps/web/src/app/api/v1";
  write(`${api}/control-test-campaigns/[id]/route.ts`, ROUTE);
  write(`${api}/registrations/[id]/approve/route.ts`, ROUTE);
  write(`${api}/registrations/[id]/reject/route.ts`, ROUTE);
  write(`${api}/budget/[year]/route.ts`, ROUTE);
  write(`${api}/budget/[year]/submit/route.ts`, ROUTE);
  write(`${api}/auth/login/route.ts`, ROUTE);
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("audit-ui-api-paths", () => {
  it("[OP-469] reports a fetch method the route does not export", () => {
    write(
      "apps/web/src/app/api/v1/notes/[id]/route.ts",
      "export const GET = () => new Response();\nexport const PUT = () => new Response();",
    );
    write(
      PAGE,
      [
        'fetch(`/api/v1/notes/${id}`, { method: "PATCH", body: "{}" });',
        'fetch(`/api/v1/notes/${id}`, { method: "PUT" });',
        "fetch(`/api/v1/notes/${id}`);",
        'fetch(`/api/v1/notes/${id}`, { method: isNew ? "POST" : "PUT" });',
      ].join("\n"),
    );
    const misses = scan();
    expect(misses).toEqual([
      expect.objectContaining({ path: "PATCH /api/v1/notes/:param", line: 1 }),
    ]);
  });

  it("reports a path that has no route", () => {
    write(PAGE, "fetch(`/api/v1/controls/campaigns/${id}`);");
    const misses = scan();
    expect(misses).toHaveLength(1);
    expect(misses[0]).toMatchObject({
      file: PAGE,
      line: 1,
      path: "/api/v1/controls/campaigns/:param",
    });
  });

  it("matches an interpolated id against a [id] route", () => {
    write(
      PAGE,
      "fetch(`/api/v1/control-test-campaigns/${id}`);\nfetch(`/api/v1/control-test-campaigns/${id}?x=1`);",
    );
    expect(scan()).toHaveLength(0);
  });

  it("matches a dynamic action next to literal sibling routes", () => {
    write(
      PAGE,
      "fetch(`/api/v1/registrations/${id}/${action}`);\nfetch(`/api/v1/budget/${year}/${action}`);",
    );
    expect(scan()).toHaveLength(0);
  });

  it("does not let a word satisfy a [year] or a UUID-validated parameter", () => {
    // /budget/costs reached budget/[year] and was answered "Invalid year".
    write(
      "apps/web/src/app/api/v1/widgets/[id]/route.ts",
      "requireUuidParam(id);\nexport const GET = () => new Response();",
    );
    write(
      PAGE,
      "fetch(`/api/v1/budget/costs`);\nfetch(`/api/v1/budget/2026`);\nfetch(`/api/v1/widgets/types`);\nfetch(`/api/v1/widgets/${id}`);",
    );
    expect(scan().map((m) => m.path)).toEqual([
      "/api/v1/budget/costs",
      "/api/v1/widgets/types",
    ]);
  });

  it("does not let a literal taken as a parameter open the action rule", () => {
    // `report` fits `budget/[year]`, but `budget/report/${year}` is not
    // `budget/<year>/<action>`.
    write(PAGE, "fetch(`/api/v1/budget/report/${year}`);");
    expect(scan().map((m) => m.path)).toEqual(["/api/v1/budget/report/:param"]);
  });

  it("ignores placeholders, prefixes, comments and prefix-matching files", () => {
    write(
      PAGE,
      [
        'const doc = "/api/v1/...";',
        'const doc2 = "/api/v1/…";',
        'if (path.startsWith("/api/v1/nothing/")) {}',
        "// fetch(`/api/v1/gone/${id}`)",
      ].join("\n"),
    );
    write(
      "apps/web/src/lib/external-audit-access.ts",
      'const ok = under("/api/v1/audit-mgmt");',
    );
    expect(scan()).toHaveLength(0);
  });

  it("fails when the count exceeds --max", () => {
    write(PAGE, 'fetch("/api/v1/nothing-here");');
    expect(() =>
      execFileSync(process.execPath, [SCRIPT, "--root", root, "--max", "0"], {
        encoding: "utf8",
        stdio: "pipe",
      }),
    ).toThrow();
    const out = execFileSync(
      process.execPath,
      [SCRIPT, "--root", root, "--max", "1"],
      { encoding: "utf8" },
    );
    expect(out).toContain(
      "[audit-ui-api-paths] 1 UI reference(s) to /api/v1 paths without a route or with a method the route lacks (budget 1)",
    );
  });
});
