// [OP-538] Real route-chain test, under the non-superuser runtime role
// grc_app (RLS forced), for the routes whose INSERT named columns their
// table does not have and therefore failed with 42703 on every call:
//
//   * POST /api/v1/bcms/erm-sync      (risk.inherent_score)
//   * POST /api/v1/ai-act/penalties   (ai_penalty.authority, created_by)
//   * POST /api/v1/ai-act/prohibited  (five Art. 5 flags, overall_result,
//                                      created_by)
//   * POST /api/v1/ai-act/qms         (accuracy/conformity/post-market
//                                      procedures, assessed_by, created_by)
//   * POST /api/v1/ai-act/corrective-actions (created_by)
//
// Each must now answer 201/200, write the row, and its list route must
// return the fields under the names the pages read.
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
let aiSystemId = "";
let crisisId = "";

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

type Handler = (req: Request) => Promise<Response>;

async function call(
  handler: Handler,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const req = new Request(`http://localhost/api/v1/${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    handler(req),
  )) as Response;
  const text = await res.text();
  return {
    status: res.status,
    json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
  };
}

describe("OP-538 INSERT column fixes under grc_app", () => {
  beforeAll(async () => {
    await suClient.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO grc_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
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
      VALUES ('isms', 'ISMS', 'ISMS', 2), ('bcms', 'BCMS', 'BCMS', 4)
      ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP538 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op538-${suffix}@test.dev', 'OP538 Risk Lead', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'isms', 'enabled', true),
             ('${orgId}', 'bcms', 'enabled', true);`);
    const [sys] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO ai_system (org_id, system_code, name, risk_classification, provider_or_deployer)
       VALUES ('${orgId}', 'OP538-${suffix}', 'Scoring model', 'high', 'provider')
       RETURNING id`,
    );
    aiSystemId = sys!.id;
    // A crisis scenario without its own likelihood: the sync recovers it
    // from the risk score (15 / impact 5 of a catastrophe = 3).
    const [crisis] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO crisis_scenario (org_id, name, category, severity, likelihood, risk_score)
       VALUES ('${orgId}', 'Data centre flood', 'natural_disaster',
               'level_4_catastrophe', NULL, 15)
       RETURNING id`,
    );
    crisisId = crisis!.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op538-${suffix}@test.dev`;
    h.sessionName = "OP538 Risk Lead";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "risk_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "crisis_scenario",
        "risk",
        "ai_penalty",
        "ai_prohibited_screening",
        "ai_provider_qms",
        "ai_corrective_action",
        "ai_system",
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

  it("BCMS ERM sync creates the risk with likelihood and impact from the scenario", async () => {
    const { POST } =
      (await import("@/app/api/v1/bcms/erm-sync/route")) as unknown as {
        POST: Handler;
      };
    const res = await call(POST, "POST", "bcms/erm-sync");
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect((res.json.data as { syncedCount: number }).syncedCount).toBe(1);
    const [row] = await suClient<
      {
        source: string;
        likelihood: number;
        impact: number;
        score: number;
        linked: boolean;
      }[]
    >`SELECT r.risk_source::text AS source, r.inherent_likelihood AS likelihood,
             r.inherent_impact AS impact, r.risk_score_inherent AS score,
             (c.erm_risk_id = r.id) AS linked
        FROM crisis_scenario c JOIN risk r ON r.id = c.erm_risk_id
       WHERE c.id = ${crisisId}`;
    expect(row).toEqual({
      source: "bcm",
      likelihood: 3,
      impact: 5,
      score: 15,
      linked: true,
    });
  });

  it("AI Act penalty: created, listed with `authority`", async () => {
    const route =
      (await import("@/app/api/v1/ai-act/penalties/route")) as unknown as {
        GET: Handler;
        POST: Handler;
      };
    const created = await call(route.POST, "POST", "ai-act/penalties", {
      authority: "Federal Network Agency",
      penalty_type: "fine",
      fine_amount: 25000,
      ai_system_id: aiSystemId,
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    expect(created.json.data).toMatchObject({
      authority: "Federal Network Agency",
      authority_name: "Federal Network Agency",
    });
    const list = await call(route.GET, "GET", "ai-act/penalties");
    expect(list.status).toBe(200);
    expect(
      (list.json.data as Array<{ authority: string }>).map((p) => p.authority),
    ).toEqual(["Federal Network Agency"]);
  });

  it("AI Act prohibited screening: flags stored in the Art. 5 columns, verdict derived", async () => {
    const route =
      (await import("@/app/api/v1/ai-act/prohibited/route")) as unknown as {
        GET: Handler;
        POST: Handler;
      };
    const created = await call(route.POST, "POST", "ai-act/prohibited", {
      ai_system_id: aiSystemId,
      emotion_recognition: true,
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const [stored] = await suClient<
      { emotion: boolean; biometric: boolean; prohibited: boolean }[]
    >`SELECT emotion_inference_workplace AS emotion,
             real_time_biometric_public AS biometric,
             has_prohibited_practice AS prohibited
        FROM ai_prohibited_screening WHERE org_id = ${orgId}`;
    expect(stored).toEqual({
      emotion: true,
      biometric: false,
      prohibited: true,
    });
    const list = await call(route.GET, "GET", "ai-act/prohibited");
    expect(list.status).toBe(200);
    expect((list.json.data as Array<Record<string, unknown>>)[0]).toMatchObject(
      {
        emotion_recognition: true,
        real_time_biometric: false,
        overall_result: "prohibited",
      },
    );
  });

  it("AI Act QMS: all ten procedures stored, accuracy under its API name", async () => {
    const route =
      (await import("@/app/api/v1/ai-act/qms/route")) as unknown as {
        GET: Handler;
        POST: Handler;
      };
    const created = await call(route.POST, "POST", "ai-act/qms", {
      ai_system_id: aiSystemId,
      accuracy_procedure: true,
      conformity_procedure: true,
      post_market_procedure: true,
      overall_maturity: 3,
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const list = await call(route.GET, "GET", "ai-act/qms");
    expect((list.json.data as Array<Record<string, unknown>>)[0]).toMatchObject(
      {
        accuracy_procedure: true,
        accuracy_robustness_procedure: true,
        conformity_procedure: true,
        post_market_procedure: true,
        overall_maturity: 3,
      },
    );
  });

  it("AI Act corrective action: created and assigned to its creator", async () => {
    const route =
      (await import("@/app/api/v1/ai-act/corrective-actions/route")) as unknown as {
        POST: Handler;
      };
    const created = await call(
      route.POST,
      "POST",
      "ai-act/corrective-actions",
      {
        title: "Retrain on balanced data",
        action_type: "corrective",
        priority: "high",
        ai_system_id: aiSystemId,
      },
    );
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    expect(created.json.data).toMatchObject({
      title: "Retrain on balanced data",
      assigned_to: userId,
      status: "open",
    });
  });
});
