// [OP-395] Real route-chain test for GET/POST /api/v1/eam/archimate under
// the non-superuser runtime role grc_app.
//
// THE DEFECT. The EAM import page offered an ArchiMate import and export
// without any route behind them.
//
// WHAT THIS TEST PROVES: an exchange file imports into elements and
// relationships in the platform direction, a second import and the
// re-import of an export create nothing twice, a dry run writes nothing.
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

type Handler = (...args: unknown[]) => Promise<Response>;

const MODEL = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/"
       xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">
  <name xml:lang="en">Sample</name>
  <elements>
    <element identifier="crm" xsi:type="ApplicationComponent"><name xml:lang="en">CRM</name></element>
    <element identifier="host" xsi:type="Node"><name xml:lang="en">Host 1</name></element>
    <element identifier="rack" xsi:type="Node"><name xml:lang="en">Rack A</name></element>
    <element identifier="sales" xsi:type="Capability"><name xml:lang="en">Sales</name></element>
  </elements>
  <relationships>
    <relationship identifier="r1" source="crm" target="sales" xsi:type="Realization" />
    <relationship identifier="r2" source="host" target="crm" xsi:type="Assignment" />
    <relationship identifier="r3" source="rack" target="host" xsi:type="Composition" />
  </relationships>
</model>`;

async function route() {
  return (await import("@/app/api/v1/eam/archimate/route")) as unknown as Record<
    string,
    Handler
  >;
}

async function importModel(xml: string, dryRun = false) {
  const req = new Request("http://localhost/api/v1/eam/archimate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ xml, dryRun }),
  });
  const mod = await route();
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

async function exportModel(): Promise<string> {
  const mod = await route();
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET!(new Request("http://localhost/api/v1/eam/archimate")),
  )) as Response;
  expect(res.status).toBe(200);
  return res.text();
}

async function counts() {
  const [row] = await suClient.unsafe<{ e: number; r: number }[]>(`
    SELECT (SELECT count(*)::int FROM architecture_element WHERE org_id = '${orgId}') AS e,
           (SELECT count(*)::int FROM architecture_relationship WHERE org_id = '${orgId}') AS r`);
  return row!;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-395 ArchiMate exchange import and export", () => {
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
      VALUES ('OP395 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op395-${suffix}@test.dev', 'OP395 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'eam', 'enabled', true);`);

    h.sessionUserId = userId;
    h.sessionEmail = `op395-${suffix}@test.dev`;
    h.sessionName = "OP395 admin";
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

  it("previews without writing", async () => {
    const res = await importModel(MODEL, true);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      dryRun: true,
      elementsCreated: 4,
    });
    expect(await counts()).toEqual({ e: 0, r: 0 });
  });

  it("imports elements and relationships in the platform direction", async () => {
    const res = await importModel(MODEL);
    expect(res.status, await res.clone().text()).toBe(201);
    expect((await res.json()).data).toMatchObject({
      elementsCreated: 4,
      relationshipsCreated: 3,
    });
    const rels = await suClient.unsafe<
      { s: string; t: string; type: string }[]
    >(`
      SELECT s.name AS s, r.relationship_type::text AS type, t.name AS t
      FROM architecture_relationship r
      JOIN architecture_element s ON s.id = r.source_id
      JOIN architecture_element t ON t.id = r.target_id
      WHERE r.org_id = '${orgId}' ORDER BY 1, 2`);
    expect(rels.map((r) => `${r.s} ${r.type} ${r.t}`)).toEqual([
      "CRM realizes Sales",
      "CRM runs_on Host 1",
      "Host 1 composes Rack A",
    ]);
  });

  it("does not duplicate on a second import", async () => {
    const res = await importModel(MODEL);
    expect((await res.json()).data).toMatchObject({
      elementsCreated: 0,
      elementsReused: 4,
      relationshipsCreated: 0,
      relationshipsExisting: 3,
    });
    expect(await counts()).toEqual({ e: 4, r: 3 });
  });

  it("exports a file that imports back onto the same elements", async () => {
    const xml = await exportModel();
    expect(xml).toContain('xsi:type="ApplicationComponent"');
    const res = await importModel(xml);
    expect((await res.json()).data).toMatchObject({
      elementsCreated: 0,
      relationshipsCreated: 0,
    });
    expect(await counts()).toEqual({ e: 4, r: 3 });
  });

  it("refuses a file that is not an exchange model", async () => {
    expect((await importModel("<model><elements>")).status).toBe(422);
    expect((await importModel("<other/>")).status).toBe(422);
  });
});
