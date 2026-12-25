// [OP-531] The gate against UI links to pages that do not exist
// (scripts/audit-ui-page-links.mjs, OP-520). It missed
// `/eam/applications/${app.element?.id ?? app.id}`: the link pattern ended
// at the first whitespace, and the expression inside `${...}` holds some,
// so the link was never read and its missing page never reported.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const SCRIPT = path.resolve(
  __dirname,
  "../../../../scripts/audit-ui-page-links.mjs",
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

const PAGE = "export default function Page() { return null; }";
const LINKS = "apps/web/src/components/links.tsx";

function scan(links: string): Miss[] {
  write(LINKS, links);
  const out = execFileSync(
    process.execPath,
    [SCRIPT, "--json", "--root", root],
    { encoding: "utf8" },
  );
  return (JSON.parse(out) as { misses: Miss[] }).misses;
}

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), "ui-page-links-"));
  write("apps/web/src/app/(dashboard)/eam/applications/page.tsx", PAGE);
  write("apps/web/src/app/(dashboard)/risks/[id]/page.tsx", PAGE);
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("audit-ui-page-links", () => {
  it("reads a template link whose expression contains whitespace", () => {
    const misses = scan(
      "const a = <Link href={`/eam/applications/${app.element?.id ?? app.id}`} />;",
    );
    expect(misses.map((m) => m.path)).toEqual([
      "/eam/applications/${app.element?.id ?? app.id}",
    ]);
  });

  it("matches such a link once the parameter page exists", () => {
    write("apps/web/src/app/(dashboard)/eam/applications/[id]/page.tsx", PAGE);
    try {
      expect(
        scan(
          "const a = <Link href={`/eam/applications/${app.element?.id ?? app.id}`} />;",
        ),
      ).toEqual([]);
    } finally {
      rmSync(
        path.join(root, "apps/web/src/app/(dashboard)/eam/applications/[id]"),
        { recursive: true, force: true },
      );
    }
  });

  it("still reads quoted and simple template links, and router.push", () => {
    const misses = scan(
      [
        'const a = <Link href="/missing/page" />;',
        "const b = <Link href={`/risks/${id}`} />;",
        "router.push(`/risks/${id}/nowhere`);",
        "const c = { href: '/eam/applications' };",
      ].join("\n"),
    );
    expect(misses.map((m) => m.path)).toEqual([
      "/missing/page",
      "/risks/${id}/nowhere",
    ]);
  });
});
