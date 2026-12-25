// [OP-363] Real route-chain test for PUT/GET /api/v1/erm/bowtie/[riskId]
// under the non-superuser runtime role grc_app.
//
// THE DEFECT. PUT replaces the whole bow-tie: it deletes every element and
// inserts the new ones with new ids. Paths had to name their elements by id,
// and the only ids a client could know were the ones just deleted, so every
// bow-tie with a path failed on the foreign key.
//
// WHAT THIS TEST PROVES: paths name elements of the same request by their
// reference id and are stored against the new element ids; a path that does
// not lead from a cause of the request to a consequence of the request is
// refused with 422 and nothing is replaced.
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
let riskId = "";

// Reference ids chosen by the client.
const CAUSE = "11111111-1111-4111-8111-111111111111";
const BARRIER = "22222222-2222-4222-8222-222222222222";
const CONSEQUENCE = "33333333-3333-4333-8333-333333333333";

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

async function call(method: "GET" | "PUT", body?: Record<string, unknown>) {
  const route = await import("@/app/api/v1/erm/bowtie/[riskId]/route");
  const req = new Request(`http://localhost/api/v1/erm/bowtie/${riskId}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const handler = method === "GET" ? route.GET : route.PUT;
  return (await requestDbStorage.run(makeBaseStore(), () =>
    handler(req, { params: Promise.resolve({ riskId }) }),
  )) as Response;
}

const elements = [
  { id: CAUSE, type: "cause", title: "Phishing-Mail mit Schadcode" },
  {
    id: BARRIER,
    type: "barrier",
    title: "E-Mail-Filter",
    effectiveness: "effective",
  },
  { id: CONSEQUENCE, type: "consequence", title: "Ransomware-Befall" },
];

describe("OP-363 bow-tie with paths is saved under grc_app", () => {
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
      VALUES ('erm', 'ERM', 'ERM', 1) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP363 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op363-${suffix}@test.dev', 'OP363 Risk Manager', 'x') RETURNING id`,
    );
    userId = u!.id;
    const [r] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO risk (org_id, title, risk_category, risk_source)
       VALUES ('${orgId}', 'OP363 Risk', 'cyber', 'isms') RETURNING id`,
    );
    riskId = r!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'erm', 'enabled', true);`);

    h.sessionUserId = userId;
    h.sessionEmail = `op363-${suffix}@test.dev`;
    h.sessionName = "OP363 Risk Manager";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "risk_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      await suClient.unsafe(
        `DELETE FROM bowtie_path WHERE risk_id IN (SELECT id FROM risk WHERE org_id = '${orgId}')`,
      );
      for (const table of [
        "bowtie_element",
        "risk",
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

  it("stores a path against the new element ids", async () => {
    const res = await call("PUT", {
      elements,
      paths: [
        {
          sourceElementId: CAUSE,
          targetElementId: CONSEQUENCE,
          barrierIds: [BARRIER],
        },
      ],
    });
    expect(res.status, await res.clone().text()).toBe(200);

    const got = await call("GET");
    expect(got.status).toBe(200);
    const { data } = (await got.json()) as {
      data: {
        elements: Array<{ id: string; type: string }>;
        paths: Array<{
          sourceElementId: string;
          targetElementId: string;
          barrierIds: string[];
        }>;
      };
    };
    const idOf = (type: string) =>
      data.elements.find((e) => e.type === type)!.id;
    expect(data.elements).toHaveLength(3);
    expect(data.paths).toHaveLength(1);
    expect(data.paths[0]!.sourceElementId).toBe(idOf("cause"));
    expect(data.paths[0]!.targetElementId).toBe(idOf("consequence"));
    expect(data.paths[0]!.barrierIds).toEqual([idOf("barrier")]);
  });

  it("saving the same bow-tie again replaces it", async () => {
    const res = await call("PUT", {
      elements,
      paths: [{ sourceElementId: CAUSE, targetElementId: CONSEQUENCE }],
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const [n] = await suClient.unsafe<{ e: number; p: number }[]>(
      `SELECT (SELECT count(*)::int FROM bowtie_element WHERE risk_id = '${riskId}') AS e,
              (SELECT count(*)::int FROM bowtie_path WHERE risk_id = '${riskId}') AS p`,
    );
    expect(n).toEqual({ e: 3, p: 1 });
  });

  it("refuses a path that does not lead from a cause to a consequence", async () => {
    const res = await call("PUT", {
      elements,
      paths: [{ sourceElementId: CONSEQUENCE, targetElementId: CAUSE }],
    });
    expect(res.status).toBe(422);
    const [n] = await suClient.unsafe<{ p: number }[]>(
      `SELECT count(*)::int AS p FROM bowtie_path WHERE risk_id = '${riskId}'`,
    );
    expect(n!.p).toBe(1);
  });
});
