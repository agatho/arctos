// [OP-375] Real route-chain test for audit resource planning under the
// non-superuser runtime role grc_app:
//
//   GET  /api/v1/audit-mgmt/resource-planning?year=
//   GET  /api/v1/audit-mgmt/time-entries
//   POST /api/v1/audit-mgmt/time-entries
//
// THE DEFECT. The resource planning page was a placeholder, nothing showed
// planned hours against capacity, and no route logged worked hours: the
// actual hours of every allocation stayed 0.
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

let otherUserId = "";
let profileId = "";
const auditIds: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function call(
  mod: Record<string, Handler>,
  method: string,
  path: string,
  body?: unknown,
) {
  const req = new Request(`http://localhost/api/v1/audit-mgmt/${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req),
  )) as Response;
}

const planningRoute = () =>
  import("@/app/api/v1/audit-mgmt/resource-planning/route") as unknown as Promise<
    Record<string, Handler>
  >;
const timeRoute = () =>
  import("@/app/api/v1/audit-mgmt/time-entries/route") as unknown as Promise<
    Record<string, Handler>
  >;

function actAs(id: string) {
  h.sessionUserId = id;
  h.sessionEmail = `${id}@test.dev`;
  h.sessionName = "OP375 user";
  h.roles = [{ orgId, role: "auditor" }];
}

interface Planning {
  data: Array<{
    auditorId: string;
    availableHours: number;
    plannedHours: number;
    loggedHours: number;
    utilisation: number;
    allocations: Array<{
      auditTitle: string;
      plannedHours: number;
      actualHours: number;
      unscheduled: boolean;
    }>;
  }>;
  year: number;
}

async function planning(year: number): Promise<Planning> {
  const res = await call(
    await planningRoute(),
    "GET",
    `resource-planning?year=${year}`,
  );
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as Planning;
}

describe("OP-375 audit resource planning and time entries under grc_app", () => {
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
      VALUES ('audit', 'Audit', 'Audit', 3) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP375 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op375-a-${suffix}@test.dev', 'OP375 Auditor', 'x') RETURNING id`,
    );
    userId = u!.id;
    const [o] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op375-b-${suffix}@test.dev', 'OP375 Other', 'x') RETURNING id`,
    );
    otherUserId = o!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'auditor'), ('${otherUserId}', '${orgId}', 'auditor');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'audit', 'enabled', true);`);
    const [p] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO auditor_profile (org_id, user_id, seniority, available_hours_year)
       VALUES ('${orgId}', '${userId}', 'senior', 1000) RETURNING id`,
    );
    profileId = p!.id;

    for (const [key, start] of [
      ["this-year", "'2026-02-01'"],
      ["last-year", "'2025-05-01'"],
      ["unscheduled", "NULL"],
      ["not-allocated", "'2026-04-01'"],
    ] as const) {
      const [a] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO audit (org_id, title, planned_start)
         VALUES ('${orgId}', 'OP375 ${key}', ${start}) RETURNING id`,
      );
      auditIds[key] = a!.id;
    }
    for (const [key, hours] of [
      ["this-year", 100],
      ["last-year", 50],
      ["unscheduled", 20],
    ] as const) {
      await suClient.unsafe(
        `INSERT INTO audit_resource_allocation (org_id, audit_id, auditor_id, role, planned_hours)
         VALUES ('${orgId}', '${auditIds[key]}', '${profileId}', 'team_member', ${hours})`,
      );
    }

    h.currentOrgId = orgId;
    actAs(userId);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "audit_time_entry",
        "audit_resource_allocation",
        "auditor_profile",
        "audit",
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
    for (const id of [userId, otherUserId]) {
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("counts the hours planned on the year's audits against capacity", async () => {
    const { data, year } = await planning(2026);
    expect(year).toBe(2026);
    expect(data).toHaveLength(1);
    const row = data[0]!;
    expect(row.auditorId).toBe(profileId);
    expect(row.availableHours).toBe(1000);
    // The 2026 audit only; the unscheduled one is listed but not counted.
    expect(row.plannedHours).toBe(100);
    expect(row.utilisation).toBe(10);
    expect(row.allocations.map((a) => a.auditTitle).sort()).toEqual([
      "OP375 this-year",
      "OP375 unscheduled",
    ]);
    expect(
      row.allocations.find((a) => a.auditTitle === "OP375 unscheduled")!
        .unscheduled,
    ).toBe(true);

    expect((await planning(2025)).data[0]!.plannedHours).toBe(50);
  });

  it("logs hours and keeps the allocation's actual hours in step", async () => {
    for (const hours of [4, 2.5]) {
      const res = await call(await timeRoute(), "POST", "time-entries", {
        auditId: auditIds["this-year"],
        workDate: "2026-02-03",
        hours,
        description: "Interviews",
      });
      expect(res.status, await res.clone().text()).toBe(201);
    }
    const [alloc] = await suClient.unsafe<{ actual_hours: string }[]>(
      `SELECT actual_hours FROM audit_resource_allocation
        WHERE audit_id = '${auditIds["this-year"]}'`,
    );
    expect(Number(alloc!.actual_hours)).toBe(6.5);

    const row = (await planning(2026)).data[0]!;
    expect(row.loggedHours).toBe(6.5);
    expect(
      row.allocations.find((a) => a.auditTitle === "OP375 this-year")!
        .actualHours,
    ).toBe(6.5);

    const own = await call(await timeRoute(), "GET", "time-entries");
    const { data } = (await own.json()) as {
      data: Array<{ auditTitle: string }>;
    };
    expect(data).toHaveLength(2);
    expect(data[0]!.auditTitle).toBe("OP375 this-year");
  });

  it("refuses hours on an audit the auditor is not allocated to", async () => {
    const res = await call(await timeRoute(), "POST", "time-entries", {
      auditId: auditIds["not-allocated"],
      workDate: "2026-02-03",
      hours: 1,
    });
    expect(res.status).toBe(422);

    const future = await call(await timeRoute(), "POST", "time-entries", {
      auditId: auditIds["this-year"],
      workDate: "2999-01-01",
      hours: 1,
    });
    expect(future.status).toBe(422);
  });

  it("refuses hours from a user without an auditor profile", async () => {
    actAs(otherUserId);
    const res = await call(await timeRoute(), "POST", "time-entries", {
      auditId: auditIds["this-year"],
      workDate: "2026-02-03",
      hours: 1,
    });
    expect(res.status).toBe(403);
    const [n] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM audit_time_entry WHERE org_id = '${orgId}'`,
    );
    expect(n!.n).toBe(2);
  });
});
