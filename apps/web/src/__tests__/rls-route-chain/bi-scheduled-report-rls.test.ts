// [OP-357] Real route-chain test for POST /api/v1/bi-reports/scheduled and
// PATCH /api/v1/bi-reports/scheduled/[id] under the non-superuser runtime
// role grc_app.
//
// THE DEFECT. The worker's bi-report-scheduler selects schedules with
// `is_active AND next_run_at <= now`. Neither route wrote next_run_at, so it
// stayed NULL on every schedule created through the product, the comparison
// was never true, and no scheduled report ever ran.
//
// WHAT THIS TEST PROVES:
//   * create stores a first due date one period ahead (weekly: seven days);
//   * changing the frequency restarts the cycle (daily: one day);
//   * re-saving without a frequency change keeps the stored date;
//   * a row with no due date gets one on its next save.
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
const DAY_MS = 24 * 60 * 60 * 1000;
let orgId = "";
let userId = "";
let reportId = "";
let scheduleId = "";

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

async function storedNextRun(id: string): Promise<Date | null> {
  const [row] = await suClient.unsafe<{ next_run_at: Date | null }[]>(
    `SELECT next_run_at FROM bi_scheduled_report WHERE id = '${id}'`,
  );
  return row!.next_run_at;
}

async function patch(id: string, body: Record<string, unknown>) {
  const { PATCH } =
    await import("@/app/api/v1/bi-reports/scheduled/[id]/route");
  const req = new Request(
    `http://localhost/api/v1/bi-reports/scheduled/${id}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    PATCH(req, { params: Promise.resolve({ id }) }),
  )) as Response;
}

describe("OP-357 BI report schedules get a due date under grc_app", () => {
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
      VALUES ('reporting', 'Reporting', 'Reporting', 10) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP357 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op357-${suffix}@test.dev', 'OP357 Admin', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'reporting', 'enabled', true);`);

    const [r] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO bi_report (org_id, name) VALUES ('${orgId}', 'OP357 report') RETURNING id`,
    );
    reportId = r!.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op357-${suffix}@test.dev`;
    h.sessionName = "OP357 Admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "bi_scheduled_report",
        "bi_report",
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

  it("create stores the first due date one period ahead", async () => {
    const { POST } = await import("@/app/api/v1/bi-reports/scheduled/route");
    const before = Date.now();
    const req = new Request("http://localhost/api/v1/bi-reports/scheduled", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        reportId,
        name: "Weekly risk report",
        frequency: "weekly",
        recipientEmails: [`op357-${suffix}@test.dev`],
      }),
    });
    const res = (await requestDbStorage.run(makeBaseStore(), () =>
      POST(req),
    )) as Response;
    const json = (await res.json()) as { data?: { id: string } };
    expect(res.status, JSON.stringify(json)).toBe(201);
    scheduleId = json.data!.id;

    const next = await storedNextRun(scheduleId);
    expect(next).not.toBeNull();
    const delta = next!.getTime() - before;
    // Calendar days in local time: across a clock change the period is
    // 23 or 25 hours long, hence the two-hour tolerance.
    expect(delta).toBeGreaterThan(7 * DAY_MS - 2 * 60 * 60_000);
    expect(delta).toBeLessThan(7 * DAY_MS + 2 * 60 * 60_000);
  });

  it("a frequency change restarts the cycle; re-saving the name does not", async () => {
    const before = Date.now();
    const res = await patch(scheduleId, { frequency: "daily" });
    expect(res.status, await res.clone().text()).toBe(200);
    const afterChange = await storedNextRun(scheduleId);
    const delta = afterChange!.getTime() - before;
    expect(delta).toBeGreaterThan(DAY_MS - 2 * 60 * 60_000);
    expect(delta).toBeLessThan(DAY_MS + 2 * 60 * 60_000);

    const rename = await patch(scheduleId, {
      name: "Daily risk report",
      frequency: "daily",
      isActive: true,
    });
    expect(rename.status).toBe(200);
    expect((await storedNextRun(scheduleId))!.getTime()).toBe(
      afterChange!.getTime(),
    );
  });

  it("a schedule without a due date gets one on its next save", async () => {
    await suClient.unsafe(
      `UPDATE bi_scheduled_report SET next_run_at = NULL WHERE id = '${scheduleId}'`,
    );
    const res = await patch(scheduleId, { name: "Daily risk report (v2)" });
    expect(res.status).toBe(200);
    expect(await storedNextRun(scheduleId)).not.toBeNull();
  });
});
