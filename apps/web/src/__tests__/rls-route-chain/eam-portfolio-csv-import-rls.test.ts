// [OP-413] Real route-chain test for the application portfolio CSV import
// under the runtime role grc_app.
//
// THE DEFECT. The EAM import page had no CSV import; the card was removed in
// OP-395 because no route existed.
//
// WHAT THIS TEST PROVES: a file with an error is checked row by row and not
// imported at all; a valid file updates the organisation's application of
// the same name (case ignored), creates the new one with its portfolio
// record and leaves another organisation's application alone.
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

type Handler = (...args: unknown[]) => Promise<Response>;

async function importCsv(csv: string, dryRun = false) {
  const mod =
    (await import("@/app/api/v1/eam/applications/import/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request("http://localhost/api/v1/eam/applications/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ csv, dryRun }),
  });
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
  return {
    status: res.status,
    body: (await res.json()) as {
      data?: { create: number; update: number; errors: unknown[] };
      details?: { errors: Array<{ row: number }> };
    },
  };
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

const GOOD = [
  "Name;Lizenzmodell;TIME;Jährliche Kosten;Business value;Abteilung",
  "crm suite;SaaS;Investieren;12.000;4;Sales",
  "Payroll;on_premise;migrate;1.234,56;3;HR",
].join("\n");

describe("OP-413 application portfolio CSV import", () => {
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
      VALUES ('eam', 'EAM', 'EAM', 12) ON CONFLICT DO NOTHING`);
    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP413 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP413 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op413-${suffix}@test.dev', 'OP413 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'eam', 'enabled', true);`);
    // An application of this organisation and one of another organisation
    // with the same name.
    for (const org of [orgId, otherOrgId]) {
      await suClient.unsafe(`
        INSERT INTO architecture_element (org_id, name, layer, type)
        VALUES ('${org}', 'CRM Suite', 'application', 'application')`);
    }

    h.sessionUserId = userId;
    h.sessionEmail = `op413-${suffix}@test.dev`;
    h.sessionName = "OP413 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "application_portfolio",
        "architecture_element",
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
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("checks a file and refuses to import one with errors", async () => {
    const bad = `${GOOD}\nWiki;keep;;;;`;
    // With a byte order mark, as spreadsheet programs write it.
    const check = await importCsv(String.fromCharCode(0xfeff) + bad, true);
    expect(check.status).toBe(200);
    expect(check.body.data).toMatchObject({ create: 1, update: 1 });
    expect(check.body.data!.errors).toHaveLength(1);
    const refused = await importCsv(bad);
    expect(refused.status).toBe(422);
    expect(refused.body.details!.errors[0]!.row).toBe(4);
    const [n] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM application_portfolio WHERE org_id = '${orgId}'`,
    );
    expect(n!.n).toBe(0);
  });

  it("updates the organisation's application and creates the new one", async () => {
    const res = await importCsv(GOOD);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ create: 1, update: 1 });
    const rows = await suClient.unsafe<
      Array<{
        org: string;
        name: string;
        license: string | null;
        cost: string | null;
        dept: string | null;
      }>
    >(`SELECT e.org_id AS org, e.name, p.license_type AS license,
              p.annual_cost::text AS cost, e.department AS dept
         FROM architecture_element e
         LEFT JOIN application_portfolio p ON p.element_id = e.id
        WHERE e.org_id IN ('${orgId}', '${otherOrgId}')
        ORDER BY e.org_id = '${orgId}' DESC, e.name`);
    expect(
      rows.map((r) => [
        r.org === orgId,
        r.name,
        r.license,
        Number(r.cost),
        r.dept,
      ]),
    ).toEqual([
      [true, "CRM Suite", "saas", 12000, "Sales"],
      [true, "Payroll", "on_premise", 1234.56, "HR"],
      // The other organisation's application of the same name is untouched.
      [false, "CRM Suite", null, 0, null],
    ]);
  });
});
