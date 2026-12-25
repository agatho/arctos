// [OP-356] Real route-chain test for GET /api/v1/esg/materiality/[year]/iro
// and the materiality threshold, under the non-superuser runtime role grc_app.
//
// THE DEFECTS. The route filtered `ma.reporting_year`, a column
// materiality_assessment does not have (it is reporting_period_year), so
// every call failed. And compute_materiality_score() read the threshold
// from 'score_threshold' while the API stores 'scoreThreshold', so it always
// used 50 and a changed threshold had no effect (migration 0499).
//
// WHAT THIS TEST PROVES: with a threshold of 70, an IRO scored 60 is not
// material and one scored 75 is, and the route returns both for the year.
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

describe("OP-356 materiality IROs under grc_app", () => {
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
       VALUES ('OP356 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op356-${suffix}@test.dev', 'OP356 ESG Lead', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'esg', 'enabled', true);`);

    const [ma] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO materiality_assessment
         (org_id, reporting_period_year, financial_threshold, impact_threshold)
       VALUES ('${orgId}', 2026, '{"scoreThreshold":70}', '{"scoreThreshold":70}')
       RETURNING id`,
    );
    await suClient.unsafe(
      `INSERT INTO materiality_iro
         (assessment_id, org_id, esrs_topic, iro_type, title,
          financial_materiality_score, impact_materiality_score)
       VALUES ('${ma!.id}', '${orgId}', 'E1', 'risk', 'Below threshold', 60, 60),
              ('${ma!.id}', '${orgId}', 'E1', 'impact', 'Above threshold', 75, 40)`,
    );

    h.sessionUserId = userId;
    h.sessionEmail = `op356-${suffix}@test.dev`;
    h.sessionName = "OP356 ESG Lead";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "risk_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "materiality_iro",
        "materiality_assessment",
        "module_config",
        "user_organization_role",
        "role_permission",
        "audit_log",
      ]) {
        if (table === "role_permission") {
          await suClient.unsafe(
            `DELETE FROM role_permission WHERE role_id IN
               (SELECT id FROM custom_role WHERE org_id = '${orgId}')`,
          );
          await suClient.unsafe(
            `DELETE FROM custom_role WHERE org_id = '${orgId}'`,
          );
          continue;
        }
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
      }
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

  it("returns the year's IROs with is_material from the stored threshold", async () => {
    const { GET } =
      await import("@/app/api/v1/esg/materiality/[year]/iro/route");
    const req = new Request(
      "http://localhost/api/v1/esg/materiality/2026/iro",
      { method: "GET" },
    );
    const res = (await requestDbStorage.run(makeBaseStore(), () =>
      GET(req, { params: Promise.resolve({ year: "2026" }) }),
    )) as Response;
    const body = (await res.json()) as {
      data: Array<{ title: string; isMaterial: boolean }>;
    };
    expect(res.status, JSON.stringify(body)).toBe(200);
    const byTitle = Object.fromEntries(
      body.data.map((r) => [r.title, r.isMaterial]),
    );
    expect(byTitle).toEqual({
      "Below threshold": false,
      "Above threshold": true,
    });
  });
});
