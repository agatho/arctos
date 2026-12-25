// [OP-406] Real route-chain test for GET/POST /api/v1/bpm/maturity under the
// runtime role grc_app.
//
// THE DEFECT. The maturity page was a "Coming Soon" stub, and the
// assessment route accepted the process of another organisation.
//
// WHAT THIS TEST PROVES: only processes of the organisation are assessed,
// and the overview returns the latest assessment of each process.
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
const proc: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function route() {
  return (await import("@/app/api/v1/bpm/maturity/route")) as unknown as Record<
    string,
    Handler
  >;
}

async function assess(processId: string, date: string, level: number) {
  const mod = await route();
  const req = new Request("http://localhost/api/v1/bpm/maturity", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      processId,
      assessmentDate: date,
      dimensionScores: {
        documentation: level,
        adherence: level,
        measurement: level,
        improvement: level,
        satisfaction: level,
      },
      targetLevel: 4,
    }),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

async function overview() {
  const mod = await route();
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET!(new Request("http://localhost/api/v1/bpm/maturity?overview=1")),
  )) as Response;
  expect(res.status).toBe(200);
  return (
    (await res.json()) as {
      data: Array<{ processName: string; overallLevel: number }>;
    }
  ).data;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-406 BPM maturity overview and assessment", () => {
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
      VALUES ('bpm', 'BPM', 'BPM', 3) ON CONFLICT DO NOTHING`);
    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP406 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP406 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op406-${suffix}@test.dev', 'OP406 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'bpm', 'enabled', true);`);
    proc.order = await one(`INSERT INTO process (org_id, name)
      VALUES ('${orgId}', 'Order to cash') RETURNING id`);
    proc.hire = await one(`INSERT INTO process (org_id, name)
      VALUES ('${orgId}', 'Hire to retire') RETURNING id`);
    proc.foreign = await one(`INSERT INTO process (org_id, name)
      VALUES ('${otherOrgId}', 'Foreign process') RETURNING id`);

    h.sessionUserId = userId;
    h.sessionEmail = `op406-${suffix}@test.dev`;
    h.sessionName = "OP406 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "process_maturity_assessment",
        "process",
        "work_item",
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
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("assesses only processes of the organisation", async () => {
    expect((await assess(proc.foreign!, "2026-10-01", 3)).status).toBe(422);
    expect((await assess(proc.order!, "2026-09-01", 2)).status).toBe(201);
  });

  it("shows the latest assessment of each assessed process", async () => {
    expect((await assess(proc.order!, "2026-10-01", 4)).status).toBe(201);
    expect((await assess(proc.hire!, "2026-10-02", 3)).status).toBe(201);
    const rows = await overview();
    expect(rows.map((r) => [r.processName, r.overallLevel]).sort()).toEqual([
      ["Hire to retire", 3],
      ["Order to cash", 4],
    ]);
  });
});
