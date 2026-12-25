// [OP-354] Real route-chain test for the last two change paths OP-354 listed
// as missing, under the runtime role grc_app.
//
// THE DEFECT. `updateAuditorProfileSchema` lay unused: no route changed an
// auditor profile after it was created. `sox_walkthrough.reviewed_by` and
// `reviewed_at` had no writer (left open by OP-407): no walkthrough could
// ever be signed off.
//
// WHAT THIS TEST PROVES:
//   * PATCH /audit-mgmt/auditor-profiles/:id changes only the fields sent
//     (a team change keeps the capacity: under Zod 4 a derived `.partial()`
//     schema would have reset it to the default 1600), clears fields with
//     null, refuses an empty body, a changed user and a non-admin, and does
//     not reach another organisation's profile;
//   * POST /ics/sox/walkthroughs/:id/review is refused to the performer
//     (403), signs the walkthrough off for another person, and refuses a
//     second review (409, invalid transition); the list shows the reviewer.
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
let otherOrgId = "";
let adminId = "";
let auditorId = "";
let foreignUserId = "";
let profileId = "";
let foreignProfileId = "";
let controlId = "";
let foreignWalkthroughId = "";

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

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

function actAs(userId: string, name: string, role: string): void {
  h.sessionUserId = userId;
  h.sessionEmail = `${name}-${suffix}@test.dev`;
  h.sessionName = name;
  h.currentOrgId = orgId;
  h.roles = [{ orgId, role }];
}

type Handler = (req: Request, ctx?: unknown) => Promise<Response>;

async function call(
  modulePath: string,
  method: "GET" | "POST" | "PATCH",
  url: string,
  body?: unknown,
  params?: Record<string, string>,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const mod = (await import(modulePath)) as Record<string, Handler>;
  const req = new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req, params ? { params: Promise.resolve(params) } : undefined),
  )) as Response;
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  await drainAfterCallbacks();
  return { status: res.status, json };
}

const PROFILE = "@/app/api/v1/audit-mgmt/auditor-profiles/[id]/route";
const REVIEW = "@/app/api/v1/ics/sox/walkthroughs/[id]/review/route";
const WALKTHROUGHS = "@/app/api/v1/ics/sox/walkthroughs/route";

function patchProfile(id: string, body: unknown) {
  return call(
    PROFILE,
    "PATCH",
    `http://localhost/api/v1/audit-mgmt/auditor-profiles/${id}`,
    body,
    { id },
  );
}

function review(id: string) {
  return call(
    REVIEW,
    "POST",
    `http://localhost/api/v1/ics/sox/walkthroughs/${id}/review`,
    {},
    { id },
  );
}

describe("OP-354 auditor profile update and SOX walkthrough review", () => {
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
      VALUES ('audit', 'Audit', 'Audit', 5), ('ics', 'ICS', 'ICS', 4)
      ON CONFLICT DO NOTHING`);

    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP354s Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP354s Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    adminId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op354s-admin-${suffix}@test.dev', 'OP354 Admin', 'x') RETURNING id`);
    auditorId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op354s-auditor-${suffix}@test.dev', 'OP354 Auditor', 'x') RETURNING id`);
    foreignUserId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op354s-foreign-${suffix}@test.dev', 'OP354 Foreign', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${adminId}', '${orgId}', 'admin'),
        ('${auditorId}', '${orgId}', 'auditor'),
        ('${foreignUserId}', '${otherOrgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${orgId}', 'audit', 'enabled', true),
        ('${orgId}', 'ics', 'enabled', true),
        ('${otherOrgId}', 'ics', 'enabled', true);`);

    profileId = await one(`INSERT INTO auditor_profile
        (org_id, user_id, seniority, available_hours_year, team, hourly_rate)
      VALUES ('${orgId}', '${auditorId}', 'senior', 1200, 'IT audit', 95)
      RETURNING id`);
    foreignProfileId = await one(`INSERT INTO auditor_profile
        (org_id, user_id, seniority)
      VALUES ('${otherOrgId}', '${foreignUserId}', 'staff') RETURNING id`);

    controlId =
      await one(`INSERT INTO control (org_id, title, control_type, assertions)
      VALUES ('${orgId}', 'Invoice approval', 'preventive', ARRAY['accuracy'])
      RETURNING id`);
    const foreignControl =
      await one(`INSERT INTO control (org_id, title, control_type)
      VALUES ('${otherOrgId}', 'Foreign control', 'preventive') RETURNING id`);
    foreignWalkthroughId = await one(`INSERT INTO sox_walkthrough
        (org_id, control_id, fiscal_year, narrative, performed_by, performed_at)
      VALUES ('${otherOrgId}', '${foreignControl}', 2026, 'Foreign',
              '${foreignUserId}', now())
      RETURNING id`);

    actAs(adminId, "OP354 Admin", "admin");
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "sox_walkthrough",
        "control",
        "auditor_profile",
        "work_item",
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
    const users = [adminId, auditorId, foreignUserId].filter(Boolean);
    if (users.length > 0) {
      await suClient.unsafe(
        `DELETE FROM "user" WHERE id IN (${users.map((u) => `'${u}'`).join(", ")})`,
      );
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("updates only the fields sent and clears with null", async () => {
    actAs(adminId, "OP354 Admin", "admin");
    const res = await patchProfile(profileId, {
      seniority: "manager",
      team: "Finance audit",
      skills: ["SAP", "IFRS"],
      notes: "Rotates to the finance team in Q3.",
    });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    const [row] = await suClient.unsafe<
      {
        seniority: string;
        team: string | null;
        available_hours_year: number;
        hourly_rate: string | null;
        skills: string[];
        notes: string | null;
      }[]
    >(`SELECT seniority, team, available_hours_year, hourly_rate, skills, notes
         FROM auditor_profile WHERE id = '${profileId}'`);
    expect(row).toMatchObject({
      seniority: "manager",
      team: "Finance audit",
      skills: ["SAP", "IFRS"],
      notes: "Rotates to the finance team in Q3.",
    });
    // Not sent, so unchanged: a derived `.partial()` schema reset it to 1600.
    expect(row!.available_hours_year).toBe(1200);
    expect(Number(row!.hourly_rate)).toBe(95);

    const cleared = await patchProfile(profileId, {
      team: null,
      hourlyRate: null,
      availableHoursYear: 1400,
    });
    expect(cleared.status, JSON.stringify(cleared.json)).toBe(200);
    const [after] = await suClient.unsafe<
      {
        team: string | null;
        hourly_rate: string | null;
        available_hours_year: number;
        notes: string | null;
      }[]
    >(`SELECT team, hourly_rate, available_hours_year, notes
         FROM auditor_profile WHERE id = '${profileId}'`);
    expect(after).toMatchObject({
      team: null,
      hourly_rate: null,
      available_hours_year: 1400,
      notes: "Rotates to the finance team in Q3.",
    });

    const detail = await call(
      PROFILE,
      "GET",
      `http://localhost/api/v1/audit-mgmt/auditor-profiles/${profileId}`,
      undefined,
      { id: profileId },
    );
    expect(detail.status).toBe(200);
    expect(detail.json.data).toMatchObject({
      name: "OP354 Auditor",
      seniority: "manager",
      hourlyRate: null,
    });

    const audit = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM audit_log
        WHERE entity_type = 'auditor_profile' AND entity_id = '${profileId}'
          AND action = 'update'`,
    );
    expect(audit[0]!.n).toBeGreaterThanOrEqual(2);
  });

  it("refuses an empty body, a changed user, a non-admin and a foreign profile", async () => {
    actAs(adminId, "OP354 Admin", "admin");
    expect((await patchProfile(profileId, {})).status).toBe(422);
    expect(
      (await patchProfile(profileId, { userId: adminId, team: "x" })).status,
    ).toBe(422);
    expect(
      (await patchProfile(profileId, { availableHoursYear: 9000 })).status,
    ).toBe(422);
    expect(
      (await patchProfile(foreignProfileId, { team: "Taken over" })).status,
    ).toBe(404);
    const [foreign] = await suClient.unsafe<{ team: string | null }[]>(
      `SELECT team FROM auditor_profile WHERE id = '${foreignProfileId}'`,
    );
    expect(foreign!.team).toBeNull();

    actAs(auditorId, "OP354 Auditor", "auditor");
    expect(
      (await patchProfile(profileId, { availableHoursYear: 2500 })).status,
    ).toBe(403);
    const detail = await call(
      PROFILE,
      "GET",
      `http://localhost/api/v1/audit-mgmt/auditor-profiles/${profileId}`,
      undefined,
      { id: profileId },
    );
    expect(detail.status).toBe(200);
    // Same rule as the list: the hourly rate is for admin and CAE only.
    expect(detail.json.data).not.toHaveProperty("hourlyRate");
  });

  it("signs a walkthrough off once, never by its performer", async () => {
    actAs(adminId, "OP354 Admin", "admin");
    const created = await call(
      WALKTHROUGHS,
      "POST",
      "http://localhost/api/v1/ics/sox/walkthroughs",
      {
        controlId,
        fiscalYear: 2026,
        narrative: "Traced one invoice from receipt to approval.",
        controlDesignEffective: true,
      },
    );
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const walkthroughId = (created.json.data as { id: string }).id;

    const own = await review(walkthroughId);
    expect(own.status).toBe(403);
    expect(own.json.detailCode).toBe("segregation_of_duties");

    actAs(auditorId, "OP354 Auditor", "auditor");
    const ok = await review(walkthroughId);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    expect(ok.json.data).toMatchObject({ reviewedBy: auditorId });

    const again = await review(walkthroughId);
    expect(again.status).toBe(409);
    expect(again.json.detailCode).toBe("already_processed");

    const [row] = await suClient.unsafe<
      { reviewed_by: string; reviewed_at: Date | null }[]
    >(`SELECT reviewed_by, reviewed_at FROM sox_walkthrough
        WHERE id = '${walkthroughId}'`);
    expect(row!.reviewed_by).toBe(auditorId);
    expect(row!.reviewed_at).not.toBeNull();

    const list = await call(
      WALKTHROUGHS,
      "GET",
      "http://localhost/api/v1/ics/sox/walkthroughs?year=2026",
    );
    expect(list.status).toBe(200);
    const rows = list.json.data as Array<{
      id: string;
      performedByName: string | null;
      reviewedByName: string | null;
    }>;
    expect(rows.find((r) => r.id === walkthroughId)).toMatchObject({
      performedByName: "OP354 Admin",
      reviewedByName: "OP354 Auditor",
    });
    expect(rows.some((r) => r.id === foreignWalkthroughId)).toBe(false);
  });

  it("does not reach another organisation's walkthrough", async () => {
    actAs(auditorId, "OP354 Auditor", "auditor");
    expect((await review(foreignWalkthroughId)).status).toBe(404);
    const [row] = await suClient.unsafe<{ reviewed_at: Date | null }[]>(
      `SELECT reviewed_at FROM sox_walkthrough WHERE id = '${foreignWalkthroughId}'`,
    );
    expect(row!.reviewed_at).toBeNull();
  });
});
