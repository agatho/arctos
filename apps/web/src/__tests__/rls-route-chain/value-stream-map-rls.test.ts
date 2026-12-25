// [OP-386] Real route-chain test for /api/v1/bpm/vsm under the
// non-superuser runtime role grc_app.
//
// THE DEFECT. The create route inserted the process id as given; a
// foreign-key check does not go through RLS, so another organisation's
// process was accepted. The page was a placeholder.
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
let processId = "";
let foreignProcessId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

async function call(method: string, body?: unknown) {
  const mod = (await import("@/app/api/v1/bpm/vsm/route")) as unknown as Record<
    string,
    Handler
  >;
  const req = new Request("http://localhost/api/v1/bpm/vsm", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req),
  )) as Response;
}

const map = (pid: string) => ({
  processId: pid,
  mapType: "current_state",
  title: "Order fulfilment today",
  diagramData: {
    steps: [
      {
        id: "s1",
        name: "Check order",
        cycleTimeMinutes: 15,
        waitTimeMinutes: 45,
        wasteTags: ["waiting"],
      },
      {
        id: "s2",
        name: "Pick",
        cycleTimeMinutes: 45,
        waitTimeMinutes: 135,
        wasteTags: ["inventory", "motion"],
      },
    ],
  },
});

describe("OP-386 value stream maps under grc_app", () => {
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
      VALUES ('bpm', 'BPM', 'BPM', 6) ON CONFLICT DO NOTHING`);

    const ids: string[] = [];
    for (const name of ["OP386 Org", "OP386 Other Org"]) {
      const [o] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      ids.push(o!.id);
    }
    [orgId, otherOrgId] = ids as [string, string];
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op386-${suffix}@test.dev', 'OP386 Process Owner', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'process_owner');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'bpm', 'enabled', true);`);
    for (const org of [orgId, otherOrgId]) {
      const [p] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO process (org_id, name, created_by)
         VALUES ('${org}', 'Order fulfilment', '${userId}') RETURNING id`,
      );
      if (org === orgId) processId = p!.id;
      else foreignProcessId = p!.id;
    }

    h.sessionUserId = userId;
    h.sessionEmail = `op386-${suffix}@test.dev`;
    h.sessionName = "OP386 Process Owner";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "process_owner" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "value_stream_map",
        "process",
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
    if (userId) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("refuses another organisation's process", async () => {
    expect((await call("POST", map(foreignProcessId))).status).toBe(404);
  });

  it("stores the map with the computed metrics and lists it with its process", async () => {
    const res = await call("POST", map(processId));
    expect(res.status, await res.clone().text()).toBe(201);
    const list = (await (await call("GET")).json()) as {
      data: Array<{
        processName: string;
        totalLeadTimeMinutes: string;
        totalValueAddMinutes: string;
        valueAddRatio: string;
        wasteAnalysis: Array<{ wasteType: string; timeMinutes: number }>;
      }>;
      pagination: { total: number };
    };
    expect(list.pagination.total).toBe(1);
    const m = list.data[0]!;
    expect(m.processName).toBe("Order fulfilment");
    // lead 15+45+45+135 = 240, value-add 60, ratio 25 %
    expect(Number(m.totalLeadTimeMinutes)).toBe(240);
    expect(Number(m.totalValueAddMinutes)).toBe(60);
    expect(Number(m.valueAddRatio)).toBe(25);
    expect(m.wasteAnalysis).toEqual([
      expect.objectContaining({ wasteType: "waiting", timeMinutes: 45 }),
      expect.objectContaining({ wasteType: "inventory", timeMinutes: 67.5 }),
      expect.objectContaining({ wasteType: "motion", timeMinutes: 67.5 }),
    ]);
  });

  it("refuses a map without steps", async () => {
    const res = await call("POST", {
      ...map(processId),
      diagramData: { steps: [] },
    });
    expect(res.status).toBe(422);
  });
});
