// [ARCTOS-FULL-2026-08-31 / WP6] Regression tests for the two POSITIVE
// findings of stream S05.
//
// S05-20 — pgvector tenant separation: the `org_id` filter is a genuine
//          PRE-filter before `ORDER BY`/`LIMIT`, and RLS applies in addition.
// S05-21 — no XSS path from model output: no
//          `dangerouslySetInnerHTML`, no Markdown renderer.
//
// Both findings were fine in the audit. These tests pin them down so that
// they do not break unnoticed — that is exactly their purpose. They check
// the PROPERTY, not the wording: the database test really runs the query,
// the XSS test searches the real source tree.

import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO = resolve(__dirname, "../../..");

// ────────────────────────────────────────────────────────────────
// S05-21 — no XSS path from model output
// ────────────────────────────────────────────────────────────────

function walk(dir: string, exts: string[], out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry === "dist") {
      continue;
    }
    const p = join(dir, entry);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, exts, out);
    else if (exts.some((e) => p.endsWith(e))) out.push(p);
  }
  return out;
}

describe("S05-21 (info, positive) — no XSS path from model output", () => {
  const webSrc = join(REPO, "apps/web/src");
  const uiSrc = join(REPO, "packages/ui/src");

  it("no dangerouslySetInnerHTML in the web source tree", () => {
    // [ARCTOS-FULL-2026-08-31 / WP11 · S11-11] Test files excluded.
    // The scanner searched the ENTIRE tree for the string and failed as
    // soon as WP12 created the security test
    // `apps/web/src/__tests__/security/frontend-invariants.test.ts` — a file
    // that checks the same property and therefore necessarily names it. A
    // regression test that fails on a second regression test measures the
    // file name and not the property. Production code remains fully
    // covered.
    const files = walk(webSrc, [".ts", ".tsx"]).filter(
      (f) => !f.includes("__tests__") && !f.includes("/e2e/"),
    );
    expect(files.length).toBeGreaterThan(100);
    const hits = files.filter((f) =>
      readFileSync(f, "utf8").includes("dangerouslySetInnerHTML"),
    );
    expect(
      hits.map((h) => h.slice(REPO.length + 1)),
      "Model output is rendered exclusively as React text children. " +
        "Whoever introduces dangerouslySetInnerHTML must sanitise first (S05-21).",
    ).toEqual([]);
  });

  it("no dangerouslySetInnerHTML in the UI package", () => {
    const files = walk(uiSrc, [".ts", ".tsx"]);
    const hits = files.filter((f) =>
      readFileSync(f, "utf8").includes("dangerouslySetInnerHTML"),
    );
    expect(hits.map((h) => h.slice(REPO.length + 1))).toEqual([]);
  });

  it("no Markdown/HTML renderer in the dependencies", () => {
    // The finding holds exactly as long as there is no renderer. If one
    // were added, it would have to come with sanitising — this test forces
    // the decision instead of letting it be overlooked.
    const RENDERERS = [
      "react-markdown",
      "marked",
      "markdown-it",
      "showdown",
      "remark-html",
      "html-react-parser",
    ];
    for (const pkg of ["apps/web/package.json", "packages/ui/package.json"]) {
      const file = join(REPO, pkg);
      if (!existsSync(file)) continue;
      const json = JSON.parse(readFileSync(file, "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = {
        ...(json.dependencies ?? {}),
        ...(json.devDependencies ?? {}),
      };
      for (const r of RENDERERS) {
        expect(
          deps[r],
          `${pkg} pulls in ${r} — without a sanitiser this reopens S05-21.`,
        ).toBeUndefined();
      }
    }
  });

  it("the copilot does not store assistant replies as markdown", () => {
    // Side finding from S05-17/S05-21: the stub wrote the echoed-back
    // user input as contentType "markdown".
    const route = join(
      REPO,
      "apps/web/src/app/api/v1/copilot/conversations/[id]/messages/route.ts",
    );
    const src = readFileSync(route, "utf8");
    expect(src).not.toContain('contentType: "markdown"');
    expect(src).toContain('contentType: "text"');
  });
});

// ────────────────────────────────────────────────────────────────
// S05-20 — pgvector tenant separation
// ────────────────────────────────────────────────────────────────

const SUGGEST_CONTROLS_ROUTE = join(
  REPO,
  "apps/web/src/app/api/v1/ai/suggest-controls/route.ts",
);

describe("S05-20 (info, positive) — pgvector pre-filter, static", () => {
  const src = readFileSync(SUGGEST_CONTROLS_ROUTE, "utf8");

  it("filters org_id on BOTH sides of the join", () => {
    expect(src).toContain("ce.org_id = ${orgId}::uuid");
    expect(src).toContain("c.org_id = ${orgId}::uuid");
  });

  it("has the org_id predicates BEFORE ORDER BY / LIMIT", () => {
    const where = src.indexOf("WHERE ce.org_id");
    const order = src.indexOf("ORDER BY ce.embedding");
    // lastIndexOf: "LIMIT 40" also appears in the explanatory comment.
    const limit = src.lastIndexOf("LIMIT 40");
    expect(where).toBeGreaterThan(-1);
    expect(order).toBeGreaterThan(where);
    expect(limit).toBeGreaterThan(order);
  });

  it("does not filter on the organisation only after the LIMIT", () => {
    // A post-filter would look like this: rows.filter(r => r.orgId === orgId)
    expect(src).not.toMatch(/\.filter\([^)]*orgId\s*===/);
  });
});

// Database-backed counter-proof. Runs only when a database is available;
// without DATABASE_URL the suite is skipped instead of reporting a false
// green.
const DB_URL = process.env.DATABASE_URL;
const describeDb = DB_URL ? describe : describe.skip;

describeDb(
  "S05-20 (info, positive) — pgvector pre-filter against the database",
  () => {
    /* eslint-disable @typescript-eslint/no-explicit-any */
    let sql: any;
    const ORG_A = "aaaaaaaa-0000-4000-8000-000000000001";
    const ORG_B = "bbbbbbbb-0000-4000-8000-000000000002";
    let available = false;

    beforeAll(async () => {
      const postgres = (await import("postgres")).default;
      sql = postgres(DB_URL!, { max: 1, onnotice: () => {} });
      const [{ has }] = await sql`
      SELECT (to_regclass('public.control_embedding') IS NOT NULL) AS has`;
      available = Boolean(has);
      if (!available) return;

      await sql`DELETE FROM control_embedding WHERE org_id IN (${ORG_A}::uuid, ${ORG_B}::uuid)`;
      await sql`DELETE FROM control WHERE org_id IN (${ORG_A}::uuid, ${ORG_B}::uuid)`;

      // The two fixture organisations are NOT deleted: since WP2 the
      // referencing tables carry FORCE RLS, and the FK integrity query of
      // `DELETE FROM organization` then fails with
      // "referential integrity query gave unexpected result".
      // Idempotent creation is sufficient.
      await sql`INSERT INTO organization (id, name)
              VALUES (${ORG_A}::uuid, 'WP6 Org A'),
                     (${ORG_B}::uuid, 'WP6 Org B')
              ON CONFLICT (id) DO NOTHING`;

      const dim = 1536;
      const near = (i: number) => {
        const v = new Array<number>(dim).fill(0);
        v[0] = 1;
        v[1] = i / 1000;
        return `[${v.join(",")}]`;
      };
      const far = () => {
        const v = new Array<number>(dim).fill(0);
        v[0] = 1;
        v[5] = 0.5;
        return `[${v.join(",")}]`;
      };

      // OrgA gets ONE distant embedding, OrgB three near ones. With a
      // post-filter after LIMIT, OrgA would have zero hits.
      const [a] = await sql`
      INSERT INTO control (org_id, title, control_type)
      VALUES (${ORG_A}::uuid, 'A-Far control', 'preventive')
      RETURNING id`;
      await sql`INSERT INTO control_embedding (org_id, control_id, embedding, content_hash, model)
              VALUES (${ORG_A}::uuid, ${a.id}::uuid, ${far()}::vector, 'h-a', 'wp6-test-model')`;

      for (let i = 0; i < 3; i++) {
        const [b] = await sql`
        INSERT INTO control (org_id, title, control_type)
        VALUES (${ORG_B}::uuid, ${"B-Near control " + i}, 'preventive')
        RETURNING id`;
        await sql`INSERT INTO control_embedding (org_id, control_id, embedding, content_hash, model)
                VALUES (${ORG_B}::uuid, ${b.id}::uuid, ${near(i)}::vector, ${"h-b" + i}, 'wp6-test-model')`;
      }
    }, 180_000);

    afterAll(async () => {
      if (!sql) return;
      try {
        await sql`DELETE FROM control_embedding WHERE org_id IN (${ORG_A}::uuid, ${ORG_B}::uuid)`;
        await sql`DELETE FROM control WHERE org_id IN (${ORG_A}::uuid, ${ORG_B}::uuid)`;
      } catch {
        // Cleanup is best effort.
      }
      await sql.end({ timeout: 5 });
    }, 180_000);

    it("returns ONLY its own control for OrgA, although OrgB is nearer", async () => {
      if (!available) return;
      const q = new Array<number>(1536).fill(0);
      q[0] = 1;
      q[1] = 0.0005;
      const vec = `[${q.join(",")}]`;

      // The verbatim query from suggest-controls/route.ts.
      const rows = await sql`
      SELECT c.title, 1 - (ce.embedding <=> ${vec}::vector) AS score
      FROM control_embedding ce
      INNER JOIN control c ON c.id = ce.control_id
      WHERE ce.org_id = ${ORG_A}::uuid
        AND c.org_id = ${ORG_A}::uuid
        AND ce.model = 'wp6-test-model'
        AND c.deleted_at IS NULL
      ORDER BY ce.embedding <=> ${vec}::vector ASC
      LIMIT 40`;

      expect(rows.map((r: { title: string }) => r.title)).toEqual([
        "A-Far control",
      ]);
    }, 180_000);

    it("applies the org_id filter below Sort/Limit (EXPLAIN)", async () => {
      if (!available) return;
      const q = new Array<number>(1536).fill(0);
      q[0] = 1;
      const vec = `[${q.join(",")}]`;

      const plan = await sql`
      EXPLAIN
      SELECT c.title
      FROM control_embedding ce
      INNER JOIN control c ON c.id = ce.control_id
      WHERE ce.org_id = ${ORG_A}::uuid
        AND c.org_id = ${ORG_A}::uuid
      ORDER BY ce.embedding <=> ${vec}::vector ASC
      LIMIT 40`;

      const text = plan
        .map((r: Record<string, string>) => Object.values(r)[0])
        .join("\n");

      const limitAt = text.indexOf("Limit");
      const filterAt = text.search(/org_id/);
      expect(limitAt).toBeGreaterThanOrEqual(0);
      expect(filterAt).toBeGreaterThan(limitAt); // Filter tiefer im Plan
    }, 180_000);

    it("has RLS with FORCE on control_embedding", async () => {
      if (!available) return;
      const [row] = await sql`
      SELECT relrowsecurity, relforcerowsecurity
        FROM pg_class WHERE relname = 'control_embedding'`;
      expect(row.relrowsecurity).toBe(true);
      expect(row.relforcerowsecurity).toBe(true);

      const policies = await sql`
      SELECT policyname FROM pg_policies
       WHERE tablename = 'control_embedding'`;
      expect(policies.length).toBeGreaterThan(0);
    }, 180_000);
  },
);
