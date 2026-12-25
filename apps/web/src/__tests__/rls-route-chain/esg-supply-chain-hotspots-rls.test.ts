// [OP-372] Real route-chain test for GET /api/v1/esg/supply-chain/hotspots
// under the non-superuser runtime role grc_app.
//
// THE DEFECT. The supply-chain emissions page rendered two hardcoded arrays
// as real tCO2e figures per region and category; no API existed.
//
// WHAT THIS TEST PROVES: Scope 3 emissions are summed per GHG category for
// the requested year only (other years and other scopes stay out), and
// supplier ESG risk per country uses each vendor's latest assessment.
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

async function hotspots(year: number) {
  const { GET } = await import("@/app/api/v1/esg/supply-chain/hotspots/route");
  const req = new Request(
    `http://localhost/api/v1/esg/supply-chain/hotspots?year=${year}`,
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    GET(req),
  )) as Response;
}

describe("OP-372 supply chain hotspots come from data under grc_app", () => {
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
      VALUES ('esg', 'ESG', 'ESG', 8) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP372 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op372-${suffix}@test.dev', 'OP372 ESG Manager', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'esg_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'esg', 'enabled', true);`);

    const [goods] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO emission_source (org_id, scope, scope3_category, source_name, source_type)
       VALUES ('${orgId}', 3, 1, 'Purchased steel', 'purchased_goods') RETURNING id`,
    );
    const [freight] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO emission_source (org_id, scope, scope3_category, source_name, source_type)
       VALUES ('${orgId}', 3, 4, 'Inbound freight', 'transport') RETURNING id`,
    );
    const [boiler] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO emission_source (org_id, scope, source_name, source_type)
       VALUES ('${orgId}', 1, 'Gas boiler', 'stationary') RETURNING id`,
    );
    await suClient.unsafe(`
      INSERT INTO emission_activity_data (org_id, source_id, reporting_period_start,
             reporting_period_end, quantity, unit, data_quality, computed_co2e_tonnes) VALUES
        ('${orgId}', '${goods!.id}', '2026-01-01', '2026-06-30', 1, 't', 'measured', 100),
        ('${orgId}', '${goods!.id}', '2026-07-01', '2026-12-31', 1, 't', 'measured', 50),
        ('${orgId}', '${freight!.id}', '2026-01-01', '2026-12-31', 1, 'tkm', 'estimated', 30),
        ('${orgId}', '${goods!.id}', '2025-01-01', '2025-12-31', 1, 't', 'measured', 999),
        ('${orgId}', '${boiler!.id}', '2026-01-01', '2026-12-31', 1, 'kWh', 'measured', 70);`);

    const vendors = await suClient.unsafe<{ id: string; name: string }[]>(
      `INSERT INTO vendor (org_id, name, country) VALUES
         ('${orgId}', 'Steel A', 'DE'), ('${orgId}', 'Steel B', 'DE'),
         ('${orgId}', 'Freight C', 'CN')
       RETURNING id, name`,
    );
    const id = (n: string) => vendors.find((v) => v.name === n)!.id;
    await suClient.unsafe(`
      INSERT INTO supplier_esg_assessment (org_id, vendor_id, assessment_date, overall_score, risk_classification) VALUES
        ('${orgId}', '${id("Steel A")}', '2025-03-01', 40, 'high'),
        ('${orgId}', '${id("Steel A")}', '2026-03-01', 80, 'low'),
        ('${orgId}', '${id("Steel B")}', '2026-02-01', 60, 'medium'),
        ('${orgId}', '${id("Freight C")}', '2026-04-01', 30, 'critical');`);

    h.sessionUserId = userId;
    h.sessionEmail = `op372-${suffix}@test.dev`;
    h.sessionName = "OP372 ESG Manager";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "esg_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "supplier_esg_assessment",
        "vendor",
        "emission_activity_data",
        "emission_source",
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

  it("sums Scope 3 per category for the year only", async () => {
    const res = await hotspots(2026);
    expect(res.status, await res.clone().text()).toBe(200);
    const { data } = (await res.json()) as {
      data: {
        totalScope3Tonnes: number;
        categories: Array<{ category: number; tonnes: number }>;
      };
    };
    expect(data.totalScope3Tonnes).toBe(180);
    expect(data.categories.map((c) => [c.category, c.tonnes])).toEqual([
      [1, 150],
      [4, 30],
    ]);
  });

  it("rates suppliers by country from their latest assessment", async () => {
    const res = await hotspots(2026);
    const { data } = (await res.json()) as {
      data: {
        countries: Array<{
          country: string;
          suppliers: number;
          avgScore: number;
          highRisk: number;
        }>;
      };
    };
    expect(data.countries).toEqual([
      { country: "CN", suppliers: 1, avgScore: 30, highRisk: 1 },
      { country: "DE", suppliers: 2, avgScore: 70, highRisk: 0 },
    ]);
  });
});
