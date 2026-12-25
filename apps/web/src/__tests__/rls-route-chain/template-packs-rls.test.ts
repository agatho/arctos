// [OP-404] Real route-chain test for GET /api/v1/template-packs and
// POST /api/v1/template-packs/[id]/apply under the runtime role grc_app.
//
// THE DEFECT. Every pack showed a stored item count (ISO 27001: 93) without
// a single item behind it; applying queued a job that could only fail.
//
// WHAT THIS TEST PROVES: the count is the requirement level of the pack's
// catalog, a pack without a catalog is marked unavailable and refused, a
// pack with content is queued with that many items.
//
// Runs under APP_DATABASE_URL (grc_app, RLS live) like the other files in
// this directory — see vitest.rls.config.ts.
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
  vi,
} from "vitest";
import postgres from "postgres";

import {
  db,
  requestClient,
  requestDbStorage,
  baseDb,
  type RequestDbStore,
  templatePackEntries,
} from "@grc/db";

const h = vi.hoisted(() => ({
  sessionUserId: "",
  sessionEmail: "" as string | null,
  sessionName: "" as string | null,
  currentOrgId: "" as string | null,
  roles: [] as Array<{ orgId: string; role: string }>,
  afterCbs: [] as Array<() => unknown | Promise<unknown>>,
}));

vi.mock("@/auth", () => ({
  auth: async () =>
    h.sessionUserId
      ? {
          user: {
            id: h.sessionUserId,
            email: h.sessionEmail,
            name: h.sessionName,
            roles: h.roles,
          },
        }
      : null,
}));

vi.mock("@grc/auth/context", () => ({
  getCurrentOrgId: async () => h.currentOrgId || null,
}));

vi.mock("next/server", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      h.afterCbs.push(fn);
    },
  };
});

const SU_URL = process.env.DATABASE_URL!; // [OP-170] no fallback: setup-require-roles.ts enforces it
const suClient = postgres(SU_URL, { max: 1 });

const suffix = Date.now();
let orgId = "";
let userId = "";

function makeBaseStore(): RequestDbStore {
  return { db: baseDb, reserved: null, orgId: "", userId: "", released: true };
}

async function drainAfterCallbacks(): Promise<void> {
  const cbs = h.afterCbs.splice(0);
  for (const cb of cbs) {
    try {
      await cb();
    } catch {
      /* ignore */
    }
  }
}

const ISO_CATALOG = "c0000000-0000-0000-0000-270010000006";
let expected = 0;
const packIds: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function call(route: "list" | "apply", id?: string) {
  const mod = (route === "list"
    ? await import("@/app/api/v1/template-packs/route")
    : await import("@/app/api/v1/template-packs/[id]/apply/route")) as unknown as Record<
    string,
    Handler
  >;
  const req = new Request("http://localhost/api/v1/template-packs", {
    method: route === "list" ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body:
      route === "list"
        ? undefined
        : JSON.stringify({ packId: id, options: {} }),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    route === "list"
      ? mod.GET!(req)
      : mod.POST!(req, { params: Promise.resolve({ id: id! }) }),
  )) as Response;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-404 template packs offer only what a catalog backs", () => {
  beforeAll(async () => {
    await suClient.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO grc_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
      -- Same restore as the other files in this directory: the blanket GRANT
      -- above would otherwise permanently lift the deny-all on the Auth.js
      -- token tables (0392) and the materialized views (0393).
      REVOKE ALL ON public.session, public.account, public.verification_token
        FROM grc_app;
      DO $revoke_mv$ DECLARE r record; BEGIN
        FOR r IN SELECT c.relname FROM pg_class c
                   JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relkind = 'm' LOOP
          EXECUTE format('REVOKE ALL ON public.%I FROM grc_app', r.relname);
        END LOOP;
      END $revoke_mv$;
    `);
    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP404 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op404-${suffix}@test.dev', 'OP404 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin')`);

    // A database without the catalog seeds gets a small outline. Fixed ids
    // and the same rows as the worker test (import-job-processor.db.test.ts),
    // never deleted: two suites on one database must not pull it from each
    // other.
    const [{ n }] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM catalog_entry WHERE catalog_id = '${ISO_CATALOG}'`,
    );
    if (n === 0 || n === 5) {
      await suClient.unsafe(`
        INSERT INTO catalog (id, name, catalog_type, scope, source)
        VALUES ('c0000000-0000-0000-0000-270010000006', 'ISO/IEC 27001:2022 Annex A', 'control', 'platform', 'test')
        ON CONFLICT (id) DO NOTHING;
        INSERT INTO catalog_entry (id, catalog_id, code, name, level, sort_order, status) VALUES
          ('c0000000-0404-4000-8000-000000000001', 'c0000000-0000-0000-0000-270010000006', 'A.5', 'Organizational controls', 0, 500, 'active'),
          ('c0000000-0404-4000-8000-000000000002', 'c0000000-0000-0000-0000-270010000006', 'A.5.1', 'Policies for information security', 1, 501, 'active'),
          ('c0000000-0404-4000-8000-000000000003', 'c0000000-0000-0000-0000-270010000006', 'A.5.2', 'Information security roles', 1, 502, 'active'),
          ('c0000000-0404-4000-8000-000000000004', 'c0000000-0000-0000-0000-270010000006', 'A.6', 'People controls', 0, 600, 'active'),
          ('c0000000-0404-4000-8000-000000000005', 'c0000000-0000-0000-0000-270010000006', 'A.6.1', 'Screening', 1, 601, 'active')
        ON CONFLICT (id) DO NOTHING;`);
    }
    expected = (await templatePackEntries(db, "iso27001")).length;
    for (const key of ["iso27001", "marisk"]) {
      packIds[key] = await one(
        `SELECT id FROM template_pack WHERE key = '${key}'`,
      );
    }

    h.sessionUserId = userId;
    h.sessionEmail = `op404-${suffix}@test.dev`;
    h.sessionName = "OP404 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "import_job",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
      }
      await suClient.unsafe(
        `DELETE FROM role_permission WHERE role_id IN
           (SELECT id FROM custom_role WHERE org_id = '${orgId}')`,
      );
      await suClient.unsafe(
        `DELETE FROM custom_role WHERE org_id = '${orgId}'`,
      );
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${orgId}'`);
    }
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("counts the requirements of the catalog and marks packs without one", async () => {
    const res = await call("list");
    expect(res.status).toBe(200);
    const packs = (
      (await res.json()) as {
        data: Array<{ key: string; itemCount: number; available: boolean }>;
      }
    ).data;
    const iso = packs.find((p) => p.key === "iso27001")!;
    const marisk = packs.find((p) => p.key === "marisk")!;
    expect(expected).toBeGreaterThan(0);
    expect(iso.itemCount).toBe(expected);
    expect(iso.available).toBe(true);
    expect(marisk).toMatchObject({ itemCount: 0, available: false });
  });

  it("refuses a pack without content and queues one with content", async () => {
    expect((await call("apply", packIds.marisk)).status).toBe(422);
    const ok = await call("apply", packIds.iso27001);
    expect(ok.status, await ok.clone().text()).toBe(202);
    expect(
      ((await ok.json()) as { data: { totalItems: number } }).data.totalItems,
    ).toBe(expected);
  });
});
