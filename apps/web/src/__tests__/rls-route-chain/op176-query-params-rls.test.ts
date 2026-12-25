// [OP-176] Real route-chain test, under the runtime role grc_app, for the
// query parameters that were validated and then discarded.
//
// THE DEFECT. Three routes accepted a parameter, checked it with Zod and
// never used it: `status` in role-dashboards/data/auditor, `timeRange` in
// role-dashboards/data/department-manager, `depth` in
// predictive-risk/correlations. A fourth, `departmentId`, had no target in
// the schema at all.
//
// WHAT THIS TEST PROVES: each kept parameter changes the answer computed by
// the database for the same data, and the removed one is refused (422)
// instead of being silently ignored.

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
        "x-request-id": "op176-test",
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

// Four entities forming a chain A -> B -> C -> D in `correlated_entities`.
const A = "a0000000-0000-4000-8000-000000000176";
const B = "b0000000-0000-4000-8000-000000000176";
const C = "c0000000-0000-4000-8000-000000000176";
const D = "d0000000-0000-4000-8000-000000000176";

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

const get = (url: string) => {
  h.path = new URL(url).pathname;
  h.method = "GET";
  return new Request(url, { method: "GET" });
};

const call = (fn: () => Promise<Response>) =>
  requestDbStorage.run(makeBaseStore(), fn) as Promise<Response>;

async function getJson(
  handler: (req: Request) => Promise<Response>,
  url: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await call(() => handler(get(url)));
  return {
    status: res.status,
    body: (await res.json()) as Record<string, unknown>,
  };
}

describe("OP-176 query parameters take effect under grc_app", () => {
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
      VALUES ('erm', 'ERM', 'ERM', 1)
      ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP176 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op176-${suffix}@test.dev', 'OP176 Admin', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'erm', 'enabled', true);`);

    // Findings: two open, one closed, all raised in the last month.
    await suClient.unsafe(`
      INSERT INTO finding (org_id, title, severity, status, source) VALUES
        ('${orgId}', 'F1', 'minor_nonconformity', 'identified', 'audit'),
        ('${orgId}', 'F2', 'minor_nonconformity', 'in_remediation', 'audit'),
        ('${orgId}', 'F3', 'major_nonconformity', 'closed', 'audit');`);

    // Tasks of the caller: one completed ten days ago, one 200 days ago,
    // one still open.
    await suClient.unsafe(`
      INSERT INTO task (org_id, title, status, assignee_id, created_by, completed_at) VALUES
        ('${orgId}', 'T recent', 'done', '${userId}', '${userId}', now() - interval '10 days'),
        ('${orgId}', 'T old', 'done', '${userId}', '${userId}', now() - interval '200 days'),
        ('${orgId}', 'T open', 'open', '${userId}', '${userId}', NULL);`);

    const [model] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO risk_prediction_model
         (org_id, name, model_type, algorithm, target_metric)
       VALUES ('${orgId}', 'OP176 model', 'correlation', 'ensemble', 'risk_score')
       RETURNING id`,
    );
    const edge = (id: string, correlation: number) =>
      JSON.stringify([{ entityType: "risk", entityId: id, correlation }]);
    for (const [from, to, corr] of [
      [A, B, 0.8],
      [B, C, 0.7],
      [C, D, 0.9],
    ] as const) {
      await suClient.unsafe(
        `INSERT INTO risk_prediction
           (model_id, org_id, entity_type, entity_id, prediction_type,
            predicted_value, prediction_horizon_days, confidence,
            correlated_entities)
         VALUES ($1, $2, 'risk', $3, 'correlation', 1, 30, 80, $4::jsonb)`,
        [model!.id, orgId, from, edge(to, corr)],
      );
    }

    h.sessionUserId = userId;
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    // The request connection is released fire-and-forget once a response
    // body has been read; give the last releases a moment before closing the
    // pool, or end() can wait on a release that started after it (same as
    // auditor-independence-dpms-rules-rls.test.ts).
    await new Promise((resolve) => setTimeout(resolve, 500));
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "risk_prediction",
        "risk_prediction_model",
        "finding",
        "task",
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
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
  }, 180_000);

  it("auditor: `status` restricts the findings breakdown", async () => {
    const { GET } =
      await import("@/app/api/v1/role-dashboards/data/auditor/route");
    const base = "http://localhost/api/v1/role-dashboards/data/auditor";
    const count = (body: Record<string, unknown>) =>
      (
        (body.data as { findingsOverview: Array<{ count: number }> })
          .findingsOverview ?? []
      ).reduce((sum, row) => sum + row.count, 0);

    const all = await getJson(GET, base);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(count(all.body)).toBe(3);

    const closed = await getJson(GET, `${base}?status=closed`);
    expect(closed.status).toBe(200);
    expect(count(closed.body)).toBe(1);

    const open = await getJson(GET, `${base}?status=identified,in_remediation`);
    expect(count(open.body)).toBe(2);

    // The old vocabulary is not a value of `finding_status`; it is refused
    // rather than mapped or ignored.
    const legacy = await getJson(GET, `${base}?status=open`);
    expect(legacy.status).toBe(422);
  });

  it("department-manager: `timeRange` bounds the completed tasks", async () => {
    const { GET } =
      await import("@/app/api/v1/role-dashboards/data/department-manager/route");
    const base =
      "http://localhost/api/v1/role-dashboards/data/department-manager";
    const completed = (body: Record<string, unknown>) =>
      (body.data as { tasks: { completed_tasks: number; open_tasks: number } })
        .tasks;

    const all = await getJson(GET, base);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect(completed(all.body).completed_tasks).toBe(2);

    const month = await getJson(GET, `${base}?timeRange=month`);
    expect(completed(month.body).completed_tasks).toBe(1);
    // Stock figures stay unbounded.
    expect(completed(month.body).open_tasks).toBe(1);

    const year = await getJson(GET, `${base}?timeRange=year`);
    expect(completed(year.body).completed_tasks).toBe(2);
  });

  it("department-manager: `departmentId` is refused, not ignored", async () => {
    const { GET } =
      await import("@/app/api/v1/role-dashboards/data/department-manager/route");
    const res = await getJson(
      GET,
      `http://localhost/api/v1/role-dashboards/data/department-manager?departmentId=${A}`,
    );
    expect(res.status).toBe(422);
  });

  it("correlations: `depth` limits the hops of the network", async () => {
    const { GET } =
      await import("@/app/api/v1/predictive-risk/correlations/route");
    const url = (q: string) =>
      `http://localhost/api/v1/predictive-risk/correlations?entityType=risk&entityId=${A}${q}`;
    const ids = (body: Record<string, unknown>) =>
      (body.network as Array<{ entityId: string; depth: number }>).map(
        (n) => `${n.entityId.slice(0, 1)}@${n.depth}`,
      );

    const one = await getJson(GET, url("&depth=1"));
    expect(one.status, JSON.stringify(one.body)).toBe(200);
    expect(ids(one.body)).toEqual(["b@1"]);

    const two = await getJson(GET, url("&depth=2"));
    expect(ids(two.body)).toEqual(["b@1", "c@2"]);

    const three = await getJson(GET, url("&depth=3"));
    expect(ids(three.body)).toEqual(["b@1", "c@2", "d@3"]);

    // The threshold applies on every hop: B -> C (0.7) is cut at 0.75, so
    // C and D are unreachable however deep the walk goes.
    const strict = await getJson(GET, url("&depth=3&minCorrelation=0.75"));
    expect(ids(strict.body)).toEqual(["b@1"]);
  });
});
