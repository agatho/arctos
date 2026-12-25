// [OP-411] Real route-chain test for the auditor package report under the
// runtime role grc_app.
//
// THE DEFECT. "Generate auditor package" stored a snapshot and announced a
// notification when the package was ready; there was no package.
//
// WHAT THIS TEST PROVES: the report delivers the readiness checks and the
// open SoA gaps of this organisation, with the person responsible, and
// leaves out implemented entries and other organisations' gaps.
//
// Runs under APP_DATABASE_URL (grc_app, RLS live) like the other files in
// this directory — see vitest.rls.config.ts.
import ExcelJS from "exceljs";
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
let catalogId = "";
let controlCatalogId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

async function packageXlsx(): Promise<Response> {
  const mod =
    (await import("@/app/api/v1/reports/certification-readiness/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(
    "http://localhost/api/v1/reports/certification-readiness?format=xlsx&lang=en",
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET!(req),
  )) as Response;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-411 auditor package of the certification audit preparation", () => {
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
      VALUES ('isms', 'ISMS', 'ISMS', 5) ON CONFLICT DO NOTHING`);
    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP411 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP411 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op411-${suffix}@test.dev', 'OP411 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'isms', 'enabled', true);`);
    catalogId = await one(`INSERT INTO catalog (name, catalog_type, source)
      VALUES ('OP411 catalog ${suffix}', 'control', 'test') RETURNING id`);
    // soa_entry references control_catalog_entry; the reports read the
    // titles from catalog_entry. The seeds give both rows the same id.
    controlCatalogId = await one(`INSERT INTO control_catalog (name, source)
      VALUES ('OP411 controls ${suffix}', 'test') RETURNING id`);
    const entry = async (code: string, name: string) => {
      const id = await one(`INSERT INTO control_catalog_entry
          (catalog_id, code, title_de, level)
        VALUES ('${controlCatalogId}', '${code}', '${name}', 1) RETURNING id`);
      await suClient.unsafe(`INSERT INTO catalog_entry (id, catalog_id, code, name)
        VALUES ('${id}', '${catalogId}', '${code}', '${name}')`);
      return id;
    };
    const backup = await entry("T.8.13", "Information backup");
    const logging = await entry("T.8.15", "Logging");
    const policy = await entry("T.5.1", "Policies for information security");
    await suClient.unsafe(`
      INSERT INTO soa_entry (org_id, catalog_entry_id, applicability, implementation, responsible_id)
      VALUES ('${orgId}', '${backup}', 'applicable', 'not_implemented', '${userId}'),
             ('${orgId}', '${logging}', 'applicable', 'implemented', NULL),
             ('${otherOrgId}', '${policy}', 'applicable', 'not_implemented', NULL)`);

    h.sessionUserId = userId;
    h.sessionEmail = `op411-${suffix}@test.dev`;
    h.sessionName = "OP411 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "soa_entry",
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
    if (catalogId) {
      await suClient.unsafe(
        `DELETE FROM catalog_entry WHERE catalog_id = '${catalogId}'`,
      );
      await suClient.unsafe(`DELETE FROM catalog WHERE id = '${catalogId}'`);
    }
    if (controlCatalogId) {
      await suClient.unsafe(
        `DELETE FROM control_catalog WHERE id = '${controlCatalogId}'`,
      );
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

  it("delivers the readiness checks and only this organisation's open gaps", async () => {
    const res = await packageXlsx();
    expect(res.status, await res.clone().text()).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await res.arrayBuffer()) as never);
    const cells = wb.worksheets
      .flatMap((ws) => {
        const out: string[] = [];
        ws.eachRow((row) =>
          row.eachCell((c) => {
            out.push(String(c.value ?? ""));
          }),
        );
        return out;
      })
      .join("\n");
    expect(wb.worksheets.map((w) => w.name)).toContain(
      "Audit readiness checks",
    );
    expect(cells).toContain("T.8.13");
    expect(cells).toContain("OP411 admin");
    // Implemented and foreign entries are not gaps of this organisation.
    expect(cells).not.toContain("T.8.15");
    expect(cells).not.toContain("T.5.1");
  });
});
