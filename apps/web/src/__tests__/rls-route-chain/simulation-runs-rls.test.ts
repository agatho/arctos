// [OP-405] Real route-chain test for POST /api/v1/simulations/runs and
// /simulations/parameters under the runtime role grc_app.
//
// THE DEFECT. Runs and parameters referenced any scenario id (and their
// foreign keys pointed at the process simulation table); every run was
// queued, although the runner could only fail it.
//
// WHAT THIS TEST PROVES: parameters and runs need a scenario of the
// organisation, and a run starts only for a monte_carlo scenario with valid
// frequency and impact parameters.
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
const sc: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function post(route: "runs" | "parameters", body: unknown) {
  const mod = (route === "runs"
    ? await import("@/app/api/v1/simulations/runs/route")
    : await import("@/app/api/v1/simulations/parameters/route")) as unknown as Record<
    string,
    Handler
  >;
  const req = new Request(`http://localhost/api/v1/simulations/${route}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-405 simulation runs start only for computable scenarios of the organisation", () => {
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
      VALUES ('OP405 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP405 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op405-${suffix}@test.dev', 'OP405 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin')`);
    const scenario = (org: string, type: string) =>
      one(`INSERT INTO scenario_engine_scenario (org_id, simulation_type, name)
           VALUES ('${org}', '${type}', 'OP405 ${type}') RETURNING id`);
    sc.mc = await scenario(orgId, "monte_carlo");
    sc.empty = await scenario(orgId, "monte_carlo");
    sc.whatIf = await scenario(orgId, "what_if");
    sc.foreign = await scenario(otherOrgId, "monte_carlo");

    h.sessionUserId = userId;
    h.sessionEmail = `op405-${suffix}@test.dev`;
    h.sessionName = "OP405 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "simulation_run",
        "simulation_parameter",
        "scenario_engine_scenario",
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

  it("stores parameters only for a scenario of the organisation", async () => {
    const params = [
      {
        parameterKey: "frequency",
        displayName: "Events per year",
        minValue: 0.5,
        defaultValue: 1,
        maxValue: 3,
        distribution: "triangular",
      },
      {
        parameterKey: "impact",
        displayName: "Loss per event",
        minValue: 1000,
        defaultValue: 5000,
        maxValue: 50000,
        distribution: "triangular",
        unit: "EUR",
      },
    ];
    expect(
      (await post("parameters", { scenarioId: sc.foreign, parameters: params }))
        .status,
    ).toBe(422);
    const ok = await post("parameters", {
      scenarioId: sc.mc,
      parameters: params,
    });
    expect(ok.status, await ok.clone().text()).toBe(201);
  });

  it("starts a run of a computable scenario and refuses the others", async () => {
    expect((await post("runs", { scenarioId: sc.foreign })).status).toBe(404);
    expect((await post("runs", { scenarioId: sc.whatIf })).status).toBe(422);
    expect((await post("runs", { scenarioId: sc.empty })).status).toBe(422);
    const ok = await post("runs", { scenarioId: sc.mc, confidenceLevel: 99 });
    expect(ok.status, await ok.clone().text()).toBe(201);
  });
});
