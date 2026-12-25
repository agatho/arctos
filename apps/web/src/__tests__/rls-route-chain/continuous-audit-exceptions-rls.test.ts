// [OP-362] Real route-chain test for the continuous-audit routes under the
// non-superuser runtime role grc_app:
//
//   GET   /api/v1/audit-mgmt/continuous-rules            (status per rule)
//   PATCH /api/v1/audit-mgmt/continuous-rules/[id]
//   GET   /api/v1/audit-mgmt/continuous-rules/[id]/results
//   GET   /api/v1/audit-mgmt/continuous-exceptions
//   POST  /api/v1/audit-mgmt/continuous-exceptions/[id]/{acknowledge,false-positive,escalate}
//
// THE DEFECT. Runs and exceptions were written by the runner and shown
// nowhere; no exception could be acknowledged, escalated or closed, and no
// rule could be changed or switched off.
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
let ruleId = "";
let resultId = "";
const exc: string[] = [];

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

async function route(routePath: string): Promise<Record<string, Handler>> {
  switch (routePath) {
    case "continuous-rules":
      return (await import("@/app/api/v1/audit-mgmt/continuous-rules/route")) as unknown as Record<
        string,
        Handler
      >;
    case "continuous-rules/[id]":
      return (await import("@/app/api/v1/audit-mgmt/continuous-rules/[id]/route")) as unknown as Record<
        string,
        Handler
      >;
    case "continuous-rules/[id]/results":
      return (await import("@/app/api/v1/audit-mgmt/continuous-rules/[id]/results/route")) as unknown as Record<
        string,
        Handler
      >;
    case "continuous-exceptions":
      return (await import("@/app/api/v1/audit-mgmt/continuous-exceptions/route")) as unknown as Record<
        string,
        Handler
      >;
    case "continuous-exceptions/[id]/acknowledge":
      return (await import("@/app/api/v1/audit-mgmt/continuous-exceptions/[id]/acknowledge/route")) as unknown as Record<
        string,
        Handler
      >;
    case "continuous-exceptions/[id]/false-positive":
      return (await import("@/app/api/v1/audit-mgmt/continuous-exceptions/[id]/false-positive/route")) as unknown as Record<
        string,
        Handler
      >;
    default:
      return (await import("@/app/api/v1/audit-mgmt/continuous-exceptions/[id]/escalate/route")) as unknown as Record<
        string,
        Handler
      >;
  }
}

async function call(
  method: string,
  path: string,
  routePath: string,
  id: string | null,
  body?: Record<string, unknown>,
) {
  const mod = await route(routePath);
  const req = new Request(`http://localhost/api/v1/audit-mgmt/${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const args = id ? [req, { params: Promise.resolve({ id }) }] : [req];
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(...args),
  )) as Response;
}

describe("OP-362 continuous-audit results and exceptions under grc_app", () => {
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
       VALUES ('OP362 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op362-${suffix}@test.dev', 'OP362 Auditor', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'auditor');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'audit', 'enabled', true);`);

    const [rule] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO continuous_audit_rule (org_id, name, rule_type, data_source, condition, schedule, severity)
       VALUES ('${orgId}', 'Contracts past expiry', 'custom_sql',
               '{"query": "SELECT id FROM contract WHERE false"}', '{}', 'daily', 'high')
       RETURNING id`,
    );
    ruleId = rule!.id;
    await suClient.unsafe(
      `INSERT INTO continuous_audit_result (rule_id, org_id, executed_at, result_status, exception_count)
       VALUES ('${ruleId}', '${orgId}', now() - interval '1 day', 'pass', 0)`,
    );
    const [res] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO continuous_audit_result (rule_id, org_id, result_status, exception_count)
       VALUES ('${ruleId}', '${orgId}', 'exceptions_found', 3) RETURNING id`,
    );
    resultId = res!.id;
    for (const n of [1, 2, 3]) {
      const [e] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO continuous_audit_exception (result_id, rule_id, org_id, description, created_at)
         VALUES ('${resultId}', '${ruleId}', '${orgId}', 'contract ${n}',
                 now() - interval '${n} minutes')
         RETURNING id`,
      );
      exc.push(e!.id);
    }

    h.sessionUserId = userId;
    h.sessionEmail = `op362-${suffix}@test.dev`;
    h.sessionName = "OP362 Auditor";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "auditor" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "continuous_audit_exception",
        "continuous_audit_result",
        "continuous_audit_rule",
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

  it("lists rules with their latest run and open exceptions", async () => {
    const res = await call("GET", "continuous-rules", "continuous-rules", null);
    expect(res.status, await res.clone().text()).toBe(200);
    const json = (await res.json()) as {
      data: Array<{
        id: string;
        lastResultStatus: string;
        openExceptions: number;
      }>;
      pagination: { total: number };
    };
    expect(json.pagination.total).toBe(1);
    expect(json.data[0]!.lastResultStatus).toBe("exceptions_found");
    expect(json.data[0]!.openExceptions).toBe(3);
  });

  it("lists the runs of a rule, newest first", async () => {
    const res = await call(
      "GET",
      `continuous-rules/${ruleId}/results`,
      "continuous-rules/[id]/results",
      ruleId,
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const json = (await res.json()) as {
      data: Array<{ id: string }>;
      pagination: { total: number };
    };
    expect(json.pagination.total).toBe(2);
    expect(json.data[0]!.id).toBe(resultId);
  });

  it("acknowledges an exception and records who did it", async () => {
    const res = await call(
      "POST",
      `continuous-exceptions/${exc[0]}/acknowledge`,
      "continuous-exceptions/[id]/acknowledge",
      exc[0]!,
      { justification: "Renewal is with legal." },
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const [row] = await suClient.unsafe<
      {
        status: string;
        acknowledged_by: string;
        acknowledgment_justification: string;
      }[]
    >(`SELECT status, acknowledged_by, acknowledgment_justification
         FROM continuous_audit_exception WHERE id = '${exc[0]}'`);
    expect(row!.status).toBe("acknowledged");
    expect(row!.acknowledged_by).toBe(userId);
    expect(row!.acknowledgment_justification).toBe("Renewal is with legal.");
  });

  it("escalates an exception to a real finding, once", async () => {
    const path = `continuous-exceptions/${exc[0]}/escalate`;
    const routePath = "continuous-exceptions/[id]/escalate";
    const res = await call("POST", path, routePath, exc[0]!, {
      severity: "minor_nonconformity",
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const { data } = (await res.json()) as { data: { findingId: string } };

    const [row] = await suClient.unsafe<
      {
        status: string;
        escalated_finding_id: string;
        title: string;
        severity: string;
        work_item_id: string | null;
      }[]
    >(`SELECT e.status, e.escalated_finding_id, f.title, f.severity, f.work_item_id
         FROM continuous_audit_exception e
         JOIN finding f ON f.id = e.escalated_finding_id
        WHERE e.id = '${exc[0]}'`);
    expect(row, "the linked finding must exist").toBeDefined();
    expect(row!.escalated_finding_id).toBe(data.findingId);
    expect(row!.status).toBe("escalated");
    expect(row!.title).toContain("Contracts past expiry");
    expect(row!.severity).toBe("minor_nonconformity");
    expect(row!.work_item_id).not.toBeNull();

    const again = await call("POST", path, routePath, exc[0]!, {});
    expect(again.status).toBe(409);
    const [n] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM finding WHERE org_id = '${orgId}'`,
    );
    expect(n!.n, "a refused escalation must not leave a finding").toBe(1);
  });

  it("closes an exception as a false positive, and not an escalated one", async () => {
    const ok = await call(
      "POST",
      `continuous-exceptions/${exc[1]}/false-positive`,
      "continuous-exceptions/[id]/false-positive",
      exc[1]!,
      { justification: "Framework agreement, expiry field unused." },
    );
    expect(ok.status, await ok.clone().text()).toBe(200);
    const [row] = await suClient.unsafe<
      { status: string; false_positive_approved_by: string }[]
    >(`SELECT status, false_positive_approved_by
         FROM continuous_audit_exception WHERE id = '${exc[1]}'`);
    expect(row!.status).toBe("false_positive");
    expect(row!.false_positive_approved_by).toBe(userId);

    const refused = await call(
      "POST",
      `continuous-exceptions/${exc[0]}/false-positive`,
      "continuous-exceptions/[id]/false-positive",
      exc[0]!,
      { justification: "x" },
    );
    expect(refused.status).toBe(409);
  });

  it("filters open exceptions and answers 404 for an unknown one", async () => {
    const res = await call(
      "GET",
      "continuous-exceptions?status=open",
      "continuous-exceptions",
      null,
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const json = (await res.json()) as {
      data: Array<{ id: string; ruleName: string }>;
      pagination: { total: number };
    };
    expect(json.pagination.total).toBe(1);
    expect(json.data[0]!.id).toBe(exc[2]);
    expect(json.data[0]!.ruleName).toBe("Contracts past expiry");

    const unknownId = "00000000-0000-4000-8000-000000000000";
    const missing = await call(
      "POST",
      `continuous-exceptions/${unknownId}/acknowledge`,
      "continuous-exceptions/[id]/acknowledge",
      unknownId,
      { justification: "x" },
    );
    expect(missing.status).toBe(404);
  });

  it("switches a rule off and refuses SQL the runner would reject", async () => {
    const path = `continuous-rules/${ruleId}`;
    const routePath = "continuous-rules/[id]";
    const off = await call("PATCH", path, routePath, ruleId, {
      isActive: false,
    });
    expect(off.status, await off.clone().text()).toBe(200);
    const [row] = await suClient.unsafe<{ is_active: boolean }[]>(
      `SELECT is_active FROM continuous_audit_rule WHERE id = '${ruleId}'`,
    );
    expect(row!.is_active).toBe(false);

    const bad = await call("PATCH", path, routePath, ruleId, {
      dataSource: { query: "DELETE FROM contract" },
    });
    expect(bad.status).toBe(400);
  });

  it("creates built-in rules only for known checks, and API checks only for public https targets (OP-403, OP-426)", async () => {
    const base = { name: "OP403 rule", schedule: "weekly", severity: "high" };
    const post = (body: Record<string, unknown>) =>
      call("POST", "continuous-rules", "continuous-rules", null, {
        ...base,
        ...body,
      });
    expect(
      (
        await post({
          ruleType: "builtin",
          dataSource: { check_type: "telepathy" },
          condition: {},
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await post({
          ruleType: "builtin",
          dataSource: { check_type: "segregation_of_duties" },
          condition: { conflicting_roles: ["payment_creator", "auditor"] },
        })
      ).status,
    ).toBe(422);
    expect(
      (await post({ ruleType: "api_check", dataSource: {}, condition: {} }))
        .status,
    ).toBe(422);
    for (const url of [
      "http://status.example.com/health",
      "https://127.0.0.1/health",
      "https://169.254.169.254/latest/meta-data",
    ]) {
      expect(
        (
          await post({
            ruleType: "api_check",
            dataSource: { url },
            condition: {},
          })
        ).status,
        url,
      ).toBe(422);
    }
    expect(
      (
        await post({
          ruleType: "api_check",
          dataSource: {
            url: "https://status.example.com/health",
            headers: { Authorization: "Bearer x" },
          },
          condition: {},
        })
      ).status,
    ).toBe(422);
    const api = await post({
      ruleType: "api_check",
      dataSource: { url: "https://status.example.com/health" },
      condition: { expected_status: [200], body_contains: "ok" },
    });
    expect(api.status, await api.clone().text()).toBe(201);
    const ok = await post({
      ruleType: "builtin",
      dataSource: { check_type: "segregation_of_duties" },
      condition: { conflicting_roles: ["risk_manager", "auditor"] },
    });
    expect(ok.status, await ok.clone().text()).toBe(201);
  });
});
