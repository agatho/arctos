// [OP-350] Real route-chain test for POST and GET /api/v1/ai-act/oversight-logs
// under the non-superuser runtime role grc_app.
//
// THE DEFECT. createAiOversightLogSchema accepts aiDecision, humanDecision,
// overrideReason and affectedCount, and the route spreads the parsed body
// into the insert. ai_human_oversight_log had no column for any of the four,
// Drizzle drops keys without a column silently, and the request answered 201
// with all four gone. Migration 0497 adds the columns.
//
// WHAT THIS TEST PROVES: an entry written through the real POST comes back
// through the real GET with all four values, and they are in the table, not
// only in the POST response. Without migration 0497 or without the schema
// columns, the read-back finds undefined and the test fails.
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
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import {
  db,
  organization,
  user,
  userOrganizationRole,
  moduleConfig,
  moduleDefinition,
  aiSystem,
  requestClient,
  requestDbStorage,
  baseDb,
  schema,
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
const adminDb = drizzle(suClient, { schema });

const suffix = Date.now();
let orgId = "";
let userId = "";
let systemId = "";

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

const ENTRY = {
  logType: "decision_override",
  description: "OP-350 read-back",
  aiDecision: "Application rejected: gap in the CV",
  humanDecision: "Application forwarded to the hiring team",
  overrideReason: "The gap was parental leave",
  affectedCount: 1,
  riskLevel: "high",
  reviewedAt: "2026-10-20T10:00:00.000Z",
} as const;

type LogRow = Record<string, unknown> & { id: string };

describe("OP-350 oversight log keeps the decisions under grc_app", () => {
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

    await adminDb
      .insert(moduleDefinition)
      .values({
        moduleKey: "isms",
        displayNameDe: "Informationssicherheit",
        displayNameEn: "Information Security",
        navOrder: 2,
      })
      .onConflictDoNothing();

    const [org] = await adminDb
      .insert(organization)
      .values({
        name: `OP350 Org ${suffix}`,
        type: "subsidiary",
        country: "DEU",
      })
      .returning({ id: organization.id });
    orgId = org.id;

    const [u] = await adminDb
      .insert(user)
      .values({
        email: `op350-${suffix}@test.dev`,
        name: "OP350 Admin",
        passwordHash: "x",
      })
      .returning({ id: user.id });
    userId = u.id;

    await adminDb
      .insert(userOrganizationRole)
      .values({ userId, orgId, role: "admin" });
    await adminDb.insert(moduleConfig).values({
      orgId,
      moduleKey: "isms",
      uiStatus: "enabled",
      isDataActive: true,
    });

    const [sys] = await adminDb
      .insert(aiSystem)
      .values({
        orgId,
        systemCode: `OP350-${suffix}`,
        name: "OP350 screening system",
        riskClassification: "high",
        providerOrDeployer: "deployer",
      })
      .returning({ id: aiSystem.id });
    systemId = sys.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op350-${suffix}@test.dev`;
    h.sessionName = "OP350 Admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "audit_log",
        "ai_human_oversight_log",
        "ai_system",
        "module_config",
        "user_organization_role",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
      }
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

  it("POST stores aiDecision, humanDecision, overrideReason and affectedCount, and GET returns them", async () => {
    const { POST, GET } =
      await import("@/app/api/v1/ai-act/oversight-logs/route");

    const postReq = new Request(
      "http://localhost/api/v1/ai-act/oversight-logs",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...ENTRY, aiSystemId: systemId }),
      },
    );
    const postRes = (await requestDbStorage.run(makeBaseStore(), () =>
      POST(postReq),
    )) as Response;
    expect(postRes.status).toBe(201);
    const created = ((await postRes.json()) as { data: LogRow }).data;

    // Release the reserved connection before the next request.
    await drainAfterCallbacks();

    const getReq = new Request(
      `http://localhost/api/v1/ai-act/oversight-logs?aiSystemId=${systemId}`,
      { method: "GET" },
    );
    const getRes = (await requestDbStorage.run(makeBaseStore(), () =>
      GET(getReq),
    )) as Response;
    expect(getRes.status).toBe(200);
    const rows = ((await getRes.json()) as { data: LogRow[] }).data;
    const readBack = rows.find((r) => r.id === created.id);
    expect(readBack).toBeDefined();
    expect({
      aiDecision: readBack?.aiDecision,
      humanDecision: readBack?.humanDecision,
      overrideReason: readBack?.overrideReason,
      affectedCount: readBack?.affectedCount,
    }).toEqual({
      aiDecision: ENTRY.aiDecision,
      humanDecision: ENTRY.humanDecision,
      overrideReason: ENTRY.overrideReason,
      affectedCount: ENTRY.affectedCount,
    });

    // And in the table itself, read by the superuser past RLS.
    const [row] = await suClient.unsafe(
      `SELECT ai_decision, human_decision, override_reason, affected_count
         FROM ai_human_oversight_log WHERE id = '${created.id}'`,
    );
    expect({ ...row }).toEqual({
      ai_decision: ENTRY.aiDecision,
      human_decision: ENTRY.humanDecision,
      override_reason: ENTRY.overrideReason,
      affected_count: ENTRY.affectedCount,
    });
  });
});
