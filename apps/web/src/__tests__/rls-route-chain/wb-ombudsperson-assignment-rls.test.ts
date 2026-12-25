// [OP-399] Real route-chain test for ombudsperson case assignments under
// the non-superuser runtime role grc_app.
//
// THE DEFECT. The ombudsperson role saw and handled every case of the
// organisation; the assignment and activity tables had no route. A case
// could be handed to any user id, also one of another organisation.
//
// WHAT THIS TEST PROVES: the officer assigns cases (read or handle, with
// expiry) to ombudspersons of the organisation; an ombudsperson reaches
// assigned cases only, acts only with a handle assignment, loses access on
// revocation or expiry, and every access is recorded.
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
const cases: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

function as(who: "officer" | "ombud" | "ombud2", role: string) {
  h.sessionUserId = u[who]!;
  h.sessionEmail = `op399-${who}-${suffix}@test.dev`;
  h.sessionName = `OP399 ${who}`;
  h.currentOrgId = orgId;
  h.roles = [{ orgId, role }];
}

const routes: Record<string, () => Promise<unknown>> = {
  list: () => import("@/app/api/v1/whistleblowing/cases/route"),
  case: () => import("@/app/api/v1/whistleblowing/cases/[id]/route"),
  acknowledge: () =>
    import("@/app/api/v1/whistleblowing/cases/[id]/acknowledge/route"),
  assignCase: () =>
    import("@/app/api/v1/whistleblowing/cases/[id]/assign/route"),
  assignments: () =>
    import("@/app/api/v1/whistleblowing/ombudsperson-assignments/route"),
  revoke: () =>
    import("@/app/api/v1/whistleblowing/ombudsperson-assignments/[id]/revoke/route"),
  activity: () =>
    import("@/app/api/v1/whistleblowing/ombudsperson-activity/route"),
};

async function call(
  route: keyof typeof routes,
  method: string,
  opts: { id?: string; body?: unknown; query?: string } = {},
) {
  const mod = (await routes[route]!()) as Record<string, Handler>;
  const req = new Request(`http://localhost/api/v1/x${opts.query ?? ""}`, {
    method,
    headers: { "content-type": "application/json" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const ctx = opts.id
    ? { params: Promise.resolve({ id: opts.id }) }
    : undefined;
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req, ctx),
  )) as Response;
}

async function listIds(): Promise<string[]> {
  const res = await call("list", "GET");
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { data: Array<{ id: string }> }).data
    .map((c) => c.id)
    .sort();
}

async function assign(caseId: string, scope: string, user = u.ombud) {
  return call("assignments", "POST", {
    body: {
      ombudspersonUserId: user,
      caseId,
      scope,
      expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    },
  });
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

async function newCase(org: string, n: string): Promise<string> {
  const r = await one(
    `INSERT INTO wb_report (org_id, report_token, token_expires_at, category, description)
     VALUES ('${org}', 'op399-${n}-${suffix}', now() + interval '1 year', 'fraud', 'Report ${n}') RETURNING id`,
  );
  return one(
    `INSERT INTO wb_case (org_id, report_id, case_number, acknowledge_deadline, response_deadline)
     VALUES ('${org}', '${r}', 'WB399-${n}-${String(suffix).slice(-6)}', now() + interval '7 days', now() + interval '3 months') RETURNING id`,
  );
}

describe("OP-399 the ombudsperson reaches assigned cases only", () => {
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
      VALUES ('whistleblowing', 'Hinweisgebersystem', 'Whistleblowing', 12)
      ON CONFLICT DO NOTHING`);

    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP399 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP399 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    for (const who of ["officer", "ombud", "ombud2", "outsider"]) {
      u[who] = await one(`INSERT INTO "user" (email, name, password_hash)
        VALUES ('op399-${who}-${suffix}@test.dev', 'OP399 ${who}', 'x') RETURNING id`);
    }
    userId = u.officer!;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${u.officer}', '${orgId}', 'whistleblowing_officer'),
        ('${u.ombud}', '${orgId}', 'ombudsperson'),
        ('${u.ombud2}', '${orgId}', 'ombudsperson'),
        ('${u.outsider}', '${otherOrgId}', 'ombudsperson');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'whistleblowing', 'enabled', true);`);
    cases.a = await newCase(orgId, "a");
    cases.b = await newCase(orgId, "b");
    cases.c = await newCase(orgId, "c");
    // An assignment that has run out.
    await suClient.unsafe(`
      INSERT INTO wb_ombudsperson_assignment (org_id, ombudsperson_user_id, case_id, scope, expires_at)
      VALUES ('${orgId}', '${u.ombud}', '${cases.c}', 'handle', now() - interval '1 day')`);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "wb_ombudsperson_activity",
        "wb_ombudsperson_assignment",
        "wb_case",
        "wb_report",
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

  it("an unassigned ombudsperson sees no case", async () => {
    as("ombud", "ombudsperson");
    expect(await listIds()).toEqual([]);
    expect((await call("case", "GET", { id: cases.a })).status).toBe(404);
    // The expired assignment gives no access either.
    expect((await call("case", "GET", { id: cases.c })).status).toBe(404);
  });

  it("only the officer assigns, and only ombudspersons of the organisation", async () => {
    as("ombud", "ombudsperson");
    expect((await assign(cases.a!, "read")).status).toBe(403);
    as("officer", "whistleblowing_officer");
    expect((await assign(cases.a!, "read", u.outsider)).status).toBe(422);
    expect((await assign(cases.a!, "read", userId)).status).toBe(422);
    expect(
      (
        await call("assignments", "POST", {
          body: {
            ombudspersonUserId: u.ombud,
            caseId: cases.a,
            scope: "read",
            expiresAt: "2020-01-01T00:00:00Z",
          },
        })
      ).status,
    ).toBe(422);
    const res = await assign(cases.a!, "read");
    expect(res.status, await res.clone().text()).toBe(201);
  });

  it("a read assignment shows the case but does not let the ombudsperson act", async () => {
    as("ombud", "ombudsperson");
    expect(await listIds()).toEqual([cases.a]);
    expect((await call("case", "GET", { id: cases.a })).status).toBe(200);
    expect((await call("case", "GET", { id: cases.b })).status).toBe(404);
    expect(
      (await call("acknowledge", "PUT", { id: cases.a, body: {} })).status,
    ).toBe(403);
    as("ombud2", "ombudsperson");
    expect(await listIds()).toEqual([]);
  });

  it("a handle assignment lets the ombudsperson act, and every access is recorded", async () => {
    as("officer", "whistleblowing_officer");
    expect((await assign(cases.a!, "handle")).status).toBe(201);
    as("ombud", "ombudsperson");
    const ack = await call("acknowledge", "PUT", { id: cases.a, body: {} });
    expect(ack.status, await ack.clone().text()).toBe(200);
    expect((await call("activity", "GET")).status).toBe(403);

    as("officer", "whistleblowing_officer");
    const res = await call("activity", "GET", { query: `?caseId=${cases.a}` });
    expect(res.status).toBe(200);
    const actions = (
      (await res.json()) as { data: Array<{ action: string }> }
    ).data
      .map((a) => a.action)
      .sort();
    expect(actions).toEqual(["acknowledge", "view_case"]);
  });

  it("revoking ends the access at once", async () => {
    as("officer", "whistleblowing_officer");
    const list = await call("assignments", "GET");
    const rows = (
      (await list.json()) as {
        data: Array<{ id: string; caseId: string; state: string }>;
      }
    ).data;
    const active = rows.find(
      (r) => r.caseId === cases.a && r.state === "active",
    );
    expect(active).toBeTruthy();
    expect((await call("revoke", "POST", { id: active!.id })).status).toBe(200);
    expect((await call("revoke", "POST", { id: active!.id })).status).toBe(409);
    as("ombud", "ombudsperson");
    expect((await call("case", "GET", { id: cases.a })).status).toBe(404);
  });

  it("a case is handed only to a handler of the organisation", async () => {
    as("officer", "whistleblowing_officer");
    expect(
      (
        await call("assignCase", "PUT", {
          id: cases.b,
          body: { assignedTo: u.outsider },
        })
      ).status,
    ).toBe(422);
    const ok = await call("assignCase", "PUT", {
      id: cases.b,
      body: { assignedTo: u.ombud2 },
    });
    expect(ok.status, await ok.clone().text()).toBe(200);
  });
});
