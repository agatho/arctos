// [OP-392] Real route-chain test for GET /api/v1/eam/diagrams/it-components
// under the non-superuser runtime role grc_app.
//
// THE DEFECT. The tree followed "composes" relationships without a visited
// set: a cycle recursed until the stack overflowed, and an element outside
// the technology layer appeared as a child named "Unknown".
//
// WHAT THIS TEST PROVES: the tree nests technology elements only and shows
// a cycle once, marked, instead of failing.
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

const ids: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

interface TreeNode {
  name: string;
  cycle?: boolean;
  children: TreeNode[];
}

async function tree(): Promise<TreeNode[]> {
  const mod =
    (await import("@/app/api/v1/eam/diagrams/it-components/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request("http://localhost/api/v1/eam/diagrams/it-components");
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET!(req),
  )) as Response;
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { data: TreeNode[] }).data;
}

function shape(n: TreeNode): unknown {
  return n.cycle
    ? `${n.name} (cycle)`
    : n.children.length
      ? { [n.name]: n.children.map(shape) }
      : n.name;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-392 IT component diagram survives cycles", () => {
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

    await suClient.unsafe(`
      INSERT INTO module_definition (module_key, display_name_de, display_name_en, nav_order)
      VALUES ('eam', 'EAM', 'EAM', 14) ON CONFLICT DO NOTHING`);

    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP392 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op392-${suffix}@test.dev', 'OP392 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'eam', 'enabled', true);`);

    const el = (name: string, layer: string, type: string) =>
      one(`INSERT INTO architecture_element (org_id, name, layer, type)
           VALUES ('${orgId}', '${name}', '${layer}', '${type}') RETURNING id`);
    ids.dc = await el("Data centre", "technology", "infrastructure_service");
    ids.host = await el("Host", "technology", "server");
    ids.db = await el("Database", "technology", "database");
    ids.ringA = await el("Ring A", "technology", "server");
    ids.ringB = await el("Ring B", "technology", "server");
    ids.app = await el("Billing", "application", "application");
    // source composes target: the source is a part of the target.
    await suClient.unsafe(`
      INSERT INTO architecture_relationship (org_id, source_id, target_id, relationship_type) VALUES
        ('${orgId}', '${ids.host}', '${ids.dc}', 'composes'),
        ('${orgId}', '${ids.db}', '${ids.host}', 'composes'),
        ('${orgId}', '${ids.app}', '${ids.host}', 'composes'),
        ('${orgId}', '${ids.ringA}', '${ids.ringB}', 'composes'),
        ('${orgId}', '${ids.ringB}', '${ids.ringA}', 'composes');`);

    h.sessionUserId = userId;
    h.sessionEmail = `op392-${suffix}@test.dev`;
    h.sessionName = "OP392 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "architecture_relationship",
        "architecture_element",
        "module_config",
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

  it("nests technology elements, keeps an application out and shows a cycle once", async () => {
    const data = await tree();
    expect(data.map(shape)).toEqual([
      { "Data centre": [{ Host: ["Database"] }] },
      { "Ring A": [{ "Ring B": ["Ring A (cycle)"] }] },
    ]);
  });
});
