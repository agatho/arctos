// [OP-508] Real route-chain test for GET /api/v1/calendar under grc_app.
//
// THE DEFECT. The page filed every event under the UTC day of its startAt in
// a grid keyed by UTC days as well; east of UTC each cell carried the
// previous day's key, so a control test of 6 October showed on the 7th. The
// titles were built in SQL with English prefixes ("DSR: access").
//
// WHAT THIS TEST PROVES: each source answers its calendar day — a SQL date as
// stored, a timestamp in the organisation's time zone (here New York, where
// a deadline of 02:30 UTC still falls on the previous day) — and its own
// title without a prefix.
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
import type { AggregatedCalendarEvent } from "@grc/shared";

import {
  db,
  requestClient,
  requestDbStorage,
  baseDb,
  type RequestDbStore,
} from "@grc/db";

const h = vi.hoisted(() => ({
  sessionUserId: "",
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
            email: null,
            name: "OP508 Viewer",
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
  // [OP-511] Collect and run what a route schedules with after(): dropping
  // it can leave a reserved connection unreleased and hang the cleanup.
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      h.afterCbs.push(fn);
    },
  };
});

const SU_URL = process.env.DATABASE_URL!; // [OP-170] enforced by setup-require-roles.ts
const suClient = postgres(SU_URL, { max: 1 });

const suffix = Date.now();
let orgId = "";
let userId = "";

function makeBaseStore(): RequestDbStore {
  return { db: baseDb, reserved: null, orgId: "", userId: "", released: true };
}

async function drainAfterCallbacks(): Promise<void> {
  for (const cb of h.afterCbs.splice(0)) {
    try {
      await cb();
    } catch {
      /* ignore */
    }
  }
}

describe("OP-508 calendar days and titles under grc_app", () => {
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
      VALUES ('ics', 'IKS', 'ICS', 4), ('dpms', 'DPMS', 'DPMS', 7)
      ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country, time_zone)
       VALUES ('OP508 Org ${suffix}', 'subsidiary', 'USA', 'America/New_York')
       RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op508-${suffix}@test.dev', 'OP508 Viewer', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'ics', 'enabled', true),
             ('${orgId}', 'dpms', 'enabled', true);`);

    const [ctl] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO control (org_id, title, control_type)
       VALUES ('${orgId}', 'Key management', 'preventive') RETURNING id`,
    );
    await suClient.unsafe(`
      INSERT INTO control_test (org_id, control_id, test_type, status, test_date)
      VALUES ('${orgId}', '${ctl!.id}', 'design_effectiveness', 'planned', '2026-10-06');
      INSERT INTO dsr (org_id, request_type, deadline, subject_name)
      VALUES ('${orgId}', 'access', '2026-10-22T02:30:00Z', 'Test Subject');
      INSERT INTO data_breach (org_id, title, detected_at)
      VALUES ('${orgId}', 'Lost laptop', '2026-10-20T01:00:00Z');`);

    h.sessionUserId = userId;
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "control_test",
        "control",
        "dsr",
        "data_breach",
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

  it("answers each event's day in the organisation's zone and its bare title", async () => {
    const { GET } = await import("@/app/api/v1/calendar/route");
    const req = new Request(
      "http://localhost/api/v1/calendar?from=2026-10-01T00:00:00Z&to=2026-11-01T00:00:00Z",
    );
    const res = (await requestDbStorage.run(makeBaseStore(), () =>
      GET(req),
    )) as Response;
    const body = (await res.json()) as { data: AggregatedCalendarEvent[] };
    expect(res.status, JSON.stringify(body)).toBe(200);

    const byType = Object.fromEntries(body.data.map((e) => [e.eventType, e]));

    // A SQL date stays the day it is, whatever the zone.
    expect(byType.control_test).toMatchObject({
      title: "Key management",
      day: "2026-10-06",
      allDay: true,
      detail: "design_effectiveness",
    });
    // 02:30 UTC on the 22nd is the evening of the 21st in New York.
    expect(byType.dsr_deadline).toMatchObject({
      title: "access",
      day: "2026-10-21",
      allDay: false,
    });
    // 72 hours after 01:00 UTC on the 20th: 21:00 on the 22nd in New York.
    expect(byType.breach_deadline).toMatchObject({
      title: "Lost laptop",
      day: "2026-10-22",
      allDay: false,
    });
    for (const e of body.data) {
      expect(e.title).not.toMatch(/^(DSR|Breach 72h|Test|Finding Due):/);
    }
  });
});
