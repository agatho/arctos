// [OP-377] Real route-chain test for the TPRM exit plan, sub-processor and
// SLA routes under the non-superuser runtime role grc_app.
//
// THE DEFECTS. The create routes inserted the vendor id from the request:
// row-level security filters reads, not foreign-key checks, so another
// organisation's vendor (and contract) was accepted. vendor_manager, the
// role that owns TPRM, was refused. Lists reported the page length as the
// total, and no view showed SLAs across vendors.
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
let vendorId = "";
let foreignVendorId = "";
let foreignContractId = "";
let slaOkId = "";
let slaBreachId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

async function call(
  load: () => Promise<unknown>,
  method: string,
  path: string,
  body?: unknown,
) {
  const mod = (await load()) as Record<string, Handler>;
  const req = new Request(`http://localhost/api/v1/tprm/${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req),
  )) as Response;
}

const exitRoute = () => import("@/app/api/v1/tprm/exit-plans/route");
const subRoute = () => import("@/app/api/v1/tprm/sub-processors/route");
const slaDefRoute = () => import("@/app/api/v1/tprm/sla-definitions/route");
const slaMeasRoute = () => import("@/app/api/v1/tprm/sla-measurements/route");
const monitorRoute = () => import("@/app/api/v1/tprm/sla-monitoring/route");

describe("OP-377 TPRM exit plans, sub-processors and SLA monitoring under grc_app", () => {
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

    const ids: string[] = [];
    for (const name of ["OP377 Org", "OP377 Other Org"]) {
      const [o] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      ids.push(o!.id);
    }
    [orgId, otherOrgId] = ids as [string, string];
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op377-${suffix}@test.dev', 'OP377 Vendor Manager', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'vendor_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'tprm', 'enabled', true);`);
    const [v] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO vendor (org_id, name) VALUES ('${orgId}', 'Hosting provider') RETURNING id`,
    );
    vendorId = v!.id;
    const [fv] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO vendor (org_id, name) VALUES ('${otherOrgId}', 'Foreign vendor') RETURNING id`,
    );
    foreignVendorId = fv!.id;
    const [fc] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO contract (org_id, vendor_id, title)
       VALUES ('${otherOrgId}', '${foreignVendorId}', 'Foreign contract') RETURNING id`,
    );
    foreignContractId = fc!.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op377-${suffix}@test.dev`;
    h.sessionName = "OP377 Vendor Manager";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "vendor_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "vendor_sla_measurement",
        "vendor_sla_definition",
        "vendor_sub_processor",
        "vendor_exit_plan",
        "contract",
        "vendor",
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

  it("refuses another organisation's vendor on every create route", async () => {
    const exit = await call(
      exitRoute,
      "POST",
      `exit-plans?vendorId=${foreignVendorId}`,
      {
        transitionApproach: "in_house",
      },
    );
    expect(exit.status).toBe(404);
    const sub = await call(
      subRoute,
      "POST",
      `sub-processors?vendorId=${foreignVendorId}`,
      {
        name: "Backup storage",
      },
    );
    expect(sub.status).toBe(404);
    const def = await call(slaDefRoute, "POST", "sla-definitions", {
      vendorId: foreignVendorId,
      metricName: "Availability",
      metricType: "availability",
      targetValue: 99.9,
      unit: "percent",
      measurementPeriod: "monthly",
    });
    expect(def.status).toBe(404);
    const contract = await call(slaDefRoute, "POST", "sla-definitions", {
      vendorId,
      contractId: foreignContractId,
      metricName: "Availability",
      metricType: "availability",
      targetValue: 99.9,
      unit: "percent",
      measurementPeriod: "monthly",
    });
    expect(contract.status).toBe(422);

    const [n] = await suClient.unsafe<{ n: number }[]>(
      `SELECT (SELECT count(*) FROM vendor_exit_plan WHERE vendor_id = '${foreignVendorId}')
            + (SELECT count(*) FROM vendor_sub_processor WHERE vendor_id = '${foreignVendorId}')
            + (SELECT count(*) FROM vendor_sla_definition WHERE vendor_id = '${foreignVendorId}') AS n`,
    );
    expect(Number(n!.n)).toBe(0);
  });

  it("lets the vendor manager create and list across vendors", async () => {
    const exit = await call(
      exitRoute,
      "POST",
      `exit-plans?vendorId=${vendorId}`,
      {
        transitionApproach: "alternative_vendor",
        terminationNoticeDays: 90,
        reviewCycleMonths: 6,
      },
    );
    expect(exit.status, await exit.clone().text()).toBe(201);
    const plan = ((await exit.json()) as { data: { nextReviewDate: string } })
      .data;
    expect(plan.nextReviewDate).not.toBeNull();

    const sub = await call(
      subRoute,
      "POST",
      `sub-processors?vendorId=${vendorId}`,
      {
        name: "Backup storage",
        hostingCountry: "us",
      },
    );
    expect(sub.status, await sub.clone().text()).toBe(201);

    const list = await call(exitRoute, "GET", "exit-plans");
    expect(list.status, await list.clone().text()).toBe(200);
    const json = (await list.json()) as {
      data: Array<{ vendorName: string }>;
      pagination: { total: number };
    };
    expect(json.pagination.total).toBe(1);
    expect(json.data[0]!.vendorName).toBe("Hosting provider");

    const subs = (await (
      await call(subRoute, "GET", "sub-processors")
    ).json()) as {
      data: Array<{ vendorName: string; hostingCountry: string }>;
    };
    expect(subs.data[0]).toMatchObject({
      vendorName: "Hosting provider",
      hostingCountry: "us",
    });
  });

  it("shows breached SLAs first, with the breaches of the last year", async () => {
    for (const [name, target] of [
      ["Availability", 99.9],
      ["Uptime of the backup service", 99.5],
    ] as const) {
      const res = await call(slaDefRoute, "POST", "sla-definitions", {
        vendorId,
        metricName: name,
        metricType: "availability",
        targetValue: target,
        unit: "percent",
        measurementPeriod: "monthly",
      });
      expect(res.status, await res.clone().text()).toBe(201);
      const id = ((await res.json()) as { data: { id: string } }).data.id;
      if (name === "Availability") slaOkId = id;
      else slaBreachId = id;
    }
    const measure = (id: string, start: string, end: string, value: number) =>
      call(slaMeasRoute, "POST", "sla-measurements", {
        slaDefinitionId: id,
        periodStart: start,
        periodEnd: end,
        actualValue: value,
      });
    const today = new Date();
    const ym = (back: number) => {
      const d = new Date(
        Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1),
      );
      const e = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
      return [
        d.toISOString().slice(0, 10),
        e.toISOString().slice(0, 10),
      ] as const;
    };
    expect((await measure(slaOkId, ...ym(1), 99.95)).status).toBe(201);
    expect((await measure(slaBreachId, ...ym(2), 99.7)).status).toBe(201);
    expect((await measure(slaBreachId, ...ym(1), 97.0)).status).toBe(201);
    const [s, e] = ym(1);
    expect((await measure(slaOkId, e, s, 99)).status).toBe(422);

    const res = await call(monitorRoute, "GET", "sla-monitoring");
    expect(res.status, await res.clone().text()).toBe(200);
    const { data } = (await res.json()) as {
      data: Array<{
        id: string;
        vendorName: string;
        latest: { isMet: boolean; breachSeverity: string | null };
        measured12m: number;
        breaches12m: number;
      }>;
    };
    expect(data.map((d) => d.id)).toEqual([slaBreachId, slaOkId]);
    expect(data[0]).toMatchObject({
      vendorName: "Hosting provider",
      latest: { isMet: false, breachSeverity: "minor" },
      measured12m: 2,
      breaches12m: 1,
    });
    expect(data[1]!.latest.isMet).toBe(true);
  });
});
