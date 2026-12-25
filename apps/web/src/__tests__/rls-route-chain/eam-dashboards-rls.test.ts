// [OP-390] Real route-chain test for the four EAM dashboard routes under
// the non-superuser runtime role grc_app.
//
// THE DEFECT. risk-management read risk.inherent_risk_level and
// vulnerability-monitor read a table cve_alert; neither exists, so both
// answered every call with a 500. business-alignment and
// technical-alignment reported 0 % for an organisation without data, and
// business-alignment counted any element type as realising a capability.
//
// WHAT THIS TEST PROVES: each route computes its figures from the tables
// that hold the data, for the own organisation only, and reports null where
// nothing was measured.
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

let foreignOrgId = "";
let emptyOrgId = "";
const ids: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function get(route: string) {
  const mods: Record<string, () => Promise<unknown>> = {
    "risk-management": () =>
      import("@/app/api/v1/eam/dashboards/risk-management/route"),
    "vulnerability-monitor": () =>
      import("@/app/api/v1/eam/dashboards/vulnerability-monitor/route"),
    "business-alignment": () =>
      import("@/app/api/v1/eam/dashboards/business-alignment/route"),
    "technical-alignment": () =>
      import("@/app/api/v1/eam/dashboards/technical-alignment/route"),
  };
  const mod = (await mods[route]!()) as Record<string, Handler>;
  const req = new Request(`http://localhost/api/v1/eam/dashboards/${route}`);
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET!(req),
  )) as Response;
  expect(res.status, `${route}: ${await res.clone().text()}`).toBe(200);
  return (await res.json()).data as Record<string, unknown>;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

function asOrg(org: string) {
  h.currentOrgId = org;
  h.roles = [{ orgId: org, role: "admin" }];
}

describe("OP-390 EAM dashboards compute from the real tables", () => {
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
      VALUES ('eam', 'EAM', 'EAM', 14) ON CONFLICT DO NOTHING`);

    const orgs: string[] = [];
    for (const name of ["OP390 Org", "OP390 Foreign Org", "OP390 Empty Org"]) {
      orgs.push(
        await one(`INSERT INTO organization (name, type, country)
                   VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`),
      );
    }
    [orgId, foreignOrgId, emptyOrgId] = orgs as [string, string, string];
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op390-${suffix}@test.dev', 'OP390 admin', 'x') RETURNING id`);
    for (const org of orgs) {
      await suClient.unsafe(`
        INSERT INTO user_organization_role (user_id, org_id, role)
        VALUES ('${userId}', '${org}', 'admin');
        INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
        VALUES ('${org}', 'eam', 'enabled', true);`);
    }

    // Own organisation.
    const el = (
      org: string,
      name: string,
      layer: string,
      type: string,
      asset?: string,
    ) =>
      one(`INSERT INTO architecture_element (org_id, name, layer, type, asset_id)
           VALUES ('${org}', '${name}', '${layer}', '${type}', ${asset ? `'${asset}'` : "NULL"})
           RETURNING id`);
    ids.a1 = await one(
      `INSERT INTO asset (org_id, name) VALUES ('${orgId}', 'Billing server') RETURNING id`,
    );
    ids.a2 = await one(
      `INSERT INTO asset (org_id, name) VALUES ('${orgId}', 'CRM server') RETURNING id`,
    );
    ids.app1 = await el(orgId, "Billing", "application", "application", ids.a1);
    ids.app2 = await el(orgId, "CRM", "application", "application", ids.a2);
    ids.app3 = await el(orgId, "Intranet", "application", "application");
    ids.dataObj = await el(orgId, "Customer", "application", "data_object");
    ids.cap1 = await el(orgId, "Invoicing", "business", "business_capability");
    ids.cap2 = await el(orgId, "Marketing", "business", "business_capability");
    for (const c of [ids.cap1, ids.cap2]) {
      await suClient.unsafe(
        `INSERT INTO business_capability (org_id, element_id) VALUES ('${orgId}', '${c}')`,
      );
    }
    await suClient.unsafe(`
      INSERT INTO architecture_relationship (org_id, source_id, target_id, relationship_type) VALUES
        ('${orgId}', '${ids.app1}', '${ids.cap1}', 'realizes'),
        ('${orgId}', '${ids.dataObj}', '${ids.cap2}', 'realizes');`);

    const risk = (
      org: string,
      title: string,
      category: string,
      // Likelihood and impact; compute_risk_scores derives the score.
      [likelihood, impact]: [number, number],
      deleted = false,
    ) =>
      one(`INSERT INTO risk (org_id, title, risk_category, risk_source, inherent_likelihood, inherent_impact, deleted_at)
           VALUES ('${org}', '${title}', '${category}', 'erm', ${likelihood}, ${impact}, ${deleted ? "now()" : "NULL"})
           RETURNING id`);
    ids.r1 = await risk(orgId, "Billing outage", "cyber", [5, 4]);
    ids.r2 = await risk(orgId, "CRM data loss", "operational", [2, 3]);
    ids.r3 = await risk(orgId, "Old billing risk", "cyber", [5, 5], true);
    await suClient.unsafe(`
      INSERT INTO risk_asset (org_id, risk_id, asset_id) VALUES
        ('${orgId}', '${ids.r1}', '${ids.a1}'),
        ('${orgId}', '${ids.r3}', '${ids.a1}');
      INSERT INTO entity_reference (org_id, source_type, source_id, target_type, target_id, relationship) VALUES
        ('${orgId}', 'risk', '${ids.r1}', 'architecture_element', '${ids.app1}', 'affects'),
        ('${orgId}', 'risk', '${ids.r2}', 'architecture_element', '${ids.app2}', 'affects');`);

    const feed = (n: number, severity: string) =>
      one(`INSERT INTO cve_feed_item (cve_id, source, title, published_at, cvss_severity)
           VALUES ('CVE-T${String(suffix).slice(-8)}-${n}', 'test', 'Test CVE ${n}', now(), '${severity}')
           RETURNING id`);
    ids.f1 = await feed(1, "critical");
    ids.f2 = await feed(2, "high");
    ids.f3 = await feed(3, "low");
    await suClient.unsafe(`
      INSERT INTO cve_asset_match (org_id, cve_id, asset_id, status) VALUES
        ('${orgId}', '${ids.f1}', '${ids.a1}', 'new'),
        ('${orgId}', '${ids.f2}', '${ids.a1}', 'mitigated'),
        ('${orgId}', '${ids.f3}', '${ids.a1}', 'not_applicable');`);

    const tech = (name: string, ring: string) =>
      one(`INSERT INTO technology_entry (org_id, name, category, quadrant, ring)
           VALUES ('${orgId}', '${name}', 'language', 'languages', '${ring}') RETURNING id`);
    ids.t1 = await tech("TypeScript", "adopt");
    ids.t2 = await tech("Legacy runtime", "hold");
    await suClient.unsafe(`
      INSERT INTO technology_application_link (org_id, technology_id, element_id) VALUES
        ('${orgId}', '${ids.t1}', '${ids.app1}'),
        ('${orgId}', '${ids.t2}', '${ids.app2}'),
        ('${orgId}', '${ids.t2}', '${ids.app3}');`);

    // Foreign organisation: an application with a critical risk and a CVE.
    const fa = await one(
      `INSERT INTO asset (org_id, name) VALUES ('${foreignOrgId}', 'Foreign server') RETURNING id`,
    );
    const fApp = await el(
      foreignOrgId,
      "Foreign app",
      "application",
      "application",
      fa,
    );
    const fr = await risk(foreignOrgId, "Foreign risk", "cyber", [5, 5]);
    await suClient.unsafe(`
      INSERT INTO risk_asset (org_id, risk_id, asset_id) VALUES ('${foreignOrgId}', '${fr}', '${fa}');
      INSERT INTO entity_reference (org_id, source_type, source_id, target_type, target_id, relationship)
        VALUES ('${foreignOrgId}', 'risk', '${fr}', 'architecture_element', '${fApp}', 'affects');
      INSERT INTO cve_asset_match (org_id, cve_id, asset_id, status)
        VALUES ('${foreignOrgId}', '${ids.f1}', '${fa}', 'new');`);

    h.sessionUserId = userId;
    h.sessionEmail = `op390-${suffix}@test.dev`;
    h.sessionName = "OP390 admin";
    asOrg(orgId);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, foreignOrgId, emptyOrgId]) {
      if (!id) continue;
      for (const table of [
        "cve_asset_match",
        "technology_application_link",
        "technology_entry",
        "entity_reference",
        "risk_asset",
        "risk",
        "architecture_relationship",
        "business_capability",
        "architecture_element",
        "asset",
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
    await suClient.unsafe(
      `DELETE FROM cve_feed_item WHERE cve_id LIKE 'CVE-T${String(suffix).slice(-8)}-%'`,
    );
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("risk management counts the own linked risks once, without deleted ones", async () => {
    asOrg(orgId);
    const data = await get("risk-management");
    expect(data.kpis).toEqual({
      totalRisks: 2,
      criticalRisks: 1,
      appsWithRisks: 2,
    });
    expect(data.levelDistribution).toEqual(
      expect.arrayContaining([
        { value: "critical", count: 1 },
        { value: "medium", count: 1 },
      ]),
    );
    const apps = data.perApplication as Array<Record<string, unknown>>;
    expect(apps[0]).toMatchObject({
      applicationName: "Billing",
      riskCount: 1,
      maxInherentScore: 20,
    });
  });

  it("vulnerability monitor reads CVE matches through the application asset", async () => {
    asOrg(orgId);
    const data = await get("vulnerability-monitor");
    expect(data).toMatchObject({
      totalCves: 2,
      openCves: 1,
      criticalOpen: 1,
      highOpen: 0,
      patchedPct: 50,
    });
    expect(data.perApplication).toHaveLength(1);
  });

  it("business alignment counts only applications as realising a capability", async () => {
    asOrg(orgId);
    const data = await get("business-alignment");
    const caps = data.capabilities as Array<Record<string, unknown>>;
    expect(caps.map((c) => [c.capabilityName, c.status])).toEqual([
      ["Invoicing", "partial"],
      ["Marketing", "none"],
    ]);
    expect(data.coverageScorePct).toBe(50);
  });

  it("technical alignment weighs standard against non-standard use", async () => {
    asOrg(orgId);
    const data = await get("technical-alignment");
    expect(data.standardPct).toBe(33);
    expect(data.nonStandardTechnologies).toEqual([
      expect.objectContaining({
        technologyName: "Legacy runtime",
        applicationCount: 2,
        recommendedAction: "plan_migration",
      }),
    ]);
  });

  it("reports no measurement for an organisation without data", async () => {
    asOrg(emptyOrgId);
    expect((await get("business-alignment")).coverageScorePct).toBeNull();
    expect((await get("technical-alignment")).standardPct).toBeNull();
    expect((await get("vulnerability-monitor")).patchedPct).toBeNull();
    expect((await get("risk-management")).kpis).toEqual({
      totalRisks: 0,
      criticalRisks: 0,
      appsWithRisks: 0,
    });
  });
});
