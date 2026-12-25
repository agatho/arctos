// [OP-371] Real route-chain test for GET/POST /api/v1/tprm/scorecards under
// the non-superuser runtime role grc_app.
//
// THE DEFECT. Nothing created a vendor scorecard -- no route, no seed, and
// the nightly recomputer only re-weights existing rows -- so the scorecard
// page could never show one. The list route also refused vendor_manager,
// filtered by tier after LIMIT and reported the page length as total.
//
// WHAT THIS TEST PROVES: POST computes each vendor's scorecard from its own
// records, leaves unmeasured dimensions out and renormalises the weights,
// skips a vendor without any data, keeps the previous score and writes
// history; GET lists with the vendor name and the real total, for the TPRM
// role.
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
let measuredVendor = "";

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

async function call(method: "GET" | "POST") {
  const route = await import("@/app/api/v1/tprm/scorecards/route");
  const req = new Request("http://localhost/api/v1/tprm/scorecards", {
    method,
  });
  const handler = method === "GET" ? route.GET : route.POST;
  return (await requestDbStorage.run(makeBaseStore(), () =>
    handler(req),
  )) as Response;
}

describe("OP-371 vendor scorecards are computed from data under grc_app", () => {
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
      VALUES ('tprm', 'TPRM', 'TPRM', 9) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP371 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op371-${suffix}@test.dev', 'OP371 Vendor Manager', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'vendor_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'tprm', 'enabled', true);`);

    const [a] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO vendor (org_id, name) VALUES ('${orgId}', 'Measured Vendor') RETURNING id`,
    );
    measuredVendor = a!.id;
    await suClient.unsafe(`
      INSERT INTO vendor (org_id, name) VALUES ('${orgId}', 'Unassessed Vendor');
      INSERT INTO vendor_due_diligence (org_id, vendor_id, status, risk_score, completed_at)
      VALUES ('${orgId}', '${measuredVendor}', 'completed', 30, now() - interval '20 days');
      INSERT INTO vendor_risk_assessment (org_id, vendor_id, assessment_date,
             inherent_risk_score, residual_risk_score, confidentiality_score,
             integrity_score, availability_score, financial_score)
      VALUES ('${orgId}', '${measuredVendor}', CURRENT_DATE - 10, 60, 40, 2, 2, 2, 3);`);

    h.sessionUserId = userId;
    h.sessionEmail = `op371-${suffix}@test.dev`;
    h.sessionName = "OP371 Vendor Manager";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "vendor_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "vendor_scorecard_history",
        "vendor_scorecard",
        "vendor_risk_assessment",
        "vendor_due_diligence",
        "vendor",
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

  it("computes measured dimensions only and skips a vendor without data", async () => {
    const res = await call("POST");
    expect(res.status, await res.clone().text()).toBe(201);
    const body = (await res.json()) as {
      data: Array<{
        vendorId: string;
        overallScore: number;
        tier: string;
        dimensionScores: Record<string, number>;
        weights: Record<string, number>;
      }>;
      skipped: number;
    };
    expect(body.skipped).toBe(1);
    expect(body.data).toHaveLength(1);
    const sc = body.data[0]!;
    expect(sc.vendorId).toBe(measuredVendor);
    // 100 - 30; 100 - (2 - 1) * 25; 100 - (3 - 1) * 25
    expect(sc.dimensionScores).toEqual({
      due_diligence: 70,
      security_posture: 75,
      financial_stability: 50,
    });
    // (70 * .20 + 75 * .15 + 50 * .10) / .45 = 67.2
    expect(sc.overallScore).toBe(67);
    expect(sc.tier).toBe("approved");
    const weightSum = Object.values(sc.weights).reduce((s, w) => s + w, 0);
    expect(weightSum).toBeCloseTo(1, 2);
  });

  it("lists scorecards with the vendor name and the real total", async () => {
    const res = await call("GET");
    expect(res.status, await res.clone().text()).toBe(200);
    const body = (await res.json()) as {
      data: Array<{ vendorName: string }>;
      pagination: { total: number; page: number; limit: number };
    };
    expect(body.data.map((r) => r.vendorName)).toEqual(["Measured Vendor"]);
    expect(body.pagination.total).toBe(1);
    expect(body.pagination.page).toBe(1);
  });

  it("recomputing keeps the previous score and adds history", async () => {
    await suClient.unsafe(
      `UPDATE vendor_due_diligence SET risk_score = 10 WHERE org_id = '${orgId}'`,
    );
    const res = await call("POST");
    expect(res.status).toBe(201);
    const [row] = await suClient.unsafe<
      { overall_score: number; previous_score: number | null; h: number }[]
    >(
      `SELECT s.overall_score, s.previous_score,
              (SELECT count(*)::int FROM vendor_scorecard_history WHERE scorecard_id = s.id) AS h
         FROM vendor_scorecard s WHERE s.vendor_id = '${measuredVendor}'`,
    );
    expect(row!.previous_score).toBe(67);
    // (90 * .20 + 75 * .15 + 50 * .10) / .45 = 76.1
    expect(row!.overall_score).toBe(76);
    expect(row!.h).toBe(2);
  });
});
