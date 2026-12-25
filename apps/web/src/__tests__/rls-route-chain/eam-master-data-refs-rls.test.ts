// [OP-389] Real route-chain test for the EAM master data create routes
// (org units, contexts, data objects, keywords) under grc_app.
//
// THE DEFECT. Parent, predecessor and head ids were stored as given; a
// foreign-key check does not go through RLS, so another organisation's
// records and users were accepted.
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

let otherOrgId = "";
let outsiderId = "";
const foreign: Record<string, string> = {};
const own: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function create(route: string, body: unknown) {
  const mods: Record<string, () => Promise<unknown>> = {
    "org-units": () => import("@/app/api/v1/eam/org-units/route"),
    contexts: () => import("@/app/api/v1/eam/contexts/route"),
    "data-objects": () => import("@/app/api/v1/eam/data-objects/route"),
    keywords: () => import("@/app/api/v1/eam/keywords/route"),
  };
  const mod = (await mods[route]!()) as Record<string, Handler>;
  const req = new Request(`http://localhost/api/v1/eam/${route}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

describe("OP-389 EAM master data refers only to the own organisation", () => {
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

    const ids: string[] = [];
    for (const name of ["OP389 Org", "OP389 Other Org"]) {
      const [o] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      ids.push(o!.id);
    }
    [orgId, otherOrgId] = ids as [string, string];
    for (const who of ["admin", "outsider"] as const) {
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op389-${who}-${suffix}@test.dev', 'OP389 ${who}', 'x') RETURNING id`,
      );
      if (who === "admin") userId = u!.id;
      else outsiderId = u!.id;
    }
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin'), ('${outsiderId}', '${otherOrgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'eam', 'enabled', true);`);
    for (const [org, bag] of [
      [orgId, own],
      [otherOrgId, foreign],
    ] as const) {
      const [ou] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO eam_org_unit (org_id, name) VALUES ('${org}', 'Sales') RETURNING id`,
      );
      bag.orgUnit = ou!.id;
      const [c] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO eam_context (org_id, name, context_type) VALUES ('${org}', 'AS-IS 2026', 'as_is') RETURNING id`,
      );
      bag.context = c!.id;
      const [d] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO eam_data_object (org_id, name, data_category) VALUES ('${org}', 'Customer', 'master_data') RETURNING id`,
      );
      bag.dataObject = d!.id;
      const [k] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO eam_keyword (org_id, name) VALUES ('${org}', 'core-${suffix}') RETURNING id`,
      );
      bag.keyword = k!.id;
    }

    h.sessionUserId = userId;
    h.sessionEmail = `op389-admin-${suffix}@test.dev`;
    h.sessionName = "OP389 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "eam_keyword",
        "eam_data_object",
        "eam_context",
        "eam_org_unit",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${id}'`);
      }
      await suClient.unsafe(
        `DELETE FROM role_permission WHERE role_id IN
           (SELECT id FROM custom_role WHERE org_id = '${id}')`,
      );
      await suClient.unsafe(`DELETE FROM custom_role WHERE org_id = '${id}'`);
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${id}'`);
    }
    for (const id of [userId, outsiderId]) {
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("refuses references to another organisation's records", async () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ["org-units", { name: "Field sales", parentOrgUnitId: foreign.orgUnit }],
      ["org-units", { name: "Field sales", headUserId: outsiderId }],
      [
        "contexts",
        {
          name: "TO-BE 2027",
          contextType: "to_be",
          predecessorContextId: foreign.context,
        },
      ],
      [
        "data-objects",
        {
          name: "Customer address",
          dataCategory: "master_data",
          parentId: foreign.dataObject,
        },
      ],
      ["keywords", { name: `child-${suffix}`, parentId: foreign.keyword }],
    ];
    for (const [route, body] of cases) {
      const res = await create(route, body);
      expect(res.status, `${route} ${JSON.stringify(body)}`).toBe(422);
    }
  });

  it("accepts references to the own organisation's records", async () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      [
        "org-units",
        {
          name: "Field sales",
          parentOrgUnitId: own.orgUnit,
          headUserId: userId,
        },
      ],
      [
        "contexts",
        {
          name: "TO-BE 2027",
          contextType: "to_be",
          predecessorContextId: own.context,
        },
      ],
      [
        "data-objects",
        {
          name: "Customer address",
          dataCategory: "master_data",
          parentId: own.dataObject,
        },
      ],
      ["keywords", { name: `child-${suffix}`, parentId: own.keyword }],
    ];
    for (const [route, body] of cases) {
      const res = await create(route, body);
      expect(res.status, `${route}: ${await res.clone().text()}`).toBe(201);
    }
  });
});
