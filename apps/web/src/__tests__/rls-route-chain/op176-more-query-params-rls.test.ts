// [OP-176] Real route-chain test, under the runtime role grc_app, for the
// query parameters the OP-176 guard found in a further 16 routes: each was
// validated and then discarded.
//
// WHAT THIS TEST PROVES: for every parameter that now takes effect, the same
// data gives a different answer with and without it; a removed parameter is
// refused (422) rather than ignored. Two parameters were wired without a
// behaviour change and have no case here: `lang` of the ESRS export (the
// route read the raw query string, now the validated value) and `processId`
// of the version comparison (the raw path segment, now the validated one).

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
  path: "",
  method: "",
}));

vi.mock("next/headers", () => ({
  headers: () =>
    Promise.resolve(
      new Headers({
        "x-request-id": "op176b-test",
        "x-arctos-path": h.path,
        "x-arctos-method": h.method,
      }),
    ),
}));

vi.mock("@/auth", () => ({
  auth: async () =>
    h.sessionUserId
      ? {
          user: {
            id: h.sessionUserId,
            email: null,
            name: "OP176 Admin",
            roles: h.roles,
          },
        }
      : null,
}));

vi.mock("@grc/auth/context", () => ({
  getCurrentOrgId: async () => h.currentOrgId || null,
}));

vi.mock("@/lib/entity-events", () => ({
  emitEntityCreated: () => undefined,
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

const SU_URL = process.env.DATABASE_URL!; // [OP-170] enforced by setup-require-roles.ts
const suClient = postgres(SU_URL, { max: 1 });

const suffix = Date.now();
let orgId = "";
let userId = "";
const globalIds = { categories: [] as string[], meters: [] as string[] };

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

type Handler = (req: Request, ctx?: unknown) => Promise<Response>;
type Body = Record<string, unknown> & {
  data?: unknown;
  pagination?: { total: number };
};

async function getJson(
  handler: Handler,
  url: string,
): Promise<{ status: number; body: Body }> {
  h.path = new URL(url).pathname;
  h.method = "GET";
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    handler(new Request(url, { method: "GET" })),
  )) as Response;
  return { status: res.status, body: (await res.json()) as Body };
}

const BASE = "http://localhost/api/v1";

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-176 guard findings take effect under grc_app", () => {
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
      VALUES ('erm', 'ERM', 'ERM', 1), ('isms', 'ISMS', 'ISMS', 2),
             ('ics', 'IKS', 'ICS', 4), ('eam', 'EAM', 'EAM', 9),
             ('marketplace', 'Marktplatz', 'Marketplace', 20),
             ('portals', 'Portale', 'Portals', 21)
      ON CONFLICT DO NOTHING`);

    orgId = await one(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP176b Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    userId = await one(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op176b-${suffix}@test.dev', 'OP176 Admin', 'x') RETURNING id`,
    );
    const o = orgId;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${o}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${o}', 'erm', 'enabled', true), ('${o}', 'isms', 'enabled', true),
        ('${o}', 'ics', 'enabled', true), ('${o}', 'eam', 'enabled', true),
        ('${o}', 'marketplace', 'enabled', true), ('${o}', 'portals', 'enabled', true);

      INSERT INTO api_usage_log (org_id, method, path, status_code) VALUES
        ('${o}', 'GET', '/api/v1/risks', 200),
        ('${o}', 'POST', '/api/v1/controls', 201);

      INSERT INTO copilot_conversation (org_id, user_id, created_at) VALUES
        ('${o}', '${userId}', now() - interval '40 days'),
        ('${o}', '${userId}', now() - interval '1 day');

      INSERT INTO architecture_element (org_id, name, layer, type) VALUES
        ('${o}', 'Alpha', 'application', 'application'),
        ('${o}', 'Beta', 'application', 'application'),
        ('${o}', 'Gamma', 'technology', 'database');

      INSERT INTO horizon_calendar_event (org_id, title, event_type, event_date, is_completed) VALUES
        ('${o}', 'E1', 'deadline', current_date, false),
        ('${o}', 'E2', 'consultation', current_date, false),
        ('${o}', 'E3', 'deadline', current_date, true);

      INSERT INTO maturity_model (org_id, module_key) VALUES ('${o}', 'isms');
      INSERT INTO maturity_assessment (org_id, module_key, status, level) VALUES
        ('${o}', 'isms', 'completed', 'managed'),
        ('${o}', 'isms', 'draft', 'defined');

      INSERT INTO regulatory_change
        (org_id, title, summary, change_type, classification, jurisdiction, affected_frameworks)
      VALUES
        ('${o}', 'R1', 's', 'amendment', 'major', 'EU', ARRAY['ISO27001']),
        ('${o}', 'R2', 's', 'amendment', 'major', 'EU', ARRAY['NIS2', 'DORA']);

      INSERT INTO finding (org_id, title, severity, status, source, created_at) VALUES
        ('${o}', 'F new', 'major_nonconformity', 'identified', 'audit', now() - interval '5 days'),
        ('${o}', 'F old', 'major_nonconformity', 'closed', 'audit', now() - interval '200 days');

      INSERT INTO regulatory_calendar_event (org_id, title, event_type, event_date, is_completed) VALUES
        ('${o}', 'RC open', 'deadline', current_date, false),
        ('${o}', 'RC done', 'deadline', current_date, true);

      INSERT INTO automation_rule (org_id, name, trigger_type, trigger_config, conditions, actions, is_active) VALUES
        ('${o}', 'Active rule', 'periodic', '{}', '{}', '[]', true),
        ('${o}', 'Paused rule', 'periodic', '{}', '{}', '[]', false);

      INSERT INTO tax_audit_prep (org_id, prep_code, title, audit_type) VALUES
        ('${o}', 'AP-1', 'Regular', 'regular'),
        ('${o}', 'AP-2', 'VAT', 'vat_audit');
      INSERT INTO tax_gobd_archive (org_id, archive_code, document_title, document_type, tax_year, gobd_compliant) VALUES
        ('${o}', 'G-1', 'Invoice 2024', 'invoice', 2024, true),
        ('${o}', 'G-2', 'Invoice 2025', 'invoice', 2025, false);
      INSERT INTO tax_icfr_control (org_id, control_code, title, control_type, process_area, frequency, automation_level, key_control) VALUES
        ('${o}', 'IC-1', 'Key', 'preventive', 'revenue', 'monthly', 'manual', true),
        ('${o}', 'IC-2', 'Other', 'detective', 'payroll', 'monthly', 'manual', false);
      INSERT INTO tax_risk (org_id, risk_code, title, tax_type, risk_category, jurisdiction, likelihood, impact, risk_level) VALUES
        ('${o}', 'TR-1', 'VAT', 'vat', 'compliance', 'DE', 'likely', 'major', 'high'),
        ('${o}', 'TR-2', 'Customs', 'customs', 'compliance', 'FR', 'rare', 'minor', 'low');
    `);

    // Marketplace: categories are global, the publisher is per organisation.
    const report = await one(
      `INSERT INTO marketplace_category (name, slug, category_type)
       VALUES ('Reports ${suffix}', 'op176-reports-${suffix}', 'report') RETURNING id`,
    );
    const connector = await one(
      `INSERT INTO marketplace_category (name, slug, category_type)
       VALUES ('Connectors ${suffix}', 'op176-connectors-${suffix}', 'connector') RETURNING id`,
    );
    globalIds.categories.push(report, connector);
    const publisher = await one(
      `INSERT INTO marketplace_publisher (org_id, name, slug)
       VALUES ('${o}', 'Pub', 'op176-pub-${suffix}') RETURNING id`,
    );
    await suClient.unsafe(`
      INSERT INTO marketplace_listing (org_id, publisher_id, category_id, name, slug, summary) VALUES
        ('${o}', '${publisher}', '${report}', 'Report pack', 'op176-l1-${suffix}', 's'),
        ('${o}', '${publisher}', '${connector}', 'Connector', 'op176-l2-${suffix}', 's');`);

    // Portal sessions.
    const portal = await one(
      `INSERT INTO portal_config (org_id, portal_type, name)
       VALUES ('${o}', 'vendor', 'Vendor portal') RETURNING id`,
    );
    await suClient.unsafe(`
      INSERT INTO portal_session (org_id, portal_config_id, external_email, access_token, expires_at) VALUES
        ('${o}', '${portal}', 'Anna@Example.test', 'tok-a-${suffix}', now() + interval '1 day'),
        ('${o}', '${portal}', 'ben@example.test', 'tok-b-${suffix}', now() + interval '1 day');`);

    // Radar predictions.
    const model = await one(
      `INSERT INTO risk_prediction_model (org_id, name, model_type, algorithm, target_metric)
       VALUES ('${o}', 'OP176 radar', 'trend_forecast', 'ensemble', 'risk_score') RETURNING id`,
    );
    await suClient.unsafe(`
      INSERT INTO risk_prediction
        (model_id, org_id, entity_type, entity_id, prediction_type, predicted_value,
         prediction_horizon_days, confidence, risk_level)
      VALUES
        ('${model}', '${o}', 'risk', gen_random_uuid(), 'trend', 1, 30, 80, 'high'),
        ('${model}', '${o}', 'kri', gen_random_uuid(), 'trend', 1, 30, 80, 'low'),
        ('${model}', '${o}', 'control', gen_random_uuid(), 'trend', 1, 30, 80, 'critical');`);

    // Usage: meters are global, records per organisation. Meter A has two
    // records in the same day, an hour apart.
    const meterA = await one(
      `INSERT INTO usage_meter (key, name, unit)
       VALUES ('op176_a_${suffix}', 'A', 'calls') RETURNING id`,
    );
    const meterB = await one(
      `INSERT INTO usage_meter (key, name, unit)
       VALUES ('op176_b_${suffix}', 'B', 'calls') RETURNING id`,
    );
    globalIds.meters.push(meterA, meterB);
    await suClient.unsafe(`
      INSERT INTO usage_record (org_id, meter_id, quantity, period_start, period_end) VALUES
        ('${o}', '${meterA}', 2, '2026-10-01T08:00:00Z', '2026-10-01T09:00:00Z'),
        ('${o}', '${meterA}', 3, '2026-10-01T09:00:00Z', '2026-10-01T10:00:00Z'),
        ('${o}', '${meterB}', 7, '2026-10-01T08:00:00Z', '2026-10-01T09:00:00Z');`);

    h.sessionUserId = userId;
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    // The request connection is released fire-and-forget once a response
    // body has been read; give the last releases a moment before closing.
    await new Promise((resolve) => setTimeout(resolve, 500));
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "api_usage_log",
        "copilot_conversation",
        "application_portfolio",
        "architecture_element",
        "horizon_calendar_event",
        "maturity_assessment",
        "maturity_model",
        "regulatory_change",
        "finding",
        "tax_audit_prep",
        "regulatory_calendar_event",
        "automation_rule_execution",
        "automation_rule",
        "tax_gobd_archive",
        "tax_icfr_control",
        "tax_risk",
        "marketplace_listing",
        "marketplace_publisher",
        "portal_session",
        "portal_config",
        "risk_prediction",
        "risk_prediction_model",
        "usage_record",
        "work_item",
        "module_config",
        "user_organization_role",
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
    for (const id of globalIds.categories)
      await suClient.unsafe(
        `DELETE FROM marketplace_category WHERE id = '${id}'`,
      );
    for (const id of globalIds.meters)
      await suClient.unsafe(`DELETE FROM usage_meter WHERE id = '${id}'`);
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
  }, 180_000);

  const total = (r: { body: Body }) => Number(r.body.pagination?.total);
  const rows = (r: { body: Body }) =>
    r.body.data as Array<Record<string, unknown>>;

  it("api-keys/usage: `method` and `path` filter the log", async () => {
    const { GET } = await import("@/app/api/v1/api-keys/usage/route");
    const all = await getJson(GET, `${BASE}/api-keys/usage`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(total(all)).toBe(2);
    expect(
      total(await getJson(GET, `${BASE}/api-keys/usage?method=POST`)),
    ).toBe(1);
    expect(
      total(await getJson(GET, `${BASE}/api-keys/usage?path=/api/v1/risks`)),
    ).toBe(1);
  });

  it("copilot/usage: `from` and `to` bound the conversations", async () => {
    const { GET } = await import("@/app/api/v1/copilot/usage/route");
    const count = (r: { body: Body }) =>
      Number(
        (r.body.data as { totalConversations: unknown }).totalConversations,
      );
    const all = await getJson(GET, `${BASE}/copilot/usage`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(count(all)).toBe(2);
    const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString();
    expect(
      count(await getJson(GET, `${BASE}/copilot/usage?from=${tenDaysAgo}`)),
    ).toBe(1);
    expect(
      count(await getJson(GET, `${BASE}/copilot/usage?to=${tenDaysAgo}`)),
    ).toBe(1);
  });

  it("eam/bi-export: `$filter`, `$select` and `$orderby` take effect", async () => {
    const { GET } = await import("@/app/api/v1/eam/bi-export/route");
    const value = (r: { body: Body }) =>
      r.body.value as Array<Record<string, unknown>>;
    const q = (s: string) => `${BASE}/eam/bi-export?${s}`;

    const all = await getJson(GET, `${BASE}/eam/bi-export`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(value(all)).toHaveLength(3);

    const filtered = await getJson(
      GET,
      q(`$filter=${encodeURIComponent("type eq 'database'")}`),
    );
    expect(value(filtered).map((r) => r.name)).toEqual(["Gamma"]);

    const both = await getJson(
      GET,
      q(
        `$filter=${encodeURIComponent("layer eq 'application' and name ne 'Alpha'")}`,
      ),
    );
    expect(value(both).map((r) => r.name)).toEqual(["Beta"]);

    const selected = await getJson(GET, q("$select=name&$orderby=name%20desc"));
    expect(value(selected)).toEqual([
      { name: "Gamma" },
      { name: "Beta" },
      { name: "Alpha" },
    ]);

    expect((await getJson(GET, q("$select=password"))).status).toBe(422);
    expect(
      (await getJson(GET, q(`$filter=${encodeURIComponent("name gt 'A'")}`)))
        .status,
    ).toBe(422);
  });

  it("horizon-scanner/calendar: `eventType` filters; `isCompleted=false` means false", async () => {
    const { GET } = await import("@/app/api/v1/horizon-scanner/calendar/route");
    const all = await getJson(GET, `${BASE}/horizon-scanner/calendar`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(total(all)).toBe(3);
    expect(
      total(
        await getJson(
          GET,
          `${BASE}/horizon-scanner/calendar?eventType=deadline`,
        ),
      ),
    ).toBe(2);
    // The calendar page sends exactly this; coerced, "false" meant true.
    const open = await getJson(
      GET,
      `${BASE}/horizon-scanner/calendar?isCompleted=false`,
    );
    expect(
      rows(open)
        .map((r) => r.title)
        .sort(),
    ).toEqual(["E1", "E2"]);
  });

  it("marketplace/listings: `categoryType` filters through the category", async () => {
    const { GET } = await import("@/app/api/v1/marketplace/listings/route");
    const all = await getJson(GET, `${BASE}/marketplace/listings`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(total(all)).toBe(2);
    const reports = await getJson(
      GET,
      `${BASE}/marketplace/listings?categoryType=report`,
    );
    expect(rows(reports).map((r) => r.name)).toEqual(["Report pack"]);
  });

  it("maturity/scorecard: `includeHistory` adds the non-draft assessments", async () => {
    const { GET } = await import("@/app/api/v1/maturity/scorecard/route");
    type Card = { modules: Array<{ moduleKey: string; history?: unknown[] }> };
    const plain = await getJson(GET, `${BASE}/maturity/scorecard`);
    expect(plain.status, JSON.stringify(plain.body)).toBe(200);
    expect((plain.body.data as Card).modules[0]).not.toHaveProperty("history");
    const withHistory = await getJson(
      GET,
      `${BASE}/maturity/scorecard?includeHistory=true`,
    );
    const history = (withHistory.body.data as Card).modules[0]!.history!;
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ status: "completed", level: "managed" });
    const off = await getJson(
      GET,
      `${BASE}/maturity/scorecard?includeHistory=false`,
    );
    expect((off.body.data as Card).modules[0]).not.toHaveProperty("history");
  });

  it("portals/sessions: `email` matches the participant, ignoring case", async () => {
    const { GET } = await import("@/app/api/v1/portals/sessions/route");
    const all = await getJson(GET, `${BASE}/portals/sessions`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(total(all)).toBe(2);
    const anna = await getJson(
      GET,
      `${BASE}/portals/sessions?email=anna@example.test`,
    );
    expect(rows(anna).map((r) => r.externalEmail)).toEqual([
      "Anna@Example.test",
    ]);
  });

  it("predictive-risk/radar: `entityTypes` and `minRiskLevel` filter", async () => {
    const { GET } = await import("@/app/api/v1/predictive-risk/radar/route");
    const types = (r: { body: Body }) =>
      rows(r)
        .map((x) => x.entityType)
        .sort();
    const all = await getJson(GET, `${BASE}/predictive-risk/radar`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(types(all)).toEqual(["control", "kri", "risk"]);
    expect(
      types(
        await getJson(
          GET,
          `${BASE}/predictive-risk/radar?entityTypes=risk,kri`,
        ),
      ),
    ).toEqual(["kri", "risk"]);
    expect(
      types(
        await getJson(GET, `${BASE}/predictive-risk/radar?minRiskLevel=high`),
      ),
    ).toEqual(["control", "risk"]);
  });

  it("regulatory-changes/changes: `framework` matches affected_frameworks", async () => {
    const { GET } =
      await import("@/app/api/v1/regulatory-changes/changes/route");
    const all = await getJson(GET, `${BASE}/regulatory-changes/changes`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(total(all)).toBe(2);
    const nis2 = await getJson(
      GET,
      `${BASE}/regulatory-changes/changes?framework=NIS2`,
    );
    expect(rows(nis2).map((r) => r.title)).toEqual(["R2"]);
  });

  it("role-dashboards/data/cfo: `timeRange` bounds the findings raised", async () => {
    const { GET } = await import("@/app/api/v1/role-dashboards/data/cfo/route");
    type Cfo = {
      auditEffort: { total_findings: number; open_findings: number };
    };
    const all = await getJson(GET, `${BASE}/role-dashboards/data/cfo`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect((all.body.data as Cfo).auditEffort.total_findings).toBe(2);
    const month = await getJson(
      GET,
      `${BASE}/role-dashboards/data/cfo?timeRange=month`,
    );
    expect((month.body.data as Cfo).auditEffort).toMatchObject({
      total_findings: 1,
      open_findings: 1,
    });
  });

  it("role-dashboards/data/cfo: the removed `currency` is refused", async () => {
    const { GET } = await import("@/app/api/v1/role-dashboards/data/cfo/route");
    const res = await getJson(
      GET,
      `${BASE}/role-dashboards/data/cfo?currency=USD`,
    );
    expect(res.status).toBe(422);
    const plain = await getJson(GET, `${BASE}/role-dashboards/data/cfo`);
    expect(plain.body.data).not.toHaveProperty("currency");
  });

  it("regulatory-changes/calendar: `isCompleted=false` means false", async () => {
    // The regulatory calendar page sends exactly this.
    const { GET } =
      await import("@/app/api/v1/regulatory-changes/calendar/route");
    const open = await getJson(
      GET,
      `${BASE}/regulatory-changes/calendar?limit=100&isCompleted=false`,
    );
    expect(open.status, JSON.stringify(open.body)).toBe(200);
    expect(rows(open).map((r) => r.title)).toEqual(["RC open"]);
    const done = await getJson(
      GET,
      `${BASE}/regulatory-changes/calendar?isCompleted=true`,
    );
    expect(rows(done).map((r) => r.title)).toEqual(["RC done"]);
  });

  it("automation: a valid filter filters, an invalid one is a 422", async () => {
    const rules = (await import("@/app/api/v1/automation/rules/route")).GET;
    const executions = (
      await import("@/app/api/v1/automation/executions/route")
    ).GET;
    const templates = (await import("@/app/api/v1/automation/templates/route"))
      .GET;
    const a = `${BASE}/automation`;

    const all = await getJson(rules, `${a}/rules`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(total(all)).toBe(2);
    const paused = await getJson(rules, `${a}/rules?isActive=false`);
    expect(rows(paused).map((r) => r.name)).toEqual(["Paused rule"]);

    for (const [handler, url] of [
      [rules, `${a}/rules?triggerType=bogus`],
      [rules, `${a}/rules?isActive=maybe`],
      [executions, `${a}/executions?status=bogus`],
      [executions, `${a}/executions?ruleId=not-a-uuid`],
      [templates, `${a}/templates?category=bogus`],
    ] as const) {
      const res = await getJson(handler, url);
      expect(res.status, url).toBe(422);
      // The project's validation shape (problem+json from withErrorHandler).
      expect(res.body, url).toMatchObject({
        code: "validation",
        detailCode: "request_invalid",
      });
    }
    expect(
      (await getJson(executions, `${a}/executions?status=failure`)).status,
    ).toBe(200);
  });

  it("role-dashboards/data/ciso: the removed `timeRange` is refused", async () => {
    const { GET } =
      await import("@/app/api/v1/role-dashboards/data/ciso/route");
    expect(
      (await getJson(GET, `${BASE}/role-dashboards/data/ciso`)).status,
    ).toBe(200);
    expect(
      (
        await getJson(
          GET,
          `${BASE}/role-dashboards/data/ciso?timeRange=quarter`,
        )
      ).status,
    ).toBe(422);
  });

  it("tax-cms: the list filters match their columns", async () => {
    const preps = (await import("@/app/api/v1/tax-cms/audit-preps/route")).GET;
    const gobd = (await import("@/app/api/v1/tax-cms/gobd-archives/route")).GET;
    const icfr = (await import("@/app/api/v1/tax-cms/icfr-controls/route")).GET;
    const risks = (await import("@/app/api/v1/tax-cms/risks/route")).GET;
    const t = `${BASE}/tax-cms`;

    const allPreps = await getJson(preps, `${t}/audit-preps`);
    expect(allPreps.status, JSON.stringify(allPreps.body)).toBe(200);
    expect(total(allPreps)).toBe(2);
    expect(
      total(await getJson(preps, `${t}/audit-preps?auditType=vat_audit`)),
    ).toBe(1);

    expect(total(await getJson(gobd, `${t}/gobd-archives`))).toBe(2);
    expect(total(await getJson(gobd, `${t}/gobd-archives?taxYear=2025`))).toBe(
      1,
    );
    const nonCompliant = await getJson(
      gobd,
      `${t}/gobd-archives?gobdCompliant=false`,
    );
    expect(rows(nonCompliant).map((r) => r.archiveCode)).toEqual(["G-2"]);

    expect(total(await getJson(icfr, `${t}/icfr-controls`))).toBe(2);
    const notKey = await getJson(icfr, `${t}/icfr-controls?keyControl=false`);
    expect(rows(notKey).map((r) => r.controlCode)).toEqual(["IC-2"]);
    expect(
      total(await getJson(icfr, `${t}/icfr-controls?processArea=revenue`)),
    ).toBe(1);

    expect(total(await getJson(risks, `${t}/risks`))).toBe(2);
    const high = await getJson(risks, `${t}/risks?riskLevel=high`);
    expect(rows(high).map((r) => r.riskCode)).toEqual(["TR-1"]);
    expect(total(await getJson(risks, `${t}/risks?jurisdiction=FR`))).toBe(1);
  });

  it("usage: `meterKey` selects a meter, `granularity` sets the series buckets", async () => {
    const { GET } = await import("@/app/api/v1/usage/route");
    type Series = Array<{ meterKey: string; quantity: string }>;
    const all = await getJson(GET, `${BASE}/usage`);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(total(all)).toBe(3);

    const a = `op176_a_${suffix}`;
    const daily = await getJson(GET, `${BASE}/usage?meterKey=${a}`);
    expect(total(daily)).toBe(2);
    const dailySeries = daily.body.series as Series;
    expect(dailySeries).toHaveLength(1);
    expect(Number(dailySeries[0]!.quantity)).toBe(5);

    const hourly = await getJson(
      GET,
      `${BASE}/usage?meterKey=${a}&granularity=hourly`,
    );
    expect(
      (hourly.body.series as Series).map((s) => Number(s.quantity)),
    ).toEqual([2, 3]);
  });
});
