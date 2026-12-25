// [OP-527] Real route-chain test, under the runtime role grc_app, for the
// German catalog names.
//
// THE DEFECT. Catalog entries were bilingual, but the catalogs themselves had
// only an English `name`: every framework name in the German UI (catalog
// browser, activation, work queue, mappings, cross-framework gap, SoA diff,
// checklist import) stayed English.
//
// WHAT THIS TEST PROVES: the routes return the German name next to the
// English one (`nameDe`, `catalogNameDe`), the catalog search finds a
// catalog by its German name, routes with a `lang` parameter name the
// framework in that language, and the checklist import names a new checklist
// after the framework in the chosen language.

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
            name: "OP527 User",
            roles: h.roles,
          },
        }
      : null,
}));

vi.mock("@grc/auth/context", () => ({
  getCurrentOrgId: async () => h.currentOrgId || null,
}));

// Entity events race the connection release; every emitter is a no-op here.
vi.mock("@/lib/entity-events", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(actual).map((k) => [
      k,
      typeof actual[k] === "function" ? () => undefined : actual[k],
    ]),
  );
});

vi.mock("next/server", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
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
const SOURCE = `op527_framework_${suffix}`;
const TARGET = `op527_target_${suffix}`;
const NAME = "OP527 Test Framework";
const NAME_DE = "OP527 Prüfrahmen";
const TARGET_NAME = "OP527 Target Standard";
const TARGET_NAME_DE = "OP527 Zielstandard";

let orgId = "";
let userId = "";
let auditId = "";
let catalogId = "";
let targetCatalogId = "";
let entryId = "";
let targetEntryId = "";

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

function asAdmin() {
  h.sessionUserId = userId;
  h.currentOrgId = orgId;
  h.roles = [{ orgId, role: "admin" }];
}

const get = (path: string) => new Request(`http://localhost${path}`);

const json = (method: string, body: unknown) =>
  new Request("http://localhost/x", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const call = (fn: () => Promise<Response>) =>
  requestDbStorage.run(makeBaseStore(), fn) as Promise<Response>;

type Json = Record<string, unknown>;

describe("OP-527 German catalog names under grc_app", () => {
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
      VALUES ('isms', 'ISMS', 'ISMS', 2), ('audit', 'Audit', 'Audit', 5)
      ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP527 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op527-${suffix}@test.dev', 'OP527 Admin', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${orgId}', 'isms', 'enabled', true),
        ('${orgId}', 'audit', 'enabled', true);`);
    const [a] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO audit (org_id, title) VALUES ('${orgId}', 'OP527 audit') RETURNING id`,
    );
    auditId = a!.id;

    const [c1] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO catalog (name, name_de, description, description_de,
                            catalog_type, scope, source, version, language)
       VALUES ('${NAME}', '${NAME_DE}', 'A test framework', 'Ein Prüfrahmen für den Test',
               'control', 'platform', '${SOURCE}', '1', 'en')
       RETURNING id`,
    );
    catalogId = c1!.id;
    const [c2] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO catalog (name, name_de, catalog_type, scope, source, version, language)
       VALUES ('${TARGET_NAME}', '${TARGET_NAME_DE}', 'control', 'platform', '${TARGET}', '1', 'en')
       RETURNING id`,
    );
    targetCatalogId = c2!.id;
    const [e1] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO catalog_entry (catalog_id, code, name, name_de, level, sort_order)
       VALUES ('${catalogId}', 'T.1', 'Access control', 'Zugangssteuerung', 1, 1)
       RETURNING id`,
    );
    entryId = e1!.id;
    const [e2] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO catalog_entry (catalog_id, code, name, name_de, level, sort_order)
       VALUES ('${targetCatalogId}', 'Z.1', 'Identity management', 'Identitätsmanagement', 1, 1)
       RETURNING id`,
    );
    targetEntryId = e2!.id;
    await suClient.unsafe(`
      INSERT INTO catalog_entry_mapping (source_entry_id, target_entry_id)
      VALUES ('${entryId}', '${targetEntryId}');
      INSERT INTO org_active_catalog (org_id, catalog_type, catalog_id)
      VALUES ('${orgId}', 'control', '${catalogId}');
      -- SoA entries point at the typed projection (same id as the
      -- generic entry, like the Annex A projection).
      INSERT INTO control_catalog (name, source)
      VALUES ('${NAME}', '${SOURCE}');
      INSERT INTO control_catalog_entry (id, catalog_id, code, title_de, level)
      SELECT '${entryId}', id, 'T.1', 'Zugangssteuerung', 1
        FROM control_catalog WHERE source = '${SOURCE}';
      INSERT INTO soa_entry (org_id, catalog_entry_id)
      VALUES ('${orgId}', '${entryId}');`);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "audit_checklist_item",
        "audit_checklist",
        "audit",
        "soa_entry",
        "org_active_catalog",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
      }
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${orgId}'`);
    }
    const catalogs = [catalogId, targetCatalogId].filter(Boolean);
    if (catalogs.length > 0) {
      const list = catalogs.map((id) => `'${id}'`).join(", ");
      await suClient.unsafe(`
        DELETE FROM catalog_entry_mapping
         WHERE source_entry_id IN (SELECT id FROM catalog_entry WHERE catalog_id IN (${list}))
            OR target_entry_id IN (SELECT id FROM catalog_entry WHERE catalog_id IN (${list}));
        DELETE FROM control_catalog_entry WHERE id IN
          (SELECT id FROM catalog_entry WHERE catalog_id IN (${list}));
        DELETE FROM control_catalog WHERE source = '${SOURCE}';
        DELETE FROM catalog_entry WHERE catalog_id IN (${list});
        DELETE FROM catalog WHERE id IN (${list});`);
    }
    if (userId) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
    // Closed after the cleanup, as in soa-run-diff-rls.test.ts.
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  }, 180_000);

  it("lists catalogs with their German name and finds them by it", async () => {
    asAdmin();
    const { GET } = await import("@/app/api/v1/catalogs/route");
    const res = await call(() =>
      GET(
        get(`/api/v1/catalogs?search=${encodeURIComponent("Prüfrahmen")}`),
        undefined as never,
      ),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const rows = ((await res.json()) as { data: Json[] }).data;
    // Only catalogs whose name or German name match; ours among them.
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(`${r.name} ${r.nameDe}`.toLowerCase()).toContain("prüfrahmen");
    }
    expect(rows.find((r) => r.id === catalogId)).toMatchObject({
      name: NAME,
      nameDe: NAME_DE,
      descriptionDe: "Ein Prüfrahmen für den Test",
    });
  });

  it("returns the German name from the compliance framework routes", async () => {
    asAdmin();
    const { GET: LIST } =
      await import("@/app/api/v1/compliance/frameworks/route");
    const list = await call(() =>
      LIST(
        get("/api/v1/compliance/frameworks?type=control"),
        undefined as never,
      ),
    );
    expect(list.status).toBe(200);
    const items = ((await list.json()) as { data: { items: Json[] } }).data
      .items;
    expect(items.find((i) => i.code === SOURCE)).toMatchObject({
      name: NAME,
      nameDe: NAME_DE,
    });

    const { GET: ONE } =
      await import("@/app/api/v1/compliance/frameworks/[code]/route");
    const one = await call(() =>
      ONE(get(`/api/v1/compliance/frameworks/${SOURCE}`), {
        params: Promise.resolve({ code: SOURCE }),
      }),
    );
    expect(one.status).toBe(200);
    expect(
      ((await one.json()) as { data: { framework: Json } }).data.framework,
    ).toMatchObject({
      nameDe: NAME_DE,
      descriptionDe: "Ein Prüfrahmen für den Test",
    });
  });

  it("returns the German name with the active catalogs and the work queue", async () => {
    asAdmin();
    const { GET: ACTIVE } =
      await import("@/app/api/v1/organizations/[id]/active-catalogs/route");
    const active = await call(() =>
      ACTIVE(get(`/api/v1/organizations/${orgId}/active-catalogs`), {
        params: Promise.resolve({ id: orgId }),
      }),
    );
    expect(active.status).toBe(200);
    expect(((await active.json()) as { data: Json[] }).data).toEqual([
      expect.objectContaining({ catalogName: NAME, catalogNameDe: NAME_DE }),
    ]);

    const { GET: QUEUE } =
      await import("@/app/api/v1/catalogs/active-entries/route");
    const queue = await call(() =>
      QUEUE(
        get("/api/v1/catalogs/active-entries?catalogType=control"),
        undefined as never,
      ),
    );
    expect(queue.status).toBe(200);
    expect(((await queue.json()) as { catalogs: Json[] }).catalogs).toEqual([
      expect.objectContaining({ id: catalogId, nameDe: NAME_DE }),
    ]);
  });

  it("returns the German framework name with the mappings", async () => {
    asAdmin();
    const { GET } = await import("@/app/api/v1/catalogs/mappings/route");
    const res = await call(() =>
      GET(
        get(`/api/v1/catalogs/mappings?entryId=${entryId}`),
        undefined as never,
      ),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const [mapping] = ((await res.json()) as { data: Json[] }).data;
    expect(mapping!.sourceEntry).toMatchObject({
      catalogName: NAME,
      catalogNameDe: NAME_DE,
    });
    expect(mapping!.targetEntry).toMatchObject({
      catalogName: TARGET_NAME,
      catalogNameDe: TARGET_NAME_DE,
    });
  });

  it("names the target framework of the cross-framework gap in the requested language", async () => {
    asAdmin();
    const { POST } =
      await import("@/app/api/v1/framework-mappings/cross-framework-gap/route");
    for (const [lang, expected] of [
      ["de", TARGET_NAME_DE],
      ["en", TARGET_NAME],
    ] as const) {
      const res = await call(() =>
        POST(
          json("POST", {
            sourceFramework: SOURCE,
            targetFramework: TARGET,
            onlyImplementedSource: false,
            lang,
          }),
          undefined as never,
        ),
      );
      expect(res.status, await res.clone().text()).toBe(200);
      expect(((await res.json()) as { data: Json }).data).toMatchObject({
        targetCatalogName: expected,
        targetCatalogNameDe: TARGET_NAME_DE,
        targetCatalogNameEn: TARGET_NAME,
      });
    }
  });

  it("names the framework of a changed SoA entry in the requested language", async () => {
    asAdmin();
    const { GET } = await import("@/app/api/v1/isms/soa/diff/route");
    const since = new Date(Date.now() - 3_600_000).toISOString();
    for (const [lang, expected] of [
      ["de", NAME_DE],
      ["en", NAME],
    ] as const) {
      const res = await call(() =>
        GET(
          get(
            `/api/v1/isms/soa/diff?since=${encodeURIComponent(since)}&lang=${lang}`,
          ),
          undefined as never,
        ),
      );
      expect(res.status, await res.clone().text()).toBe(200);
      const created = (
        (await res.json()) as { data: { entries: { created: Json[] } } }
      ).data.entries.created;
      expect(created).toEqual([
        expect.objectContaining({ code: "T.1", catalog: expected }),
      ]);
    }
  });

  it("offers the framework by its German name for the checklist import and names the checklist after it", async () => {
    asAdmin();
    const { GET, POST } =
      await import("@/app/api/v1/audit-mgmt/audits/[id]/checklists/import/route");
    const params = { params: Promise.resolve({ id: auditId }) };
    const listed = await call(() =>
      GET(
        get(`/api/v1/audit-mgmt/audits/${auditId}/checklists/import`),
        params,
      ),
    );
    expect(listed.status, await listed.clone().text()).toBe(200);
    const catalogs = ((await listed.json()) as { data: { catalogs: Json[] } })
      .data.catalogs;
    expect(catalogs.find((c) => c.id === catalogId)).toMatchObject({
      name: NAME,
      nameDe: NAME_DE,
      kind: "active",
    });

    const imported = await call(() =>
      POST(json("POST", { catalogId, language: "de" }), {
        params: Promise.resolve({ id: auditId }),
      }),
    );
    expect(imported.status, await imported.clone().text()).toBe(201);
    expect(
      ((await imported.json()) as { data: { checklist: Json } }).data.checklist
        .name,
    ).toBe(`${NAME_DE} (1)`);
  });
});
