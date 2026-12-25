// [OP-401] Real route-chain test for the external-audit portal and the
// confinement of external auditors, under the runtime role grc_app.
//
// THE DEFECT. A member whose only role is external_auditor read every
// module through every GET route that calls withAuth() without roles; the
// sharing table built for them had no route.
//
// WHAT THIS TEST PROVES: the external auditor is refused on a generic read
// route; internal audit shares single records of the organisation with its
// external auditors; the auditor reads only those, every read is recorded,
// and revoking ends the access.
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
const u: Record<string, string> = {};
const rec: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

function as(who: string, role: string) {
  h.sessionUserId = u[who]!;
  h.sessionEmail = `op401-${who}-${suffix}@test.dev`;
  h.sessionName = `OP401 ${who}`;
  h.currentOrgId = orgId;
  h.roles = [{ orgId, role }];
}

const routes: Record<string, () => Promise<unknown>> = {
  risks: () => import("@/app/api/v1/risks/route"),
  shares: () => import("@/app/api/v1/external-audit/shares/route"),
  revoke: () => import("@/app/api/v1/external-audit/shares/[id]/revoke/route"),
  shared: () =>
    import("@/app/api/v1/external-audit/shared/[entityType]/[entityId]/route"),
  activity: () => import("@/app/api/v1/external-audit/activity/route"),
};

async function call(
  route: keyof typeof routes,
  method: string,
  opts: { params?: Record<string, string>; body?: unknown } = {},
) {
  const mod = (await routes[route]!()) as Record<string, Handler>;
  const req = new Request("http://localhost/api/v1/x", {
    method,
    headers: { "content-type": "application/json" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const ctx = opts.params
    ? { params: Promise.resolve(opts.params) }
    : undefined;
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req, ctx),
  )) as Response;
}

function share(entityType: string, entityId: string, externalUserId = u.ext) {
  return call("shares", "POST", {
    body: {
      externalUserId,
      entityType,
      entityId,
      expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    },
  });
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-401 external auditors read what is shared with them", () => {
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
      INSERT INTO module_definition (module_key, display_name_de, display_name_en, nav_order) VALUES
        ('audit', 'Audit', 'Audit', 8),
        ('erm', 'ERM', 'ERM', 2)
      ON CONFLICT DO NOTHING`);

    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP401 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP401 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    for (const who of ["auditor", "ext", "outsider"]) {
      u[who] = await one(`INSERT INTO "user" (email, name, password_hash)
        VALUES ('op401-${who}-${suffix}@test.dev', 'OP401 ${who}', 'x') RETURNING id`);
    }
    userId = u.auditor!;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${u.auditor}', '${orgId}', 'auditor'),
        ('${u.ext}', '${orgId}', 'external_auditor'),
        ('${u.outsider}', '${otherOrgId}', 'external_auditor');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${orgId}', 'audit', 'enabled', true),
        ('${orgId}', 'erm', 'enabled', true);`);
    rec.risk =
      await one(`INSERT INTO risk (org_id, title, risk_category, risk_source)
      VALUES ('${orgId}', 'Supplier concentration', 'operational', 'erm') RETURNING id`);
    rec.control = await one(`INSERT INTO control (org_id, title, control_type)
      VALUES ('${orgId}', 'Four-eyes payment release', 'preventive') RETURNING id`);
    rec.foreignRisk =
      await one(`INSERT INTO risk (org_id, title, risk_category, risk_source)
      VALUES ('${otherOrgId}', 'Foreign risk', 'operational', 'erm') RETURNING id`);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "external_auditor_activity",
        "external_auditor_share",
        "risk",
        "control",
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
    for (const id of Object.values(u)) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("an external auditor no longer reads the risk register", async () => {
    as("ext", "external_auditor");
    expect((await call("risks", "GET")).status).toBe(403);
    as("auditor", "auditor");
    expect((await call("risks", "GET")).status).toBe(200);
  });

  it("internal audit shares records of the organisation with its external auditors only", async () => {
    as("ext", "external_auditor");
    expect((await share("risk", rec.risk!)).status).toBe(403);
    as("auditor", "auditor");
    expect((await share("risk", rec.risk!, u.outsider)).status).toBe(422);
    expect((await share("risk", rec.risk!, userId)).status).toBe(422);
    expect((await share("risk", rec.foreignRisk!)).status).toBe(422);
    const res = await share("risk", rec.risk!);
    expect(res.status, await res.clone().text()).toBe(201);
  });

  it("the external auditor reads the shared record and nothing else, and the read is recorded", async () => {
    as("ext", "external_auditor");
    const mine = await call("shares", "GET");
    expect(mine.status).toBe(200);
    expect(
      (
        (await mine.json()) as { data: Array<{ entityTitle: string }> }
      ).data.map((s) => s.entityTitle),
    ).toEqual(["Supplier concentration"]);
    const ok = await call("shared", "GET", {
      params: { entityType: "risk", entityId: rec.risk! },
    });
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(((await ok.json()) as { data: { title: string } }).data.title).toBe(
      "Supplier concentration",
    );
    expect(
      (
        await call("shared", "GET", {
          params: { entityType: "control", entityId: rec.control! },
        })
      ).status,
    ).toBe(404);
    expect((await call("activity", "GET")).status).toBe(403);

    as("auditor", "auditor");
    const log = await call("activity", "GET");
    expect(
      (
        (await log.json()) as {
          data: Array<{ action: string; entityId: string }>;
        }
      ).data,
    ).toEqual([
      expect.objectContaining({ action: "view", entityId: rec.risk }),
    ]);
  });

  it("revoking ends the access", async () => {
    as("auditor", "auditor");
    const list = (await (await call("shares", "GET")).json()) as {
      data: Array<{ id: string; state: string }>;
    };
    const active = list.data.find((s) => s.state === "active")!;
    expect(
      (await call("revoke", "POST", { params: { id: active.id } })).status,
    ).toBe(200);
    as("ext", "external_auditor");
    expect(
      (
        await call("shared", "GET", {
          params: { entityType: "risk", entityId: rec.risk! },
        })
      ).status,
    ).toBe(404);
  });
});
