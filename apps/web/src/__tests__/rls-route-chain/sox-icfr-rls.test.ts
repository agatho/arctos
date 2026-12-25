// [OP-407] Real route-chain test for the SOX / ICFR routes under the runtime
// role grc_app.
//
// THE DEFECT. Both SOX pages were stubs (one read an API route that never
// existed), and the walkthrough and deficiency routes stored a control id of
// another organisation as given.
//
// WHAT THIS TEST PROVES: walkthroughs and deficiencies only for own
// controls; the ICFR conclusion of a year follows the tests and deficiencies;
// an approved scope is frozen until it is reopened.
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
const ctl: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function call(
  path: string,
  method: "GET" | "POST" | "PUT",
  body?: unknown,
): Promise<Response> {
  const modules: Record<string, () => Promise<unknown>> = {
    overview: () => import("@/app/api/v1/ics/sox/overview/route"),
    walkthroughs: () => import("@/app/api/v1/ics/sox/walkthroughs/route"),
    scoping: () => import("@/app/api/v1/ics/sox/scoping/route"),
    "scoping/status": () => import("@/app/api/v1/ics/sox/scoping/status/route"),
    deficiencies: () => import("@/app/api/v1/ics/deficiencies/route"),
  };
  const key = path.split("?")[0]!;
  const mod = (await modules[key]!()) as Record<string, Handler>;
  const base =
    key === "deficiencies"
      ? "http://localhost/api/v1/ics/deficiencies"
      : `http://localhost/api/v1/ics/sox/${path}`;
  const req = new Request(base, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req),
  )) as Response;
}

async function overview() {
  const res = await call("overview?year=2026", "GET");
  expect(res.status).toBe(200);
  return (
    (await res.json()) as {
      data: {
        summary: {
          conclusion: string;
          controls: number;
          openDeficiencies: { material_weakness: number };
        };
        controls: Array<{ title: string; conclusion: string; design: string }>;
      };
    }
  ).data;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-407 SOX / ICFR conclusion, scope and walkthroughs", () => {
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
      VALUES ('ics', 'ICS', 'ICS', 4) ON CONFLICT DO NOTHING`);
    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP407 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP407 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op407-${suffix}@test.dev', 'OP407 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'ics', 'enabled', true);`);
    const control = (org: string, title: string, assertions: string) =>
      one(`INSERT INTO control (org_id, title, control_type, assertions)
           VALUES ('${org}', '${title}', 'preventive', ${assertions})
           RETURNING id`);
    ctl.payments = await control(
      orgId,
      "Payment approval",
      "ARRAY['completeness','accuracy']",
    );
    ctl.close = await control(orgId, "Month-end close", "ARRAY['valuation']");
    ctl.it = await control(orgId, "Server patching", "'{}'::text[]");
    ctl.foreign = await control(
      otherOrgId,
      "Foreign control",
      "ARRAY['existence']",
    );
    await suClient.unsafe(`
      INSERT INTO control_test (org_id, control_id, test_type, status, toe_result, test_date)
      VALUES ('${orgId}', '${ctl.payments}', 'operating_effectiveness',
              'completed', 'effective', '2026-03-01')`);

    h.sessionUserId = userId;
    h.sessionEmail = `op407-${suffix}@test.dev`;
    h.sessionName = "OP407 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "control_deficiency",
        "sox_walkthrough",
        "sox_scoping",
        "control_test",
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

  it("records walkthroughs and deficiencies only for own controls", async () => {
    const walkthrough = (controlId: string) =>
      call("walkthroughs", "POST", {
        controlId,
        fiscalYear: 2026,
        narrative: "Traced one payment from request to release",
        controlDesignEffective: true,
      });
    expect((await walkthrough(ctl.foreign!)).status).toBe(422);
    expect((await walkthrough(ctl.payments!)).status).toBe(201);
    expect(
      (
        await call("deficiencies", "POST", {
          controlId: ctl.foreign,
          title: "Foreign",
          classification: "deficiency",
        })
      ).status,
    ).toBe(422);
  });

  it("concludes ICFR from tests and deficiencies of the year", async () => {
    let d = await overview();
    expect(d.controls.map((c) => [c.title, c.conclusion]).sort()).toEqual([
      ["Month-end close", "not_tested"],
      ["Payment approval", "effective"],
    ]);
    expect(d.summary.conclusion).toBe("incomplete");

    const res = await call("deficiencies", "POST", {
      controlId: ctl.close,
      title: "Accruals not reviewed",
      classification: "material_weakness",
    });
    expect(res.status, await res.clone().text()).toBe(201);
    d = await overview();
    expect(d.summary.conclusion).toBe("not_effective");
    expect(d.summary.openDeficiencies.material_weakness).toBe(1);
  });

  it("approves the scope, freezes it and reopens it", async () => {
    const put = () =>
      call("scoping", "PUT", {
        fiscalYear: 2026,
        materialityThreshold: 250000,
        scopedAccounts: ["Revenue", "Accounts payable"],
        scopedAssertions: ["completeness", "existence"],
      });
    expect((await put()).status).toBe(200);
    const approved = await call("scoping/status", "POST", {
      fiscalYear: 2026,
      status: "approved",
    });
    expect(approved.status).toBe(200);
    const row = (
      (await approved.json()) as {
        data: {
          inScopeControls: number;
          totalControls: number;
          coveragePct: string;
        };
      }
    ).data;
    expect(row).toMatchObject({
      inScopeControls: 2,
      totalControls: 3,
      coveragePct: "50.00",
    });
    expect((await put()).status).toBe(409);
    expect(
      (
        await call("scoping/status", "POST", {
          fiscalYear: 2026,
          status: "draft",
        })
      ).status,
    ).toBe(200);
    expect((await put()).status).toBe(200);
  });
});
