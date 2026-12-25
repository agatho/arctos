// [OP-383] Real route-chain test for the deletion request lifecycle under the
// non-superuser runtime role grc_app:
//
//   POST /api/v1/dpms/deletion-requests                 (schedule check)
//   POST /api/v1/dpms/deletion-requests/[id]/transition
//
// THE DEFECT. Deletion requests could be created and never moved on: no
// route applied DELETION_TRANSITIONS. The create route accepted another
// organisation's retention schedule.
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
let approverId = "";
let scheduleId = "";
let foreignScheduleId = "";
let exceptionId = "";
let requestId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

async function create(body: unknown) {
  const mod =
    (await import("@/app/api/v1/dpms/deletion-requests/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request("http://localhost/api/v1/dpms/deletion-requests", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

async function move(body: Record<string, unknown>) {
  const mod =
    (await import("@/app/api/v1/dpms/deletion-requests/[id]/transition/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(
    `http://localhost/api/v1/dpms/deletion-requests/${requestId}/transition`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req, { params: Promise.resolve({ id: requestId }) }),
  )) as Response;
}

function actAs(id: string) {
  h.sessionUserId = id;
  h.sessionEmail = `${id}@test.dev`;
  h.sessionName = "OP383 DPO";
  h.roles = [{ orgId, role: "dpo" }];
}

async function status() {
  const [r] = await suClient.unsafe<
    {
      status: string;
      approved_by: string | null;
      verified_by: string | null;
      evidence_description: string | null;
      closed_at: Date | null;
    }[]
  >(
    `SELECT status, approved_by, verified_by, evidence_description, closed_at
       FROM deletion_request WHERE id = '${requestId}'`,
  );
  return r!;
}

describe("OP-383 deletion request lifecycle under grc_app", () => {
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
      VALUES ('dpms', 'Datenschutz', 'Data protection', 5) ON CONFLICT DO NOTHING`);

    const ids: string[] = [];
    for (const name of ["OP383 Org", "OP383 Other Org"]) {
      const [o] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      ids.push(o!.id);
    }
    [orgId, otherOrgId] = ids as [string, string];
    for (const who of ["creator", "approver"] as const) {
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op383-${who}-${suffix}@test.dev', 'OP383 ${who}', 'x') RETURNING id`,
      );
      await suClient.unsafe(
        `INSERT INTO user_organization_role (user_id, org_id, role)
         VALUES ('${u!.id}', '${orgId}', 'dpo')`,
      );
      if (who === "creator") userId = u!.id;
      else approverId = u!.id;
    }
    await suClient.unsafe(
      `INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
       VALUES ('${orgId}', 'dpms', 'enabled', true)`,
    );
    for (const org of [orgId, otherOrgId]) {
      const [s] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO retention_schedule
           (org_id, name, data_category, legal_basis_reference, retention_period_months, retention_start_event,
            responsible_id, deletion_method, affected_systems)
         VALUES ('${org}', 'Applicant files', 'applicant', 'Section 15 (4) AGG', 6, 'purpose_fulfilled',
                 '${userId}', 'manual', '[]')
         RETURNING id`,
      );
      if (org === orgId) scheduleId = s!.id;
      else foreignScheduleId = s!.id;
    }

    h.currentOrgId = orgId;
    actAs(userId);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "deletion_request",
        "retention_exception",
        "retention_schedule",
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
    for (const id of [userId, approverId]) {
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("refuses another organisation's retention schedule", async () => {
    const res = await create({
      scheduleId: foreignScheduleId,
      title: "Applicant files 2025",
      dataCategory: "applicant",
    });
    expect(res.status).toBe(404);
  });

  it("is approved by someone other than its creator", async () => {
    const res = await create({
      scheduleId,
      title: "Applicant files 2025",
      dataCategory: "applicant",
      recordCountEstimate: 340,
    });
    expect(res.status, await res.clone().text()).toBe(201);
    requestId = ((await res.json()) as { data: { id: string } }).data.id;

    expect((await move({ to: "pending_approval" })).status).toBe(200);
    expect((await move({ to: "approved" })).status).toBe(403);
    expect((await status()).status).toBe("pending_approval");
  });

  it("is blocked by a legal hold placed after its creation", async () => {
    const [ex] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO retention_exception
         (org_id, schedule_id, reason, description, expires_at, responsible_id, status)
       VALUES ('${orgId}', '${scheduleId}', 'litigation_hold', 'Pending labour court case',
               now() + interval '1 year', '${userId}', 'active')
       RETURNING id`,
    );
    exceptionId = ex!.id;
    actAs(approverId);
    const blocked = await move({ to: "approved" });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({
      code: "retention_exception_active",
    });

    await suClient.unsafe(
      `UPDATE retention_exception SET status = 'released' WHERE id = '${exceptionId}'`,
    );
    expect((await move({ to: "approved" })).status).toBe(200);
    expect((await status()).approved_by).toBe(approverId);
  });

  it("is verified with evidence before it can be closed", async () => {
    expect((await move({ to: "deletion_in_progress" })).status).toBe(200);
    expect((await move({ to: "closed" })).status).toBe(409);
    expect((await move({ to: "verified" })).status).toBe(422);
    const ok = await move({
      to: "verified",
      verificationMethod: "spot_check",
      evidenceDescription:
        "Ten sampled applicant records are gone from the HR system.",
    });
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect((await move({ to: "closed" })).status).toBe(200);
    const row = await status();
    expect(row.status).toBe("closed");
    expect(row.verified_by).toBe(approverId);
    expect(row.evidence_description).toContain("Ten sampled");
    expect(row.closed_at).not.toBeNull();
  });
});
