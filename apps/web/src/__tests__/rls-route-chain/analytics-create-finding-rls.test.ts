// [OP-365] Real route-chain test for
// POST /api/v1/audit-mgmt/analytics/results/[id]/create-finding under the
// non-superuser runtime role grc_app.
//
// THE DEFECT. The route stored a crypto.randomUUID() as the result's
// finding_id and created nothing: the analytics screen showed a linked
// finding that did not exist anywhere.
//
// WHAT THIS TEST PROVES: the route creates the shared finding (with its work
// item), links the result to that finding, and refuses a second one.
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
let resultId = "";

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

async function createFinding(body: Record<string, unknown>) {
  const { POST } =
    await import("@/app/api/v1/audit-mgmt/analytics/results/[id]/create-finding/route");
  const req = new Request(
    `http://localhost/api/v1/audit-mgmt/analytics/results/${resultId}/create-finding`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    POST(req, { params: Promise.resolve({ id: resultId }) }),
  )) as Response;
}

describe("OP-365 analytics result creates a real finding under grc_app", () => {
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
       VALUES ('OP365 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op365-${suffix}@test.dev', 'OP365 Auditor', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'auditor');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'audit', 'enabled', true);`);

    const [imp] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO audit_analytics_import (org_id, name, file_name, schema_json, row_count, data_json)
       VALUES ('${orgId}', 'Payments Q3', 'payments.csv', '[]', 2, '[]') RETURNING id`,
    );
    const [res] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO audit_analytics_result (org_id, import_id, analysis_type, config_json, result_json, summary_json)
       VALUES ('${orgId}', '${imp!.id}', 'duplicates', '{}', '{}',
               '{"flaggedCount": 2, "totalAnalyzed": 120}') RETURNING id`,
    );
    resultId = res!.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op365-${suffix}@test.dev`;
    h.sessionName = "OP365 Auditor";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "auditor" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "audit_analytics_result",
        "audit_analytics_import",
        "finding",
        "work_item",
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

  it("creates the finding and links the result to it", async () => {
    const res = await createFinding({});
    expect(res.status, await res.clone().text()).toBe(201);
    const { data } = (await res.json()) as { data: { findingId: string } };

    const [row] = await suClient.unsafe<
      {
        title: string;
        severity: string;
        source: string;
        work_item_id: string | null;
        created_by: string;
        linked: string;
      }[]
    >(
      `SELECT f.title, f.severity, f.source, f.work_item_id, f.created_by,
              r.finding_id AS linked
         FROM finding f, audit_analytics_result r
        WHERE f.id = '${data.findingId}' AND r.id = '${resultId}'`,
    );
    expect(row, "the linked finding must exist").toBeDefined();
    expect(row!.linked).toBe(data.findingId);
    expect(row!.title).toContain("2 flagged items");
    expect(row!.severity).toBe("observation");
    expect(row!.source).toBe("audit");
    expect(row!.work_item_id).not.toBeNull();
    expect(row!.created_by).toBe(userId);
  });

  it("refuses a second finding for the same result", async () => {
    const res = await createFinding({});
    expect(res.status).toBe(409);
    const [n] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM finding WHERE org_id = '${orgId}'`,
    );
    expect(n!.n).toBe(1);
  });
});
