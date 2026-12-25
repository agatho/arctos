// [OP-414] Route-chain test for the dashboard cache routes of the admin
// performance page.
//
// THE DEFECT. No route uses DashboardCache, yet the stats route answered with
// zeros the page showed as a measured 0 % hit rate, and the invalidation
// route confirmed "Cache invalidation completed".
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

type Handler = (...args: unknown[]) => Promise<Response>;

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-414 dashboard cache routes say there is no cache", () => {
  beforeAll(async () => {
    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP414 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op414-${suffix}@test.dev', 'OP414 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin')`);

    h.sessionUserId = userId;
    h.sessionEmail = `op414-${suffix}@test.dev`;
    h.sessionName = "OP414 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of ["user_organization_role", "audit_log"]) {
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
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("reports the cache as not configured instead of a 0 % hit rate", async () => {
    const mod =
      (await import("@/app/api/v1/admin/performance/cache-stats/route")) as unknown as Record<
        string,
        Handler
      >;
    const res = (await requestDbStorage.run(makeBaseStore(), () =>
      mod.GET!(
        new Request("http://localhost/api/v1/admin/performance/cache-stats"),
      ),
    )) as Response;
    expect(res.status).toBe(200);
    expect(
      ((await res.json()) as { data: { configured: boolean } }).data.configured,
    ).toBe(false);
  });

  it("refuses to confirm an invalidation that cannot happen", async () => {
    const mod =
      (await import("@/app/api/v1/admin/performance/cache-invalidate/route")) as unknown as Record<
        string,
        Handler
      >;
    const req = new Request(
      "http://localhost/api/v1/admin/performance/cache-invalidate",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    const res = (await requestDbStorage.run(makeBaseStore(), () =>
      mod.POST!(req),
    )) as Response;
    expect(res.status).toBe(501);
  });
});
