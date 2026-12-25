// [OP-381] Real route-chain test for /api/v1/whistleblowing/investigations
// and /protection under the non-superuser runtime role grc_app.
//
// THE DEFECTS. Both create routes took the case id from the request and
// inserted it; a foreign-key check does not go through RLS, so another
// organisation's case was accepted. The auditor, kept for read-only
// oversight, received the reporter's identity and could open, advance and
// create records. A case could get several investigations, and protection
// cases never got a review date.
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
let auditorId = "";
let caseId = "";
let foreignCaseId = "";
let investigationId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

async function call(
  route: "investigations" | "protection",
  method: string,
  query: string,
  body?: unknown,
) {
  const mod = (route === "investigations"
    ? await import("@/app/api/v1/whistleblowing/investigations/route")
    : await import("@/app/api/v1/whistleblowing/protection/route")) as unknown as Record<
    string,
    Handler
  >;
  const req = new Request(
    `http://localhost/api/v1/whistleblowing/${route}${query}`,
    {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req),
  )) as Response;
}

function actAs(id: string, role: string) {
  h.sessionUserId = id;
  h.sessionEmail = `${id}@test.dev`;
  h.sessionName = `OP381 ${role}`;
  h.roles = [{ orgId, role }];
}

async function newCase(org: string, n: string): Promise<string> {
  const [r] = await suClient.unsafe<{ id: string }[]>(
    `INSERT INTO wb_report (org_id, report_token, token_expires_at, category, description)
     VALUES ('${org}', 'op381-${n}-${suffix}', now() + interval '1 year', 'fraud', 'Report ${n}') RETURNING id`,
  );
  const [c] = await suClient.unsafe<{ id: string }[]>(
    `INSERT INTO wb_case (org_id, report_id, case_number, acknowledge_deadline, response_deadline)
     VALUES ('${org}', '${r!.id}', 'WB-${n}-${String(suffix).slice(-6)}', now() + interval '7 days', now() + interval '3 months') RETURNING id`,
  );
  return c!.id;
}

describe("OP-381 whistleblowing investigations and protection under grc_app", () => {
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
      VALUES ('whistleblowing', 'Hinweisgebersystem', 'Whistleblowing', 12)
      ON CONFLICT DO NOTHING`);

    const ids: string[] = [];
    for (const name of ["OP381 Org", "OP381 Other Org"]) {
      const [o] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      ids.push(o!.id);
    }
    [orgId, otherOrgId] = ids as [string, string];
    for (const [who, role] of [
      ["officer", "whistleblowing_officer"],
      ["auditor", "auditor"],
    ] as const) {
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op381-${who}-${suffix}@test.dev', 'OP381 ${who}', 'x') RETURNING id`,
      );
      await suClient.unsafe(
        `INSERT INTO user_organization_role (user_id, org_id, role)
         VALUES ('${u!.id}', '${orgId}', '${role}')`,
      );
      if (who === "officer") userId = u!.id;
      else auditorId = u!.id;
    }
    await suClient.unsafe(
      `INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
       VALUES ('${orgId}', 'whistleblowing', 'enabled', true)`,
    );
    caseId = await newCase(orgId, "1");
    foreignCaseId = await newCase(otherOrgId, "2");

    h.currentOrgId = orgId;
    actAs(userId, "whistleblowing_officer");
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      await suClient.unsafe(
        `DELETE FROM wb_investigation_log WHERE investigation_id IN
           (SELECT id FROM wb_investigation WHERE org_id = '${id}')`,
      );
      for (const table of [
        "wb_investigation",
        "wb_protection_case",
        "wb_case",
        "wb_report",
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
    for (const id of [userId, auditorId]) {
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("refuses another organisation's case", async () => {
    const inv = await call("investigations", "POST", "", {
      caseId: foreignCaseId,
    });
    expect(inv.status).toBe(404);
    const prot = await call("protection", "POST", "", {
      caseId: foreignCaseId,
      protectionStartDate: "2026-10-01",
    });
    expect(prot.status).toBe(404);
  });

  it("opens one investigation per case and advances it", async () => {
    const res = await call("investigations", "POST", "", {
      caseId,
      priority: "high",
    });
    expect(res.status, await res.clone().text()).toBe(201);
    investigationId = ((await res.json()) as { data: { id: string } }).data.id;
    expect((await call("investigations", "POST", "", { caseId })).status).toBe(
      409,
    );

    const adv = await call(
      "investigations",
      "PATCH",
      `?id=${investigationId}`,
      {
        newPhase: "triage",
      },
    );
    expect(adv.status, await adv.clone().text()).toBe(200);

    const list = (await (await call("investigations", "GET", "")).json()) as {
      data: Array<{ caseNumber: string; phase: string; nextPhases: string[] }>;
      pagination: { total: number };
    };
    expect(list.pagination.total).toBe(1);
    expect(list.data[0]).toMatchObject({
      phase: "triage",
      nextPhases: ["investigation", "closed"],
    });
    expect(list.data[0]!.caseNumber).toMatch(/^WB-1-/);
  });

  it("records a protection case with its first review date", async () => {
    const res = await call("protection", "POST", "", {
      caseId,
      reporterReference: "R-17",
      protectionStartDate: "2026-10-01",
      monitoringFrequency: "quarterly",
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const { data } = (await res.json()) as { data: { nextReviewDate: string } };
    expect(data.nextReviewDate).toBe("2027-01-01");
  });

  it("gives the auditor oversight without identity or case content", async () => {
    actAs(auditorId, "auditor");
    const prot = (await (await call("protection", "GET", "")).json()) as {
      data: Array<{ reporterReference: string | null; caseNumber: string }>;
    };
    expect(prot.data).toHaveLength(1);
    expect(prot.data[0]!.reporterReference).toBeNull();

    const inv = await call("investigations", "GET", "");
    expect(inv.status).toBe(200);

    expect(
      (
        await call("investigations", "PATCH", `?id=${investigationId}`, {
          newPhase: "investigation",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call("protection", "POST", "", {
          caseId,
          protectionStartDate: "2026-10-01",
        })
      ).status,
    ).toBe(403);
  });
});
