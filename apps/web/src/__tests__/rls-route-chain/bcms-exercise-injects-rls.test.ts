// [OP-397] Real route-chain test for exercise scenarios and injects
// (POST /bcms/exercises with scenarioId, /bcms/exercises/[id]/injects)
// under the non-superuser runtime role grc_app.
//
// THE DEFECT. Scenario templates and the inject log had tables but no
// routes; an exercise could not be tied to a scenario at all.
//
// WHAT THIS TEST PROVES: an exercise takes a scenario template, its injects
// are triggered once each while executing, responses are recorded for
// triggered injects, another organisation's exercise is out of reach.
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
let exerciseId = "";
let foreignExerciseId = "";
const SCENARIO = "b0e5c1a0-0397-4000-8000-000000000002";

type Handler = (...args: unknown[]) => Promise<Response>;

async function createExercise(body: unknown) {
  const mod =
    (await import("@/app/api/v1/bcms/exercises/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request("http://localhost/api/v1/bcms/exercises", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

async function injects(
  method: "GET" | "POST" | "PATCH",
  id: string,
  body?: unknown,
) {
  const mod =
    (await import("@/app/api/v1/bcms/exercises/[id]/injects/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(
    `http://localhost/api/v1/bcms/exercises/${id}/injects`,
    {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req, { params: Promise.resolve({ id }) }),
  )) as Response;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-397 BCMS exercises run against a scenario with injects", () => {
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
      VALUES ('bcms', 'BCMS', 'BCMS', 6) ON CONFLICT DO NOTHING`);

    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP397 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP397 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op397-${suffix}@test.dev', 'OP397 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'bcms', 'enabled', true);`);
    foreignExerciseId =
      await one(`INSERT INTO bc_exercise (org_id, title, exercise_type, planned_date, scenario_id, status)
      VALUES ('${otherOrgId}', 'Foreign drill', 'tabletop', '2026-11-01', '${SCENARIO}', 'executing') RETURNING id`);

    h.sessionUserId = userId;
    h.sessionEmail = `op397-${suffix}@test.dev`;
    h.sessionName = "OP397 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      await suClient.unsafe(
        `DELETE FROM bc_exercise_inject_log WHERE exercise_id IN
           (SELECT id FROM bc_exercise WHERE org_id = '${id}')`,
      );
      for (const table of [
        "bc_exercise",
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

  it("creates an exercise on a scenario template and refuses an unknown one", async () => {
    const base = {
      title: "Power drill",
      exerciseType: "tabletop",
      plannedDate: "2026-11-15",
      objectives: [{ title: "Switch to the alternate site" }],
    };
    expect(
      (
        await createExercise({
          ...base,
          scenarioId: "00000000-0000-4000-8000-000000000000",
        })
      ).status,
    ).toBe(422);
    const res = await createExercise({ ...base, scenarioId: SCENARIO });
    expect(res.status, await res.clone().text()).toBe(201);
    exerciseId = ((await res.json()) as { data: { id: string } }).data.id;
  });

  it("lists the scenario injects and triggers them only while executing", async () => {
    const list = await injects("GET", exerciseId);
    expect(list.status).toBe(200);
    const { data } = (await list.json()) as {
      data: { injects: Array<{ index: number; offsetMinutes: number }> };
    };
    expect(data.injects.map((i) => i.offsetMinutes)).toEqual([0, 30, 75]);

    expect((await injects("POST", exerciseId, { injectIndex: 0 })).status).toBe(
      409,
    );
    await suClient.unsafe(
      `UPDATE bc_exercise SET status = 'executing' WHERE id = '${exerciseId}'`,
    );
    expect((await injects("POST", exerciseId, { injectIndex: 0 })).status).toBe(
      201,
    );
    expect((await injects("POST", exerciseId, { injectIndex: 0 })).status).toBe(
      409,
    );
    expect((await injects("POST", exerciseId, { injectIndex: 9 })).status).toBe(
      422,
    );
  });

  it("records a response to a triggered inject only", async () => {
    const res = await injects("PATCH", exerciseId, {
      injectIndex: 0,
      teamResponse: "Crisis team convened after 10 minutes",
      scores: { timeliness: 4, completeness: 3, communication: 4, decision: 3 },
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const row = ((await res.json()) as { data: { respondedAt: string | null } })
      .data;
    expect(row.respondedAt).not.toBeNull();
    expect(
      (
        await injects("PATCH", exerciseId, {
          injectIndex: 1,
          teamResponse: "x",
        })
      ).status,
    ).toBe(409);
  });

  it("does not reach another organisation's exercise", async () => {
    expect((await injects("GET", foreignExerciseId)).status).toBe(404);
    expect(
      (await injects("POST", foreignExerciseId, { injectIndex: 0 })).status,
    ).toBe(404);
  });
});
