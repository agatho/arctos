// [OP-367] Real route-chain test for four values that used to be invented,
// under the runtime role grc_app.
//
// THE DEFECTS.
//   - /processes/governance had a "Quality" tab that said "coming soon".
//   - The assurance score used a fixed line-of-defense split (15/45/40) and
//     counted 30 % of all evidence as collected automatically.
//   - The executive dashboard reported an RTO coverage of 75 % for every
//     organisation.
//   - The DPMS annual report scored processor agreements (AVV) at a
//     constant 100.
//
// WHAT THIS TEST PROVES: each value follows the data of the organisation.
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
let adminId = "";
let testerId = "";
let catalogId = "";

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

type Handler = (...args: unknown[]) => Promise<Response>;

const ROUTES = {
  quality: () => import("@/app/api/v1/processes/governance/quality/route"),
  assurance: () => import("@/app/api/v1/assurance/scores/[module]/route"),
  executive: () => import("@/app/api/v1/cross/executive-dashboard/route"),
  annual: () => import("@/app/api/v1/dpms/annual-report/[year]/route"),
};

async function get<T>(
  route: keyof typeof ROUTES,
  params?: Record<string, string>,
): Promise<T> {
  const mod = (await ROUTES[route]()) as unknown as Record<string, Handler>;
  const req = new Request(`http://localhost/api/v1/${route}`);
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    params ? mod.GET!(req, { params: Promise.resolve(params) }) : mod.GET!(req),
  )) as Response;
  expect(res.status, route).toBe(200);
  return (await res.json()) as T;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-367 measured instead of invented values", () => {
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
      VALUES ('bpm', 'BPM', 'BPM', 3), ('ics', 'IKS', 'ICS', 4),
             ('erm', 'ERM', 'ERM', 1), ('bcms', 'BCMS', 'BCMS', 5),
             ('isms', 'ISMS', 'ISMS', 6), ('dpms', 'DSMS', 'DPMS', 7)
      ON CONFLICT DO NOTHING`);

    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP367 Measured Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    adminId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op367-admin-${suffix}@test.dev', 'OP367 admin', 'x') RETURNING id`);
    testerId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op367-tester-${suffix}@test.dev', 'OP367 tester', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role, line_of_defense)
      VALUES ('${adminId}', '${orgId}', 'admin', NULL),
             ('${testerId}', '${orgId}', 'auditor', 'third');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'bpm', 'enabled', true),
             ('${orgId}', 'ics', 'enabled', true),
             ('${orgId}', 'isms', 'enabled', true),
             ('${orgId}', 'dpms', 'enabled', true),
             ('${orgId}', 'erm', 'enabled', true),
             ('${orgId}', 'bcms', 'enabled', true);`);

    // Two controls; one has a completed test by a third-line tester, the
    // other only a planned test, which does not count.
    const tested = await one(`INSERT INTO control (org_id, title, control_type)
      VALUES ('${orgId}', 'Access review', 'detective') RETURNING id`);
    const untested =
      await one(`INSERT INTO control (org_id, title, control_type)
      VALUES ('${orgId}', 'Backup restore drill', 'corrective') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO control_test (org_id, control_id, test_type, status, tester_id, test_date)
      VALUES ('${orgId}', '${tested}', 'design_effectiveness', 'completed', '${testerId}', '2026-10-01'),
             ('${orgId}', '${untested}', 'design_effectiveness', 'planned', '${testerId}', '2026-12-01');`);

    // [OP-545] Module attribution. The tested control mitigates a risk (ERM)
    // and carries a piece of evidence; the untested one was adopted from a
    // catalog that targets ISMS. BCMS has no control at all.
    const risk =
      await one(`INSERT INTO risk (org_id, title, risk_category, risk_source)
      VALUES ('${orgId}', 'Unauthorised access', 'operational', 'erm') RETURNING id`);
    catalogId =
      await one(`INSERT INTO catalog (name, catalog_type, source, target_modules)
      VALUES ('OP545 catalog ${suffix}', 'control', 'op545_${suffix}', '{isms}') RETURNING id`);
    const entry = await one(`INSERT INTO catalog_entry (catalog_id, code, name)
      VALUES ('${catalogId}', 'OP545.1', 'Backups are restorable') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO risk_control (org_id, risk_id, control_id)
      VALUES ('${orgId}', '${risk}', '${tested}');
      UPDATE control SET catalog_entry_id = '${entry}' WHERE id = '${untested}';
      INSERT INTO evidence (org_id, entity_type, entity_id, kind, file_name, file_path, uploaded_by)
      VALUES ('${orgId}', 'control', '${tested}', 'reference', 'access-review.pdf',
              'https://example.org/access-review.pdf', '${adminId}');`);

    // One process that passes every quality check, one that passes none.
    const complete = await one(`INSERT INTO process
        (org_id, name, description, process_owner_id, review_date)
      VALUES ('${orgId}', 'Purchase to pay', 'Ordering and paying suppliers',
              '${adminId}', now() + interval '90 days') RETURNING id`);
    await one(`INSERT INTO process (org_id, name)
      VALUES ('${orgId}', 'Bare process') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO process_version (process_id, org_id, version_number, bpmn_xml, is_current)
      VALUES ('${complete}', '${orgId}', 1, '<definitions/>', true);
      INSERT INTO process_step (process_id, org_id, bpmn_element_id, name, step_type, responsible_role)
      VALUES ('${complete}', '${orgId}', 'Task_1', 'Approve order', 'task', 'Purchasing lead');
      INSERT INTO process_control (org_id, process_id, control_id)
      VALUES ('${orgId}', '${complete}', '${tested}');`);

    // An RTO for one of the two processes.
    const bia = await one(`INSERT INTO bia_assessment (org_id, name)
      VALUES ('${orgId}', 'BIA 2026') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO bia_process_impact (org_id, bia_assessment_id, process_id, rto_hours)
      VALUES ('${orgId}', '${bia}', '${complete}', 4);`);

    // Processor agreements: one active, one pending, one terminated.
    await suClient.unsafe(`
      INSERT INTO processor_agreement (org_id, processor_name, agreement_status)
      VALUES ('${orgId}', 'Payroll processor', 'active'),
             ('${orgId}', 'Hosting processor', 'pending'),
             ('${orgId}', 'Former mailing processor', 'terminated');`);

    h.sessionUserId = adminId;
    h.sessionEmail = `op367-admin-${suffix}@test.dev`;
    h.sessionName = "OP367 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "process_control",
        "process_step",
        "process_version",
        "bia_process_impact",
        "bia_assessment",
        "process",
        "control_test",
        "risk_control",
        "evidence",
        "control",
        "risk",
        "processor_agreement",
        "assurance_score_snapshot",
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
    if (catalogId) {
      await suClient.unsafe(
        `DELETE FROM catalog_entry WHERE catalog_id = '${catalogId}'`,
      );
      await suClient.unsafe(`DELETE FROM catalog WHERE id = '${catalogId}'`);
    }
    for (const id of [adminId, testerId])
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("measures the process quality checks", async () => {
    const { data } = await get<{
      data: {
        totalProcesses: number;
        completeProcesses: number;
        completeness: number;
        checks: Array<{ key: string; passed: number; total: number }>;
        processes: Array<{
          name: string;
          completeness: number;
          missing: string[];
        }>;
      };
    }>("quality");
    expect(data.totalProcesses).toBe(2);
    expect(data.completeProcesses).toBe(1);
    expect(data.completeness).toBe(50);
    expect(data.checks.every((c) => c.passed === 1 && c.total === 2)).toBe(
      true,
    );
    expect(data.processes.map((p) => [p.name, p.completeness])).toEqual([
      ["Bare process", 0],
      ["Purchase to pay", 100],
    ]);
    expect(data.processes[0]!.missing).toHaveLength(7);
  });

  it("derives the assurance factors from tests, testers and evidence", async () => {
    const res = await get<{
      factors: {
        testCoverage: number;
        dataQuality: number;
        assessmentSource: number;
        automationLevel: number;
        evidenceAge: number;
      };
    }>("assurance", { module: "ics" });
    expect(res.factors.testCoverage).toBe(50);
    expect(res.factors.dataQuality).toBe(50);
    // The only completed test was performed by the third line.
    expect(res.factors.assessmentSource).toBe(100);
    // Nothing collects evidence automatically; the one piece is fresh.
    expect(res.factors.automationLevel).toBe(0);
    expect(res.factors.evidenceAge).toBeGreaterThan(99);
  });

  it("scores each module on its own controls (OP-545)", async () => {
    type Score = {
      score: number;
      factors: { testCoverage: number; evidenceAge: number };
    };
    const erm = await get<Score>("assurance", { module: "erm" });
    const isms = await get<Score>("assurance", { module: "isms" });
    const bcms = await get<Score>("assurance", { module: "bcms" });
    // ERM: the tested control with fresh evidence.
    expect(erm.factors.testCoverage).toBe(100);
    expect(erm.factors.evidenceAge).toBeGreaterThan(99);
    // ISMS: the untested catalog control without evidence.
    expect(isms.factors.testCoverage).toBe(0);
    expect(isms.factors.evidenceAge).toBe(0);
    expect(erm.score).toBeGreaterThan(isms.score);
    // BCMS: no control is attributed, so there is nothing to be confident in.
    expect(bcms.factors.testCoverage).toBe(0);
    expect(bcms.score).toBe(0);
  });

  it("reports the share of processes with an RTO", async () => {
    const { data } = await get<{
      data: { rawInput: { bcms: { rtoCoveragePercent: number } } };
    }>("executive");
    expect(data.rawInput.bcms.rtoCoveragePercent).toBe(50);
  });

  it("scores the processor agreements by their status", async () => {
    const { data } = await get<{
      data: {
        complianceScore: number;
        avv: { active: number; relevant: number };
      };
    }>("annual", { year: "2026" });
    expect(data.avv).toEqual({ active: 1, relevant: 2 });
    // DSR, breach, RoPA and DPIA have nothing to measure (100 each); the AVV
    // component is 50 % and weighs 15 %.
    expect(data.complianceScore).toBe(93);
  });
});
