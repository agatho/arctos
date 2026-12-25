// [OP-531] The auditor (third line) reads EAM, and only reads it.
//
// The role matrix (CLAUDE.md, "Role Matrix") gives the auditor read-only
// access across modules. OP-522 opened the change request reads to the
// auditor; the other EAM read routes admitted only admin, risk_manager and
// viewer. This test pins both halves for every handler under
// /api/v1/eam: each GET admits the auditor, no write does. It also pins that
// each GET admits the risk manager, to whom the navigation shows EAM.

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative, sep } from "path";

const EAM_ROOT = join(process.cwd(), "src/app/api/v1/eam");
const MUTATING = ["POST", "PUT", "PATCH", "DELETE"] as const;

/**
 * Admin-only configuration reads: the organisation's AI provider settings
 * and prompt templates. Not even the viewer reads them; they are settings,
 * not architecture data.
 */
const ADMIN_ONLY_READS: Record<string, string> = {
  "ai/config/route.ts": "AI provider configuration (masked key, base URL)",
  "ai/prompts/route.ts": "AI prompt templates of the organisation",
};

/**
 * Writes that touch only the caller's own record, not architecture data:
 * every role that reads EAM may make them (OP-537).
 */
const PERSONAL_WRITES: Record<string, string> = {
  "POST chat/route.ts":
    "question to the assistant, stored in the caller's chat session",
  "PUT homepage/route.ts": "the caller's own EAM homepage layout",
};

function isPersonal(h: { method: string; file: string }): boolean {
  return `${h.method} ${h.file}` in PERSONAL_WRITES;
}

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (entry === "route.ts") acc.push(p);
  }
  return acc;
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

interface Handler {
  file: string;
  method: string;
  /** null: no withAuth call in the handler. */
  roles: string[] | null;
  body: string;
}

const HANDLERS: Handler[] = walk(EAM_ROOT).flatMap((path) => {
  const src = stripComments(readFileSync(path, "utf8"));
  const file = relative(EAM_ROOT, path).split(sep).join("/");
  const starts = [
    ...src.matchAll(
      /export\s+(?:const|async\s+function|function)\s+(GET|POST|PUT|PATCH|DELETE)\b/g,
    ),
  ];
  const own = starts.map((m, i) => ({
    method: m[1]!,
    body: src.slice(m.index, starts[i + 1]?.index ?? src.length),
  }));
  return own.map(({ method, body: ownBody }) => {
    // `export const PUT = POST;` takes the body of the aliased handler.
    const alias = ownBody.match(/^export\s+const\s+\w+\s*=\s*(\w+)\s*;/);
    const body = alias
      ? (own.find((o) => o.method === alias[1])?.body ?? ownBody)
      : ownBody;
    const call = body.match(/withAuth\(([^)]*)\)/);
    const roles = call
      ? [...call[1]!.matchAll(/"([a-z_]+)"/g)].map((r) => r[1]!)
      : null;
    return { file, method, roles, body };
  });
});

describe("OP-531 EAM: the auditor reads, and only reads", () => {
  it("scans the EAM route surface", () => {
    expect(HANDLERS.filter((h) => h.method === "GET").length).toBeGreaterThan(
      60,
    );
    expect(HANDLERS.filter((h) => h.method !== "GET").length).toBeGreaterThan(
      40,
    );
  });

  // The second line (risk_manager) reads EAM as oversight data too: risks
  // of applications, single points of failure, rule violations. Before
  // OP-531 the navigation offered it the EAM pages while 21 of their reads
  // refused it.
  //
  // [OP-537] The ciso (second line, IT and security oversight: applications
  // are ISMS assets) and the process owner (first line: processes run on
  // applications) read the portfolio as well; before OP-537 both got 403 on
  // /eam/applications while the role matrix gives them that view.
  it.each(["auditor", "risk_manager", "ciso", "process_owner"])(
    "every EAM read admits the %s",
    (role) => {
      const offenders = HANDLERS.filter(
        (h) => h.method === "GET" && !ADMIN_ONLY_READS[h.file],
      )
        .filter((h) => {
          if (h.roles === null) return true;
          // A bare withAuth() on a read admits every member of the org.
          if (h.roles.length === 0) return false;
          return !h.roles.includes(role);
        })
        .map((h) => h.file);
      expect(offenders).toEqual([]);
    },
  );

  it("the admin-only reads are named and stay admin-only", () => {
    for (const [file, reason] of Object.entries(ADMIN_ONLY_READS)) {
      expect(reason.length).toBeGreaterThan(10);
      const get = HANDLERS.find((h) => h.file === file && h.method === "GET");
      expect(get, file).toBeDefined();
      expect(get!.roles, file).toEqual(["admin"]);
    }
  });

  it("no EAM write admits the auditor", () => {
    const offenders = HANDLERS.filter(
      (h) =>
        (MUTATING as readonly string[]).includes(h.method) && !isPersonal(h),
    )
      .filter((h) => {
        // Method stubs that only answer 405.
        if (h.roles === null) return !/methodNotAllowed/.test(h.body);
        // A bare withAuth() on a write falls back to the default mutating
        // roles, which include the auditor.
        if (h.roles.length === 0) return true;
        return h.roles.includes("auditor");
      })
      .map((h) => `${h.method} ${h.file}`);
    expect(offenders).toEqual([]);
  });

  // [OP-537] Reading EAM gives the ciso no write. The process owner keeps the
  // one write it had before: placing applications in BPMN diagrams.
  it("no EAM write admits the ciso", () => {
    const offenders = HANDLERS.filter(
      (h) =>
        (MUTATING as readonly string[]).includes(h.method) &&
        !isPersonal(h) &&
        (h.roles?.includes("ciso") ?? false),
    ).map((h) => `${h.method} ${h.file}`);
    expect(offenders).toEqual([]);
  });

  it("the process owner writes only BPMN placements", () => {
    const writes = HANDLERS.filter(
      (h) =>
        (MUTATING as readonly string[]).includes(h.method) &&
        !isPersonal(h) &&
        (h.roles?.includes("process_owner") ?? false),
    )
      .map((h) => `${h.method} ${h.file}`)
      .sort();
    expect(writes).toEqual([
      "DELETE bpmn-placements/route.ts",
      "POST bpmn-placements/route.ts",
    ]);
  });

  it.each(Object.entries(PERSONAL_WRITES))(
    "the personal write %s admits every EAM reader",
    (key, reason) => {
      expect(reason.length).toBeGreaterThan(10);
      const h = HANDLERS.find((x) => `${x.method} ${x.file}` === key);
      expect(h, key).toBeDefined();
      for (const role of [
        "admin",
        "risk_manager",
        "ciso",
        "process_owner",
        "auditor",
        "viewer",
      ]) {
        expect(h!.roles, `${key} ${role}`).toContain(role);
      }
    },
  );

  it("the EAM navigation entries list the auditor", async () => {
    const { NAV_GROUPS, NAV_GROUPS_CONDENSED, navItems } =
      await import("@/components/layout/nav-config");
    const eam = [
      ...NAV_GROUPS.flatMap((g) => g.items),
      ...NAV_GROUPS_CONDENSED.flatMap((g) => g.items),
      ...navItems,
    ].filter((i) => i.href === "/eam" || i.href.startsWith("/eam/"));
    expect(eam.length).toBeGreaterThan(5);
    for (const entry of eam) {
      expect(entry.roles, entry.href).toContain("auditor");
      // [OP-537]
      expect(entry.roles, entry.href).toContain("ciso");
      expect(entry.roles, entry.href).toContain("process_owner");
    }
  });
});
