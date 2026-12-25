// [OP-388] Real route-chain test for POST /api/v1/bpm/mining and
// GET /api/v1/bpm/mining/[id]/analysis under grc_app.
//
// THE DEFECT. The import stored "importing" and queued nothing; no event
// reached the database and no analysis existed.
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
let foreignProcessId = "";
let logId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

const CSV = [
  "case_id;activity;timestamp",
  "1;Order received;2026-10-01T08:00:00Z",
  "1;Picked;2026-10-01T09:00:00Z",
  "1;Shipped;2026-10-01T12:00:00Z",
  "2;Order received;2026-10-02T08:00:00Z",
  "2;Picked;2026-10-02T09:00:00Z",
  "2;Picked;2026-10-02T11:00:00Z",
  "2;Shipped;2026-10-02T13:00:00Z",
].join("\n");

const mapping = {
  caseId: "case_id",
  activity: "activity",
  timestamp: "timestamp",
};

async function importLog(body: unknown) {
  const mod =
    (await import("@/app/api/v1/bpm/mining/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request("http://localhost/api/v1/bpm/mining", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

async function analysis(id: string) {
  const mod =
    (await import("@/app/api/v1/bpm/mining/[id]/analysis/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(`http://localhost/api/v1/bpm/mining/${id}/analysis`);
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET!(req, { params: Promise.resolve({ id }) }),
  )) as Response;
}

describe("OP-388 process mining import and analysis under grc_app", () => {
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
      VALUES ('bpm', 'BPM', 'BPM', 6) ON CONFLICT DO NOTHING`);

    const ids: string[] = [];
    for (const name of ["OP388 Org", "OP388 Other Org"]) {
      const [o] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      ids.push(o!.id);
    }
    [orgId, otherOrgId] = ids as [string, string];
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op388-${suffix}@test.dev', 'OP388 Process Owner', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'process_owner');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'bpm', 'enabled', true);`);
    const [p] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO process (org_id, name, created_by)
       VALUES ('${otherOrgId}', 'Foreign process', '${userId}') RETURNING id`,
    );
    foreignProcessId = p!.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op388-${suffix}@test.dev`;
    h.sessionName = "OP388 Process Owner";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "process_owner" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "process_event",
        "process_event_log",
        "process",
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

  it("imports a CSV log completely instead of leaving it 'importing'", async () => {
    const res = await importLog({
      importName: "Shipments October",
      formatSource: "csv",
      csv: CSV,
      columnMapping: mapping,
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const { data } = (await res.json()) as {
      data: {
        id: string;
        status: string;
        eventCount: number;
        caseCount: number;
        activityCount: number;
        dateRangeStart: string;
      };
    };
    logId = data.id;
    expect(data).toMatchObject({
      status: "completed",
      eventCount: 7,
      caseCount: 2,
      activityCount: 3,
      dateRangeStart: "2026-10-01",
    });
    const [n] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM process_event WHERE event_log_id = '${logId}'`,
    );
    expect(n!.n).toBe(7);
  });

  it("refuses an unreadable log or a foreign process and stores nothing", async () => {
    const bad = await importLog({
      importName: "Broken",
      formatSource: "csv",
      csv: "case_id;activity;timestamp\n1;Order;soon",
      columnMapping: mapping,
    });
    expect(bad.status).toBe(422);
    const foreign = await importLog({
      importName: "Foreign",
      formatSource: "csv",
      processId: foreignProcessId,
      csv: CSV,
      columnMapping: mapping,
    });
    expect(foreign.status).toBe(404);
    const [n] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM process_event_log WHERE org_id = '${orgId}'`,
    );
    expect(n!.n).toBe(1);
  });

  it("analyses the stored events", async () => {
    const res = await analysis(logId);
    expect(res.status, await res.clone().text()).toBe(200);
    const { data } = (await res.json()) as {
      data: {
        analysis: {
          caseCount: number;
          variants: Array<{ trace: string[]; cases: number }>;
          rework: Array<{ activity: string; cases: number }>;
          throughput: { averageHours: number };
        };
      };
    };
    expect(data.analysis.caseCount).toBe(2);
    expect(data.analysis.variants).toHaveLength(2);
    expect(data.analysis.rework).toEqual([{ activity: "Picked", cases: 1 }]);
    // 4 h and 5 h
    expect(data.analysis.throughput.averageHours).toBe(4.5);
  });
});
