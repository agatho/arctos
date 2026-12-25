// [OP-409] Real route-chain test for the predictive-risk model routes under
// the runtime role grc_app.
//
// THE DEFECT. "Train" set the model to "training" and answered "queued";
// nothing ever trained it. "Predict" answered "queued" and wrote nothing.
// The ERM train route stored invented metrics (r2 0.73, sampleSize 0).
//
// WHAT THIS TEST PROVES: an unsupported algorithm is refused; the KRI trend
// model trains on this organisation's measurements only and writes a
// threshold-breach prediction; the ERM train route refuses with 501.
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
let kriId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

async function call(
  route: "models" | "train" | "predict" | "erm-train",
  id: string,
  body?: unknown,
): Promise<Response> {
  const mod = (route === "models"
    ? await import("@/app/api/v1/predictive-risk/models/route")
    : route === "train"
      ? await import("@/app/api/v1/predictive-risk/models/[id]/train/route")
      : route === "predict"
        ? await import("@/app/api/v1/predictive-risk/models/[id]/predict/route")
        : await import("@/app/api/v1/erm/predictions/train/route")) as unknown as Record<
    string,
    Handler
  >;
  const url =
    route === "models"
      ? "http://localhost/api/v1/predictive-risk/models"
      : route === "erm-train"
        ? "http://localhost/api/v1/erm/predictions/train"
        : `http://localhost/api/v1/predictive-risk/models/${id}/${route}`;
  const req = new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const routeCtx =
    route === "train" || route === "predict"
      ? { params: Promise.resolve({ id }) }
      : undefined;
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req, routeCtx),
  )) as Response;
}

async function createModel(algorithm: string): Promise<string> {
  const res = await call("models", "", {
    name: `OP409 ${algorithm}`,
    modelType: "trend_forecast",
    algorithm,
    targetMetric: "kri_value",
    inputFeatures: [{ feature: "value", source: "kri_measurement" }],
    trainingConfig: {
      windowDays: 365,
      minSamples: 10,
      retrainFrequencyDays: 7,
    },
  });
  expect(res.status, await res.clone().text()).toBe(201);
  return ((await res.json()) as { data: { id: string } }).data.id;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-409 KRI trend model: training and prediction", () => {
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
      VALUES ('erm', 'ERM', 'ERM', 1) ON CONFLICT DO NOTHING`);
    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP409 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP409 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op409-${suffix}@test.dev', 'OP409 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'erm', 'enabled', true);`);
    const kri = (org: string) =>
      one(`INSERT INTO kri (org_id, name, direction, threshold_green,
             threshold_yellow, threshold_red, current_value)
           VALUES ('${org}', 'Open critical patches', 'asc', 10, 20, 30, 24)
           RETURNING id`);
    kriId = await kri(orgId);
    const foreignKri = await kri(otherOrgId);
    // Twelve monthly measurements rising by two per month (4 -> 26), and
    // the same count for a KRI of another organisation.
    for (const [id, org] of [
      [kriId, orgId],
      [foreignKri, otherOrgId],
    ]) {
      await suClient.unsafe(`
        INSERT INTO kri_measurement (kri_id, org_id, value, measured_at)
        SELECT '${id}', '${org}', 4 + 2 * g + (g % 2) * 0.4,
               now() - make_interval(days => 30 * (11 - g))
          FROM generate_series(0, 11) g`);
    }

    h.sessionUserId = userId;
    h.sessionEmail = `op409-${suffix}@test.dev`;
    h.sessionName = "OP409 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "risk_prediction",
        "risk_prediction_model",
        "kri_measurement",
        "kri",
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

  it("refuses to train an algorithm that does not exist here", async () => {
    const id = await createModel("arima");
    expect((await call("train", id)).status).toBe(422);
  });

  it("trains on the organisation's KRI history and predicts a breach", async () => {
    const id = await createModel("linear_trend");
    const trained = await call("train", id);
    expect(trained.status, await trained.clone().text()).toBe(200);
    const model = (
      (await trained.json()) as {
        data: {
          status: string;
          trainingSamples: number;
          accuracy: string | null;
        };
      }
    ).data;
    // Only the twelve measurements of this organisation.
    expect(model).toMatchObject({ status: "active", trainingSamples: 12 });
    expect(Number(model.accuracy)).toBeGreaterThan(80);

    const predicted = await call("predict", id, { horizonDays: 90 });
    expect(predicted.status, await predicted.clone().text()).toBe(201);
    const [row] = await suClient.unsafe<
      Array<{
        predicted: string;
        probability: string;
        level: string;
        trend: string;
      }>
    >(`SELECT predicted_value AS predicted, escalation_probability AS probability,
              risk_level AS level, trend_direction AS trend
         FROM risk_prediction WHERE model_id = '${id}' AND is_active`);
    // About 26 today plus two per month for three months.
    expect(Number(row!.predicted)).toBeGreaterThan(30);
    expect(Number(row!.probability)).toBeGreaterThan(70);
    expect(row).toMatchObject({ level: "high", trend: "increasing" });
  });

  it("no longer invents escalation model metrics", async () => {
    expect((await call("erm-train", "")).status).toBe(501);
  });
});
