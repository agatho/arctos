// [OP-353] Real route-chain test for POST /api/v1/bcms/crisis/[id]/notify
// and the communication count of POST /api/v1/bcms/crisis/[id]/transition,
// under the non-superuser runtime role grc_app.
//
// THE DEFECT. Nothing wrote crisis_communication_log: contact trees could be
// built but not triggered, and the transition counted communications as a
// fixed 0, so gate B10 always warned that none was documented.
//
// WHAT THIS TEST PROVES:
//   * triggering a tree writes one log row per member and channel, with
//     in_app delivered as a notification to the member's user, a member
//     without a user and the unsupported email channel as `failed` with a
//     reason — nothing claims a message that did not go out;
//   * the transition now sees those rows: the B10 warning
//     `no_communication_log` is gone after a trigger.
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
  crisisScenario,
  crisisContactTree,
  crisisContactNode,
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
let memberUserId = "";
let crisisId = "";
// A second crisis that is never alerted, to show the warning still fires.
let silentCrisisId = "";
let treeId = "";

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

async function call(
  modulePath: string,
  method: "GET" | "POST",
  url: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const mod = (await import(modulePath)) as Record<
    string,
    (
      req: Request,
      ctx: { params: Promise<{ id: string }> },
    ) => Promise<Response>
  >;
  const req = new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req, {
      params: Promise.resolve({ id: url.split("/crisis/")[1]!.split("/")[0]! }),
    }),
  )) as Response;
  const json = (await res.json()) as Record<string, unknown>;
  await drainAfterCallbacks();
  return { status: res.status, json };
}

type Blocker = { code: string };

describe("OP-353 crisis alerting under grc_app", () => {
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
        moduleKey: "bcms",
        displayNameDe: "Business Continuity",
        displayNameEn: "Business Continuity",
        navOrder: 4,
      })
      .onConflictDoNothing();

    const [org] = await adminDb
      .insert(organization)
      .values({
        name: `OP353 Org ${suffix}`,
        type: "subsidiary",
        country: "DEU",
      })
      .returning({ id: organization.id });
    orgId = org!.id;

    const [u] = await adminDb
      .insert(user)
      .values({
        email: `op353-${suffix}@test.dev`,
        name: "OP353 Crisis Lead",
        passwordHash: "x",
      })
      .returning({ id: user.id });
    userId = u!.id;
    const [m] = await adminDb
      .insert(user)
      .values({
        email: `op353-member-${suffix}@test.dev`,
        name: "OP353 Member",
        passwordHash: "x",
      })
      .returning({ id: user.id });
    memberUserId = m!.id;

    await adminDb.insert(userOrganizationRole).values([
      { userId, orgId, role: "risk_manager" },
      { userId: memberUserId, orgId, role: "viewer" },
    ]);
    await adminDb.insert(moduleConfig).values({
      orgId,
      moduleKey: "bcms",
      uiStatus: "enabled",
      isDataActive: true,
    });

    const [crisis] = await adminDb
      .insert(crisisScenario)
      .values({
        orgId,
        name: "OP353 data centre outage",
        category: "cyber_attack",
      })
      .returning({ id: crisisScenario.id });
    crisisId = crisis!.id;
    const [silent] = await adminDb
      .insert(crisisScenario)
      .values({ orgId, name: "OP353 silent crisis", category: "cyber_attack" })
      .returning({ id: crisisScenario.id });
    silentCrisisId = silent!.id;

    const [tree] = await adminDb
      .insert(crisisContactTree)
      .values({ orgId, name: "OP353 chain", crisisType: "it_crisis" })
      .returning({ id: crisisContactTree.id });
    treeId = tree!.id;
    await adminDb.insert(crisisContactNode).values([
      {
        treeId,
        roleTitle: "Crisis lead",
        userId: memberUserId,
        name: "OP353 Member",
        email: `op353-member-${suffix}@test.dev`,
      },
      {
        treeId,
        roleTitle: "External PR agency",
        name: "Outside contact",
        phone: "+49 30 000000",
      },
    ]);

    h.sessionUserId = userId;
    h.sessionEmail = `op353-${suffix}@test.dev`;
    h.sessionName = "OP353 Crisis Lead";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "risk_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      await suClient.unsafe(
        `DELETE FROM crisis_contact_node WHERE tree_id IN (SELECT id FROM crisis_contact_tree WHERE org_id = '${orgId}')`,
      );
      for (const table of [
        "crisis_communication_log",
        "crisis_contact_tree",
        "notification",
        "crisis_log",
        "crisis_scenario",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
      }
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${orgId}'`);
    }
    await suClient.unsafe(
      `DELETE FROM "user" WHERE id IN ('${userId}', '${memberUserId}')`,
    );
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("activates both crises", async () => {
    for (const id of [crisisId, silentCrisisId]) {
      const { status, json } = await call(
        "@/app/api/v1/bcms/crisis/[id]/transition/route",
        "POST",
        `http://localhost/api/v1/bcms/crisis/${id}/transition`,
        { targetStatus: "activated" },
      );
      expect(status, JSON.stringify(json)).toBe(200);
    }
  });

  it("notify writes one honest log row per member and channel", async () => {
    const { status, json } = await call(
      "@/app/api/v1/bcms/crisis/[id]/notify/route",
      "POST",
      `http://localhost/api/v1/bcms/crisis/${crisisId}/notify`,
      {
        treeId,
        channels: ["in_app", "email"],
        customMessage: "Report to room 1",
      },
    );
    expect(status, JSON.stringify(json)).toBe(201);
    expect(json.summary).toEqual({ attempted: 4, delivered: 1, failed: 3 });

    const rows = await suClient.unsafe(
      `SELECT channel, status, failure_reason, recipient_name, delivered_at IS NOT NULL AS delivered
         FROM crisis_communication_log WHERE crisis_id = '${crisisId}'
        ORDER BY recipient_name, channel`,
    );
    expect(rows.map((r) => ({ ...r }))).toEqual([
      {
        channel: "email",
        status: "failed",
        failure_reason: expect.stringMatching(/'email' is not supported/),
        recipient_name: "OP353 Member",
        delivered: false,
      },
      {
        channel: "in_app",
        status: "delivered",
        failure_reason: null,
        recipient_name: "OP353 Member",
        delivered: true,
      },
      {
        channel: "email",
        status: "failed",
        failure_reason: expect.stringMatching(/'email' is not supported/),
        recipient_name: "Outside contact",
        delivered: false,
      },
      {
        channel: "in_app",
        status: "failed",
        failure_reason: expect.stringMatching(/no platform user/),
        recipient_name: "Outside contact",
        delivered: false,
      },
    ]);

    const notes = await suClient.unsafe(
      `SELECT user_id, message FROM notification
        WHERE org_id = '${orgId}' AND entity_id = '${crisisId}'`,
    );
    expect(notes.map((n) => ({ ...n }))).toEqual([
      { user_id: memberUserId, message: "Report to room 1" },
    ]);
  });

  it("GET lists the communication log", async () => {
    const { status, json } = await call(
      "@/app/api/v1/bcms/crisis/[id]/notify/route",
      "GET",
      `http://localhost/api/v1/bcms/crisis/${crisisId}/notify`,
    );
    expect(status).toBe(200);
    expect((json.data as unknown[]).length).toBe(4);
  });

  it("resolving counts the communication log (gate B10)", async () => {
    const resolve = async (id: string) => {
      const { status, json } = await call(
        "@/app/api/v1/bcms/crisis/[id]/transition/route",
        "POST",
        `http://localhost/api/v1/bcms/crisis/${id}/transition`,
        { targetStatus: "resolved" },
      );
      expect(status, JSON.stringify(json)).toBe(200);
      return ((json.blockers as Blocker[]) ?? []).map((b) => b.code);
    };
    // Never alerted: the warning stays.
    expect(await resolve(silentCrisisId)).toContain("no_communication_log");
    // Alerted above: the four log rows are counted.
    expect(await resolve(crisisId)).not.toContain("no_communication_log");
  });
});
