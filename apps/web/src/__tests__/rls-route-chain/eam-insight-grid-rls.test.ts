// [OP-391] Real route-chain test for GET /api/v1/eam/insight-grid and
// GET /api/v1/eam/roadmap under the non-superuser runtime role grc_app.
//
// THE DEFECT. The insight grid keyed its columns by business_capability.id
// and its cells by the capability's element id, so no cell ever matched a
// column, and the column name was a uuid; an unreadable timeRef ended in a
// 500. The roadmap grouped by any property name it was given.
//
// WHAT THIS TEST PROVES: cells line up with columns, the time reference
// moves applications in and out of the grid, bad parameters give 422.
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

async function call(route: "insight-grid" | "roadmap", query = "") {
  const mod = (route === "insight-grid"
    ? await import("@/app/api/v1/eam/insight-grid/route")
    : await import("@/app/api/v1/eam/roadmap/route")) as unknown as Record<
    string,
    Handler
  >;
  const req = new Request(`http://localhost/api/v1/eam/${route}${query}`);
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET!(req),
  )) as Response;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-391 EAM insight grid and roadmap", () => {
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
      VALUES ('OP391 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op391-${suffix}@test.dev', 'OP391 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'eam', 'enabled', true);`);

    const el = (name: string, layer: string, type: string) =>
      one(`INSERT INTO architecture_element (org_id, name, layer, type)
           VALUES ('${orgId}', '${name}', '${layer}', '${type}') RETURNING id`);
    ids.cap = await el("Invoicing", "business", "business_capability");
    ids.bc =
      await one(`INSERT INTO business_capability (org_id, element_id, level)
      VALUES ('${orgId}', '${ids.cap}', 1) RETURNING id`);
    ids.server = await el("Billing host", "technology", "server");
    ids.app = await el("Billing", "application", "application");
    ids.retired = await el("Old billing", "application", "application");
    await suClient.unsafe(`
      INSERT INTO application_portfolio (org_id, element_id, go_live_date, time_classification, lifecycle_status)
      VALUES ('${orgId}', '${ids.app}', '2020-01-01', 'invest', 'active');
      INSERT INTO application_portfolio (org_id, element_id, go_live_date, planned_eol, time_classification, lifecycle_status)
      VALUES ('${orgId}', '${ids.retired}', '2010-01-01', '2015-01-01', 'eliminate', 'retired');
      INSERT INTO architecture_relationship (org_id, source_id, target_id, relationship_type) VALUES
        ('${orgId}', '${ids.app}', '${ids.cap}', 'realizes'),
        ('${orgId}', '${ids.app}', '${ids.server}', 'runs_on'),
        ('${orgId}', '${ids.retired}', '${ids.cap}', 'realizes'),
        ('${orgId}', '${ids.retired}', '${ids.server}', 'runs_on');`);

    h.sessionUserId = userId;
    h.sessionEmail = `op391-${suffix}@test.dev`;
    h.sessionName = "OP391 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "architecture_relationship",
        "application_portfolio",
        "business_capability",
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

  it("puts each active application into the cell of its component and capability column", async () => {
    const res = await call("insight-grid");
    expect(res.status, await res.clone().text()).toBe(200);
    const { data } = (await res.json()) as {
      data: {
        columns: Array<{ id: string; name: string; capabilityId: string }>;
        cells: Record<string, Record<string, Array<{ name: string }>>>;
      };
    };
    expect(data.columns).toEqual([
      { id: ids.cap, capabilityId: ids.bc, name: "Invoicing" },
    ]);
    // The retired application is out of the grid today.
    expect(
      data.cells[ids.server!]?.[data.columns[0]!.id]?.map((a) => a.name),
    ).toEqual(["Billing"]);
  });

  it("shows the retired application at a point in time it was live", async () => {
    const res = await call("insight-grid", "?timeRef=2012-06-01");
    const { data } = (await res.json()) as {
      data: {
        cells: Record<
          string,
          Record<string, Array<{ name: string; lifecyclePhase: string }>>
        >;
      };
    };
    // Live in 2012; the other application was still being implemented.
    expect(
      data.cells[ids.server!]?.[ids.cap!]
        ?.map((a) => [a.name, a.lifecyclePhase])
        .sort(),
    ).toEqual([
      ["Billing", "implementing"],
      ["Old billing", "active"],
    ]);
  });

  it("refuses an unreadable time reference and an unknown colouring", async () => {
    expect((await call("insight-grid", "?timeRef=not-a-date")).status).toBe(
      422,
    );
    expect((await call("insight-grid", "?coloring=rainbow")).status).toBe(422);
  });

  it("groups the roadmap by one of the portfolio classifications only", async () => {
    const res = await call("roadmap", "?groupBy=timeClassification");
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as {
      data: { groups: Array<{ key: string; count: number }> };
    };
    expect(data.groups.map((g) => g.key).sort()).toEqual([
      "eliminate",
      "invest",
    ]);
    expect((await call("roadmap", "?groupBy=orgId")).status).toBe(422);
  });
});
