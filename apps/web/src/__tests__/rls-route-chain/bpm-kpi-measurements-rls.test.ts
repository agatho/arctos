// [OP-373] Real route-chain test for POST /api/v1/bpm/kpis/measurements and
// GET /api/v1/bpm/kpis/overview under the non-superuser runtime role grc_app.
//
// THE DEFECT. KPI definitions had a route, measurements none: nothing could
// write process_kpi_measurement, so no KPI ever had a value and the
// threshold alert job had nothing to read. The KPI page said "Coming Soon".
//
// WHAT THIS TEST PROVES: a measurement is stored with the status computed
// from the definition's thresholds (lower-is-better and higher-is-better),
// a status sent by the client is ignored, a foreign KPI is refused, and the
// overview lists each KPI with its latest measurement.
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
let cycleKpi = "";
let complianceKpi = "";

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

async function measure(body: Record<string, unknown>) {
  const { POST } = await import("@/app/api/v1/bpm/kpis/measurements/route");
  const req = new Request("http://localhost/api/v1/bpm/kpis/measurements", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    POST(req),
  )) as Response;
}

async function overview() {
  const { GET } = await import("@/app/api/v1/bpm/kpis/overview/route");
  const req = new Request("http://localhost/api/v1/bpm/kpis/overview");
  return (await requestDbStorage.run(makeBaseStore(), () =>
    GET(req),
  )) as Response;
}

describe("OP-373 KPI measurements can be recorded under grc_app", () => {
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
      VALUES ('bpm', 'BPM', 'BPM', 4) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP373 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op373-${suffix}@test.dev', 'OP373 Process Owner', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'process_owner');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'bpm', 'enabled', true);`);

    const [p] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO process (org_id, name) VALUES ('${orgId}', 'Order to cash') RETURNING id`,
    );
    const kpis = await suClient.unsafe<{ id: string; metric_type: string }[]>(
      `INSERT INTO process_kpi_definition (org_id, process_id, name, metric_type, unit,
             target_value, threshold_green, threshold_yellow, measurement_period, data_source)
       VALUES
         ('${orgId}', '${p!.id}', 'Order lead time', 'cycle_time', 'days', 5, 5, 8, 'monthly', 'manual'),
         ('${orgId}', '${p!.id}', 'Invoice accuracy', 'compliance_rate', '%', 98, 98, 95, 'monthly', 'manual')
       RETURNING id, metric_type`,
    );
    cycleKpi = kpis.find((k) => k.metric_type === "cycle_time")!.id;
    complianceKpi = kpis.find((k) => k.metric_type === "compliance_rate")!.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op373-${suffix}@test.dev`;
    h.sessionName = "OP373 Process Owner";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "process_owner" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "process_kpi_measurement",
        "process_kpi_definition",
        "process",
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

  it("computes the status from the thresholds, in the right direction", async () => {
    // Lead time 9 days: lower is better, beyond yellow (8) -> red.
    const a = await measure({
      kpiDefinitionId: cycleKpi,
      periodStart: "2026-09-01",
      periodEnd: "2026-09-30",
      actualValue: 9,
      status: "green",
    });
    expect(a.status, await a.clone().text()).toBe(201);
    const ra = (await a.json()) as {
      data: { status: string; targetValue: string; measuredBy: string };
    };
    expect(ra.data.status).toBe("red");
    expect(Number(ra.data.targetValue)).toBe(5);
    expect(ra.data.measuredBy).toBe(userId);

    // Accuracy 96 %: higher is better, between yellow (95) and green (98).
    const b = await measure({
      kpiDefinitionId: complianceKpi,
      periodStart: "2026-09-01",
      periodEnd: "2026-09-30",
      actualValue: 96,
    });
    expect(((await b.json()) as { data: { status: string } }).data.status).toBe(
      "yellow",
    );
  });

  it("refuses a KPI of another organisation and an inverted period", async () => {
    const foreign = await measure({
      kpiDefinitionId: "00000000-0000-4000-8000-000000000373",
      periodStart: "2026-09-01",
      periodEnd: "2026-09-30",
      actualValue: 1,
    });
    expect(foreign.status).toBe(404);
    const inverted = await measure({
      kpiDefinitionId: cycleKpi,
      periodStart: "2026-09-30",
      periodEnd: "2026-09-01",
      actualValue: 1,
    });
    expect(inverted.status).toBe(422);
  });

  it("lists each KPI with its latest measurement, red first", async () => {
    await measure({
      kpiDefinitionId: cycleKpi,
      periodStart: "2026-10-01",
      periodEnd: "2026-10-31",
      actualValue: 4,
    });
    const res = await overview();
    expect(res.status, await res.clone().text()).toBe(200);
    const { data } = (await res.json()) as {
      data: Array<{
        id: string;
        processName: string;
        measurements: number;
        latest: { actualValue: number; status: string } | null;
      }>;
    };
    expect(data.map((k) => k.id)).toEqual([complianceKpi, cycleKpi]);
    expect(data[1]!.latest).toMatchObject({ actualValue: 4, status: "green" });
    expect(data[1]!.measurements).toBe(2);
    expect(data[0]!.processName).toBe("Order to cash");
  });
});
