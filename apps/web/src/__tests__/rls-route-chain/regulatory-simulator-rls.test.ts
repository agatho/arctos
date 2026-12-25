// [OP-378] Real route-chain test for POST /api/v1/compliance/simulator/simulations
// under the non-superuser runtime role grc_app.
//
// THE DEFECT. The route returned invented results: a score of 78.5 before
// the change for every organisation, a fixed gap list per scenario type,
// 2.5 points per gap and a day rate of 1,200. The parameters were ignored.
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
let catalogId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

async function simulate(scenarioType: string, parameters: unknown) {
  const mod =
    (await import("@/app/api/v1/compliance/simulator/simulations/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(
    "http://localhost/api/v1/compliance/simulator/simulations",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        regulationName: "OP378 framework",
        scenarioType,
        parameters,
      }),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

interface Simulation {
  beforeScore: string;
  afterScore: string;
  gapCount: number;
  estimatedTotalCost: string;
  gapsJson: Array<{ requirement: string; missingControl: string }>;
  timelineJson: Array<{ deadline: string; status: string }>;
}

async function run(scenarioType: string, parameters: unknown) {
  const res = await simulate(scenarioType, parameters);
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { data: Simulation }).data;
}

describe("OP-378 regulatory simulator computes from the organisation's controls", () => {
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
      VALUES ('ics', 'IKS', 'ICS', 4) ON CONFLICT DO NOTHING`);

    const ids: string[] = [];
    for (const name of ["OP378 Org", "OP378 Other Org"]) {
      const [o] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      ids.push(o!.id);
    }
    [orgId, otherOrgId] = ids as [string, string];
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op378-${suffix}@test.dev', 'OP378 Compliance', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'ics', 'enabled', true);`);

    // A framework with four requirements: R1 has an effective control, R2
    // an implemented one, R3 and R4 none here; another organisation's
    // control on R3 must not count.
    const [c] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO catalog (name, catalog_type, source)
       VALUES ('OP378 Framework ${suffix}', 'control', 'op378-${suffix}') RETURNING id`,
    );
    catalogId = c!.id;
    const entry: Record<string, string> = {};
    for (const [i, code] of ["R1", "R2", "R3", "R4"].entries()) {
      const [e] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO catalog_entry (catalog_id, code, name, sort_order)
         VALUES ('${catalogId}', '${code}', 'Requirement ${code}', ${i}) RETURNING id`,
      );
      entry[code] = e!.id;
    }
    for (const [org, code, status] of [
      [orgId, "R1", "effective"],
      [orgId, "R2", "implemented"],
      [otherOrgId, "R3", "effective"],
    ] as const) {
      await suClient.unsafe(
        `INSERT INTO control (org_id, title, control_type, status, catalog_entry_id)
         VALUES ('${org}', 'Control for ${code}', 'preventive', '${status}', '${entry[code]}')`,
      );
    }

    h.sessionUserId = userId;
    h.sessionEmail = `op378-${suffix}@test.dev`;
    h.sessionName = "OP378 Compliance";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "risk_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "regulation_simulation",
        "control",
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
    if (catalogId) {
      await suClient.unsafe(
        `DELETE FROM catalog_entry WHERE catalog_id = '${catalogId}'`,
      );
      await suClient.unsafe(`DELETE FROM catalog WHERE id = '${catalogId}'`);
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

  it("adds new requirements to the measured coverage", async () => {
    const sim = await run("add_requirement", {
      catalogId,
      dayRate: 1000,
      requirements: [
        { title: "Report to the regulator" },
        { title: "Board approval", effort: "S" },
      ],
    });
    // 2 of 4 covered (the other organisation's control does not count).
    expect(Number(sim.beforeScore)).toBe(50);
    expect(Number(sim.afterScore)).toBe(33.33);
    expect(sim.gapCount).toBe(2);
    // M = 5 days, S = 2 days, at the given rate.
    expect(Number(sim.estimatedTotalCost)).toBe(7000);
  });

  it("counts only effective controls when the framework is tightened", async () => {
    const sim = await run("tighten", {
      catalogId,
      dayRate: 800,
      effortPerGap: "L",
    });
    expect(Number(sim.afterScore)).toBe(25);
    expect(sim.gapsJson).toEqual([
      expect.objectContaining({
        requirement: "R2 Requirement R2",
        missingControl: "not_effective",
      }),
    ]);
    expect(Number(sim.estimatedTotalCost)).toBe(15 * 800);
  });

  it("fits the open gaps into a shortened deadline", async () => {
    const sim = await run("shorten_deadline", {
      catalogId,
      dayRate: 1000,
      effortPerGap: "L",
      deadlineMonths: 3,
    });
    expect(Number(sim.afterScore)).toBe(50);
    expect(sim.gapsJson.map((g) => g.requirement)).toEqual([
      "R3 Requirement R3",
      "R4 Requirement R4",
    ]);
    // L needs 60 days; the first milestone, at half of 3 months, cannot make it.
    expect(sim.timelineJson.map((m) => m.status)).toEqual([
      "at_risk",
      "pending",
    ]);
  });

  it("refuses a simulation without a day rate or against an unknown framework", async () => {
    expect((await simulate("tighten", { catalogId })).status).toBe(422);
    expect(
      (
        await simulate("tighten", {
          catalogId: "00000000-0000-4000-8000-000000000000",
          dayRate: 1000,
        })
      ).status,
    ).toBe(404);
  });
});
