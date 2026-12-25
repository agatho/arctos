// [OP-417] Real route-chain test for the connector health route under the
// runtime role grc_app.
//
// THE DEFECT. Health was derived from our own status column, then refused
// with 501; nothing was ever measured.
//
// WHAT THIS TEST PROVES: without a base URL there is nothing to check
// (422); an unreachable endpoint is recorded as unhealthy with the reason,
// as a reachability check that did not test credentials.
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

const conn: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function check(id: string): Promise<Response> {
  const mod =
    (await import("@/app/api/v1/connectors/[id]/health/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(`http://localhost/api/v1/connectors/${id}/health`, {
    method: "POST",
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req, { params: Promise.resolve({ id }) }),
  )) as Response;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-417 connector health measures reachability", () => {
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
      VALUES ('ics', 'ICS', 'ICS', 4) ON CONFLICT DO NOTHING`);
    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP417 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op417-${suffix}@test.dev', 'OP417 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'ics', 'enabled', true);`);
    const connector = (name: string, baseUrl: string | null) =>
      one(`INSERT INTO evidence_connector
             (org_id, name, connector_type, provider_key, auth_method, status, base_url)
           VALUES ('${orgId}', '${name}', 'aws', 'aws_iam', 'api_key', 'active',
                   ${baseUrl === null ? "NULL" : `'${baseUrl}'`})
           RETURNING id`);
    conn.noUrl = await connector("No endpoint", null);
    // A private address: refused by the SSRF guard, or (with private hosts
    // allowed) refused by the closed port. Unreachable either way.
    conn.private = await connector("Internal endpoint", "http://127.0.0.1:9");

    h.sessionUserId = userId;
    h.sessionEmail = `op417-${suffix}@test.dev`;
    h.sessionName = "OP417 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "connector_health_check",
        "evidence_connector",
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
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("needs a base URL to check", async () => {
    expect((await check(conn.noUrl!)).status).toBe(422);
  });

  it("records an unreachable endpoint as unhealthy, never as healthy", async () => {
    const res = await check(conn.private!);
    expect(res.status, await res.clone().text()).toBe(201);
    const row = (
      (await res.json()) as {
        data: {
          status: string;
          checkType: string;
          errorMessage: string | null;
          details: { credentialsTested: boolean };
        };
      }
    ).data;
    expect(row).toMatchObject({
      status: "unhealthy",
      checkType: "reachability",
      details: { credentialsTested: false },
    });
    expect(row.errorMessage).toBeTruthy();
    const [c] = await suClient.unsafe<{ health: string }[]>(
      `SELECT health_status AS health FROM evidence_connector WHERE id = '${conn.private}'`,
    );
    expect(c!.health).toBe("unhealthy");
  });
});
