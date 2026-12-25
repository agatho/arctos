// [OP-418] Real route-chain test for POST /api/v1/isms/risk-scenarios under
// the runtime role grc_app.
//
// THE DEFECT. The route stored threat, vulnerability, asset and risk ids as
// given; the foreign keys do not go through RLS, so another organisation's
// rows could be referenced. (The page's "Create scenario" button had no
// handler, so the route was only reachable through the API.)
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
const ids: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function create(body: unknown): Promise<Response> {
  const mod =
    (await import("@/app/api/v1/isms/risk-scenarios/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request("http://localhost/api/v1/isms/risk-scenarios", {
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

describe("OP-418 risk scenarios only from the organisation's own rows", () => {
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
      VALUES ('isms', 'ISMS', 'ISMS', 5) ON CONFLICT DO NOTHING`);
    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP418 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP418 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op418-${suffix}@test.dev', 'OP418 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'isms', 'enabled', true);`);
    for (const [key, org] of [
      ["own", orgId],
      ["foreign", otherOrgId],
    ] as const) {
      ids[`${key}Threat`] = await one(`INSERT INTO threat (org_id, title)
        VALUES ('${org}', 'Ransomware ${key}') RETURNING id`);
      ids[`${key}Asset`] = await one(`INSERT INTO asset (org_id, name)
        VALUES ('${org}', 'File server ${key}') RETURNING id`);
    }

    h.sessionUserId = userId;
    h.sessionEmail = `op418-${suffix}@test.dev`;
    h.sessionName = "OP418 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "risk_scenario",
        "threat",
        "asset",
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

  it("refuses a threat or asset of another organisation", async () => {
    expect(
      (await create({ threatId: ids.foreignThreat, assetId: ids.ownAsset }))
        .status,
    ).toBe(422);
    expect(
      (await create({ threatId: ids.ownThreat, assetId: ids.foreignAsset }))
        .status,
    ).toBe(422);
  });

  // [OP-441] The list returned the joined threat, vulnerability and asset but
  // none of the scenario's own columns, so the page showed every scenario as
  // "Unnamed" with score 0.
  it("lists a scenario with its code, title, scores, treatment and status", async () => {
    await suClient.unsafe(`
      INSERT INTO risk_scenario (org_id, threat_id, asset_id, scenario_code, title,
                                 likelihood, impact, residual_likelihood,
                                 residual_impact, treatment_strategy, status)
      VALUES ('${orgId}', '${ids.ownThreat}', '${ids.ownAsset}', 'OP441-01',
              'Ransomware encrypts the file server', 3, 5, 2, 3, 'mitigate',
              'analyzed')`);
    const mod =
      (await import("@/app/api/v1/isms/risk-scenarios/route")) as unknown as Record<
        string,
        Handler
      >;
    const res = (await requestDbStorage.run(makeBaseStore(), () =>
      mod.GET!(
        new Request("http://localhost/api/v1/isms/risk-scenarios?limit=100"),
      ),
    )) as Response;
    expect(res.status, await res.clone().text()).toBe(200);
    const body = (await res.json()) as { data: Array<Record<string, unknown>> };
    const row = body.data.find((r) => r.scenarioCode === "OP441-01");
    expect(row).toMatchObject({
      title: "Ransomware encrypts the file server",
      likelihood: 3,
      impact: 5,
      riskScore: 15,
      residualLikelihood: 2,
      residualImpact: 3,
      residualScore: 6,
      treatmentStrategy: "mitigate",
      status: "analyzed",
      threatTitle: "Ransomware own",
      assetName: "File server own",
    });
  });

  it("creates a scenario from own threat and asset", async () => {
    const res = await create({
      threatId: ids.ownThreat,
      assetId: ids.ownAsset,
      description: "Encryption of the shared drives",
    });
    expect(res.status, await res.clone().text()).toBe(201);
  });
});
