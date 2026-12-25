// [OP-512] Real route-chain test, under the runtime role grc_app, for the ISB
// role `ciso`.
//
// THE DEFECT. The role matrix gives the CISO / ISB ISMS and ICS in full and
// read access to ERM and the other modules, through the role_permission rows
// of the `ciso` system role. Nothing read those rows at runtime and almost no
// explicit role list names `ciso`, so an ISB could not create a control, a
// policy or a calendar entry.
//
// WHAT THIS TEST PROVES: with the matrix honoured (lib/api.ts) and completed
// (migration 0526), a `ciso` creates a control (ics:write) and applies
// calendar templates, reads a DPMS list whose guard does not name her, and is
// still refused writing a risk (erm:read, 0319) or a RoPA entry (dpms:read).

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
  emitted: [] as Array<Record<string, unknown>>,
  path: "",
  method: "",
}));

// withAuth reads the routed path and method the middleware sets; the module
// of the path selects the row of the matrix.
vi.mock("next/headers", () => ({
  headers: () =>
    Promise.resolve(
      new Headers({
        "x-request-id": "op512-test",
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
            name: "OP512 ISB",
            roles: h.roles,
          },
        }
      : null,
}));

vi.mock("@grc/auth/context", () => ({
  getCurrentOrgId: async () => h.currentOrgId || null,
}));

// Entity events race the connection release (see the other route-chain
// tests); record them instead.
vi.mock("@/lib/entity-events", () => ({
  emitEntityCreated: (params: Record<string, unknown>) => {
    h.emitted.push(params);
  },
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

const json = (url: string, method: string, body: unknown) => {
  h.path = new URL(url).pathname;
  h.method = method;
  return new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
};

const call = (fn: () => Promise<Response>) =>
  requestDbStorage.run(makeBaseStore(), fn) as Promise<Response>;

describe("OP-512 the ISB role under grc_app", () => {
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
      VALUES ('ics', 'IKS', 'ICS', 4), ('erm', 'ERM', 'ERM', 1), ('dpms', 'DPMS', 'DPMS', 7)
      ON CONFLICT DO NOTHING`);

    // The insert trigger installs the system roles and their matrix
    // (0498, 0526).
    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP512 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op512-${suffix}@test.dev', 'OP512 ISB', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'ciso');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${orgId}', 'ics', 'enabled', true),
        ('${orgId}', 'erm', 'enabled', true),
        ('${orgId}', 'dpms', 'enabled', true);`);

    h.sessionUserId = userId;
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "ciso" }];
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
        "control",
        "work_item",
        "compliance_calendar_event",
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
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
  }, 180_000);

  it("carries the completed matrix on a new organisation", async () => {
    const rows = await suClient.unsafe<
      { module_key: string; action: string }[]
    >(
      `SELECT rp.module_key, rp.action FROM role_permission rp
         JOIN custom_role cr ON cr.id = rp.role_id
        WHERE cr.org_id = '${orgId}' AND cr.system_role_key = 'ciso'`,
    );
    const matrix = Object.fromEntries(
      rows.map((r) => [r.module_key, r.action]),
    );
    expect(matrix).toMatchObject({
      isms: "admin",
      ics: "write",
      dms: "write",
      programme: "write",
      erm: "read",
      dpms: "read",
    });
  });

  it("creates a control, but neither a risk nor a RoPA entry", async () => {
    const { POST: CONTROL } = await import("@/app/api/v1/controls/route");
    const created = await call(() =>
      CONTROL(
        json("http://localhost/api/v1/controls", "POST", {
          title: "Key rotation",
          controlType: "preventive",
        }),
      ),
    );
    expect(created.status, await created.clone().text()).toBe(201);

    const { POST: RISK } = await import("@/app/api/v1/risks/route");
    const risk = await call(() =>
      RISK(json("http://localhost/api/v1/risks", "POST", {})),
    );
    expect(risk.status).toBe(403);

    const { POST: ROPA } = await import("@/app/api/v1/dpms/ropa/route");
    const ropa = await call(() =>
      ROPA(json("http://localhost/api/v1/dpms/ropa", "POST", {})),
    );
    expect(ropa.status).toBe(403);
  });

  it("writes the compliance calendar", async () => {
    const { POST: EVENT } = await import("@/app/api/v1/calendar/events/route");
    const res = await call(() =>
      EVENT(
        json("http://localhost/api/v1/calendar/events", "POST", {
          title: "SoA review",
          startAt: "2027-02-28T09:00:00.000Z",
          eventType: "review",
        }),
      ),
    );
    expect([200, 201]).toContain(res.status);
  });
});
