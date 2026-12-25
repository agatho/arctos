// [OP-398] Real route-chain test for POST /api/v1/agents/[id]/run under the
// non-superuser runtime role grc_app.
//
// THE DEFECT. Every run of every agent type observed nothing, rated the
// risk low, recommended nothing and was logged as complete.
//
// WHAT THIS TEST PROVES: the SLA monitor reads tasks, the evidence review
// reads evidence age, the vendor signal agent reads open CVE matches; a
// second run does not repeat pending recommendations; an agent type
// without a data source is refused and records no run.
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

const agents: Record<string, string> = {};
const ids: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function run(agentId: string) {
  const mod =
    (await import("@/app/api/v1/agents/[id]/run/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(`http://localhost/api/v1/agents/${agentId}/run`, {
    method: "POST",
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req, { params: Promise.resolve({ id: agentId }) }),
  )) as Response;
}

async function recommendations(agentId: string) {
  return suClient.unsafe<{ entity_id: string; severity: string }[]>(
    `SELECT entity_id, severity FROM agent_recommendation
      WHERE agent_id = '${agentId}' ORDER BY severity, entity_id`,
  );
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-398 agent runs observe the data they are named after", () => {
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

    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP398 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op398-${suffix}@test.dev', 'OP398 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');`);

    const task = (title: string, days: number, status = "open") =>
      one(`INSERT INTO task (org_id, title, created_by, status, due_date)
           VALUES ('${orgId}', '${title}', '${userId}', '${status}', current_date + ${days})
           RETURNING id`);
    ids.overdue = await task("File the report", -2);
    ids.soon = await task("Review the policy", 2);
    ids.later = await task("Plan the audit", 6);
    await task("Far away", 20);
    await task("Already done", -5, "done");

    const evidence = (entity: string, age: number) =>
      suClient.unsafe(`INSERT INTO evidence (org_id, entity_type, entity_id, file_name, file_path, uploaded_by, created_at)
        VALUES ('${orgId}', 'control', '${entity}', 'proof.pdf', '/x/proof.pdf', '${userId}', now() - interval '${age} days')`);
    ids.ctlOld = "00000000-0398-4000-8000-000000000001";
    ids.ctlStale = "00000000-0398-4000-8000-000000000002";
    ids.ctlFresh = "00000000-0398-4000-8000-000000000003";
    await evidence(ids.ctlOld, 200);
    await evidence(ids.ctlStale, 100);
    await evidence(ids.ctlFresh, 10);
    await evidence(ids.ctlFresh, 300);

    const asset = await one(
      `INSERT INTO asset (org_id, name) VALUES ('${orgId}', 'Web server') RETURNING id`,
    );
    const feed = (n: number, score: number, sev: string) =>
      one(`INSERT INTO cve_feed_item (cve_id, source, title, published_at, cvss_score, cvss_severity)
           VALUES ('CVE-A${String(suffix).slice(-8)}-${n}', 'test', 'Test ${n}', now(), ${score}, '${sev}') RETURNING id`);
    const f1 = await feed(1, 9.8, "critical");
    const f2 = await feed(2, 5.0, "medium");
    const f3 = await feed(3, 8.0, "high");
    ids.matchCritical =
      await one(`INSERT INTO cve_asset_match (org_id, cve_id, asset_id, status)
      VALUES ('${orgId}', '${f1}', '${asset}', 'new') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO cve_asset_match (org_id, cve_id, asset_id, status) VALUES
        ('${orgId}', '${f2}', '${asset}', 'new'),
        ('${orgId}', '${f3}', '${asset}', 'acknowledged');`);

    for (const type of [
      "sla_monitor",
      "evidence_review",
      "vendor_signal",
      "compliance_monitor",
    ]) {
      agents[type] =
        await one(`INSERT INTO agent_registration (org_id, agent_type, name, config)
        VALUES ('${orgId}', '${type}', '${type}', '{}') RETURNING id`);
    }

    h.sessionUserId = userId;
    h.sessionEmail = `op398-${suffix}@test.dev`;
    h.sessionName = "OP398 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "agent_recommendation",
        "agent_execution_log",
        "agent_registration",
        "cve_asset_match",
        "asset",
        "evidence",
        "task",
        "work_item",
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
    await suClient.unsafe(
      `DELETE FROM cve_feed_item WHERE cve_id LIKE 'CVE-A${String(suffix).slice(-8)}-%'`,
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

  it("the SLA monitor finds overdue and upcoming tasks, once", async () => {
    const res = await run(agents.sla_monitor!);
    expect(res.status, await res.clone().text()).toBe(201);
    const { data } = (await res.json()) as {
      data: { itemsFound: number; evaluation: { riskLevel: string } };
    };
    expect(data.itemsFound).toBe(3);
    expect(data.evaluation.riskLevel).toBe("high");
    expect(
      Object.fromEntries(
        (await recommendations(agents.sla_monitor!)).map((r) => [
          r.entity_id,
          r.severity,
        ]),
      ),
    ).toEqual({
      [ids.overdue!]: "high",
      [ids.soon!]: "medium",
      [ids.later!]: "low",
    });
    // A second run repeats none of the pending recommendations.
    const again = await run(agents.sla_monitor!);
    expect(
      ((await again.json()) as { data: { recommendationsGenerated: number } })
        .data.recommendationsGenerated,
    ).toBe(0);
  });

  it("the evidence review flags entities whose newest evidence is old", async () => {
    expect((await run(agents.evidence_review!)).status).toBe(201);
    expect(
      Object.fromEntries(
        (await recommendations(agents.evidence_review!)).map((r) => [
          r.entity_id,
          r.severity,
        ]),
      ),
    ).toEqual({ [ids.ctlOld!]: "high", [ids.ctlStale!]: "medium" });
  });

  it("the vendor signal agent reports open CVE matches above the threshold", async () => {
    expect((await run(agents.vendor_signal!)).status).toBe(201);
    expect(await recommendations(agents.vendor_signal!)).toEqual([
      { entity_id: ids.matchCritical, severity: "critical" },
    ]);
  });

  it("refuses an agent type without a data source and records no run", async () => {
    expect((await run(agents.compliance_monitor!)).status).toBe(501);
    const [row] = await suClient.unsafe<
      { status: string; total_run_count: number }[]
    >(
      `SELECT status, total_run_count FROM agent_registration WHERE id = '${agents.compliance_monitor}'`,
    );
    expect(row).toEqual({ status: "idle", total_run_count: 0 });
  });
});
