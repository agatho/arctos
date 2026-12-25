// [OP-396] Real route-chain test for GET /api/v1/isms/soa/diff with
// fromRunId and toRunId under the non-superuser runtime role grc_app.
//
// THE DEFECT. The run-based comparison answered 501.
//
// WHAT THIS TEST PROVES: the control evaluations of two runs of the
// organisation are compared control by control; a foreign run is 404.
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
const ids: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function diff(query: string) {
  const mod =
    (await import("@/app/api/v1/isms/soa/diff/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(`http://localhost/api/v1/isms/soa/diff${query}`);
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET!(req),
  )) as Response;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-396 SoA diff compares two assessment runs", () => {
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
      VALUES ('OP396 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP396 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op396-${suffix}@test.dev', 'OP396 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'isms', 'enabled', true);`);

    const ctl = (title: string) =>
      one(`INSERT INTO control (org_id, title, control_type)
           VALUES ('${orgId}', '${title}', 'preventive') RETURNING id`);
    ids.backup = await ctl("Backup");
    ids.access = await ctl("Access review");
    ids.logging = await ctl("Logging");
    ids.patch = await ctl("Patching");
    ids.crypto = await ctl("Encryption");
    ids.runA = await one(`INSERT INTO assessment_run (org_id, name)
      VALUES ('${orgId}', 'Run 2025') RETURNING id`);
    ids.runB = await one(`INSERT INTO assessment_run (org_id, name)
      VALUES ('${orgId}', 'Run 2026') RETURNING id`);
    ids.foreignRun = await one(`INSERT INTO assessment_run (org_id, name)
      VALUES ('${otherOrgId}', 'Foreign run') RETURNING id`);
    const ev = (run: string, c: string, result: string, maturity: number) =>
      `('${orgId}', '${run}', '${c}', '${result}', ${maturity})`;
    await suClient.unsafe(`
      INSERT INTO assessment_control_eval (org_id, assessment_run_id, control_id, result, current_maturity) VALUES
        ${ev(ids.runA, ids.backup, "partially_effective", 2)},
        ${ev(ids.runA, ids.access, "effective", 4)},
        ${ev(ids.runA, ids.logging, "effective", 3)},
        ${ev(ids.runA, ids.patch, "ineffective", 1)},
        ${ev(ids.runB, ids.backup, "effective", 3)},
        ${ev(ids.runB, ids.access, "ineffective", 1)},
        ${ev(ids.runB, ids.logging, "effective", 3)},
        ${ev(ids.runB, ids.crypto, "partially_effective", 2)};`);

    h.sessionUserId = userId;
    h.sessionEmail = `op396-${suffix}@test.dev`;
    h.sessionName = "OP396 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "assessment_control_eval",
        "assessment_run",
        "control",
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
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("classifies every control between the two runs", async () => {
    const res = await diff(`?fromRunId=${ids.runA}&toRunId=${ids.runB}`);
    expect(res.status, await res.clone().text()).toBe(200);
    const { data } = (await res.json()) as {
      data: {
        summary: Record<string, number>;
        entries: Array<{ controlTitle: string; change: string }>;
      };
    };
    expect(data.summary).toEqual({
      improved: 1,
      worsened: 1,
      unchanged: 1,
      changed: 0,
      added: 1,
      removed: 1,
    });
    expect(data.entries.map((e) => [e.controlTitle, e.change])).toEqual([
      ["Access review", "worsened"],
      ["Backup", "improved"],
      ["Encryption", "added"],
      ["Logging", "unchanged"],
      ["Patching", "removed"],
    ]);
  });

  it("refuses a run of another organisation and a single run id", async () => {
    expect(
      (await diff(`?fromRunId=${ids.runA}&toRunId=${ids.foreignRun}`)).status,
    ).toBe(404);
    expect((await diff(`?fromRunId=${ids.runA}`)).status).toBe(422);
  });
});
