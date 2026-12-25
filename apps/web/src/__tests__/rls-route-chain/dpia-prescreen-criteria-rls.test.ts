// [OP-525] Real route-chain test, under the runtime role grc_app, for the
// stored DPIA pre-screening.
//
// THE DEFECTS. The criteria a DPO ticked in the first step of the DPIA
// wizard lived only in the browser and were gone after a reload, and every
// PUT on a DPIA that did not name dpoConsultationRequired reset it to false
// (Zod 4 applies the `.default(false)` of the create schema inside the
// `.partial()` update schema).
//
// WHAT THIS TEST PROVES: PUT /dpms/dpia/:id stores the matched criterion
// codes and GET returns them, a partial PUT leaves the other fields alone,
// malformed or duplicate codes are refused with 422, and only the roles the
// route admits may write.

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
            name: "OP525 User",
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
let orgId = "";
const users: Record<string, string> = {};
let dpiaId = "";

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

function as(key: string, ...roles: string[]) {
  h.sessionUserId = users[key]!;
  h.currentOrgId = orgId;
  h.roles = roles.map((role) => ({ orgId, role }));
}

const json = (method: string, body: unknown) =>
  new Request("http://localhost/x", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const call = (fn: () => Promise<Response>) =>
  requestDbStorage.run(makeBaseStore(), fn) as Promise<Response>;

describe("OP-525 DPIA pre-screening under grc_app", () => {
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
      VALUES ('dpms', 'Datenschutz', 'Data protection', 7)
      ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP525 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    for (const key of ["dpo", "manager"]) {
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op525-${key}-${suffix}@test.dev', 'OP525 ${key}', 'x') RETURNING id`,
      );
      users[key] = u!.id;
    }
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${users.dpo}', '${orgId}', 'dpo'),
        ('${users.manager}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${orgId}', 'dpms', 'enabled', true);`);

    const [d] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO dpia (org_id, title, status, dpo_consultation_required)
       VALUES ('${orgId}', 'Video surveillance', 'in_progress', true) RETURNING id`,
    );
    dpiaId = d!.id;
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "dpia",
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
    for (const id of Object.values(users)) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
  }, 180_000);

  it("stores the matched criteria and returns them, leaving the other fields alone", async () => {
    as("dpo", "dpo");
    const { PUT, GET } = await import("@/app/api/v1/dpms/dpia/[id]/route");
    const put = await call(() =>
      PUT(json("PUT", { prescreenCriteria: ["DPIA-01", "DPIA-03"] }), {
        params: Promise.resolve({ id: dpiaId }),
      }),
    );
    expect(put.status, await put.clone().text()).toBe(200);

    const get = await call(() =>
      GET(new Request("http://localhost/x"), {
        params: Promise.resolve({ id: dpiaId }),
      }),
    );
    expect(get.status).toBe(200);
    const { data } = await get.json();
    expect(data.prescreenCriteria).toEqual(["DPIA-01", "DPIA-03"]);
    // The partial PUT did not reset the DPO consultation flag.
    expect(data.dpoConsultationRequired).toBe(true);

    const [row] = await suClient.unsafe<
      { prescreen_criteria: string[]; dpo_consultation_required: boolean }[]
    >(
      `SELECT prescreen_criteria, dpo_consultation_required FROM dpia WHERE id = '${dpiaId}'`,
    );
    expect(row).toEqual({
      prescreen_criteria: ["DPIA-01", "DPIA-03"],
      dpo_consultation_required: true,
    });
  });

  it("refuses malformed and duplicate codes", async () => {
    as("dpo", "dpo");
    const { PUT } = await import("@/app/api/v1/dpms/dpia/[id]/route");
    for (const prescreenCriteria of [
      ["DPIA-01", "DPIA-01"],
      ["dpia 01; drop"],
      "DPIA-01",
    ]) {
      const res = await call(() =>
        PUT(json("PUT", { prescreenCriteria }), {
          params: Promise.resolve({ id: dpiaId }),
        }),
      );
      expect(res.status, JSON.stringify(prescreenCriteria)).toBe(422);
    }
  });

  it("leaves the selection to the roles the route admits", async () => {
    as("manager", "risk_manager");
    const { PUT } = await import("@/app/api/v1/dpms/dpia/[id]/route");
    const res = await call(() =>
      PUT(json("PUT", { prescreenCriteria: [] }), {
        params: Promise.resolve({ id: dpiaId }),
      }),
    );
    expect(res.status).toBe(403);
    const [row] = await suClient.unsafe<{ prescreen_criteria: string[] }[]>(
      `SELECT prescreen_criteria FROM dpia WHERE id = '${dpiaId}'`,
    );
    expect(row!.prescreen_criteria).toEqual(["DPIA-01", "DPIA-03"]);
  });
});
