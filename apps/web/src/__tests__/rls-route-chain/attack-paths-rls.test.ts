// [OP-408] Real route-chain test for the attack path analysis under the
// runtime role grc_app.
//
// THE DEFECT. computeAttackPaths() returned an empty list unconditionally,
// and nothing could mark an asset as exposed or as a crown jewel or connect
// two assets, so every computation reported "no attack paths".
//
// WHAT THIS TEST PROVES: assets connect only within the organisation; the
// computation names the missing precondition, and once entry point, crown
// jewel and connections exist it stores the most likely path with its score.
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
const a: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function call(
  route: "connections" | "attack-surface" | "attack-paths" | "batch",
  method: "GET" | "POST" | "PUT",
  id: string,
  body?: unknown,
): Promise<Response> {
  const mod = (route === "connections"
    ? await import("@/app/api/v1/assets/[id]/connections/route")
    : route === "attack-surface"
      ? await import("@/app/api/v1/assets/[id]/attack-surface/route")
      : route === "attack-paths"
        ? await import("@/app/api/v1/isms/attack-paths/route")
        : await import("@/app/api/v1/isms/attack-paths/[batchId]/route")) as unknown as Record<
    string,
    Handler
  >;
  const url =
    route === "attack-paths"
      ? "http://localhost/api/v1/isms/attack-paths"
      : route === "batch"
        ? `http://localhost/api/v1/isms/attack-paths/${id}`
        : `http://localhost/api/v1/assets/${id}/${route}`;
  const req = new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const routeCtx =
    route === "attack-paths"
      ? undefined
      : {
          params: Promise.resolve(route === "batch" ? { batchId: id } : { id }),
        };
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req, routeCtx),
  )) as Response;
}

async function compute() {
  const res = await call("attack-paths", "POST", "", { maxDepth: 5 });
  return {
    status: res.status,
    data: (
      (await res.json()) as {
        data: { batchId: string; pathCount: number; crownJewels?: number };
      }
    ).data,
  };
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-408 attack paths from exposed assets to crown jewels", () => {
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
      VALUES ('OP408 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP408 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op408-${suffix}@test.dev', 'OP408 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'isms', 'enabled', true);`);
    const asset = (org: string, name: string) =>
      one(
        `INSERT INTO asset (org_id, name) VALUES ('${org}', '${name}') RETURNING id`,
      );
    a.fw = await asset(orgId, "Perimeter firewall");
    a.app = await asset(orgId, "Application server");
    a.db = await asset(orgId, "Customer database");
    a.foreign = await asset(otherOrgId, "Foreign server");
    await suClient.unsafe(`
      INSERT INTO vulnerability (org_id, title, severity, status, affected_asset_id)
      VALUES ('${orgId}', 'Unpatched framework', 'high', 'open', '${a.app}'),
             ('${orgId}', 'Old finding', 'critical', 'mitigated', '${a.db}')`);

    h.sessionUserId = userId;
    h.sessionEmail = `op408-${suffix}@test.dev`;
    h.sessionName = "OP408 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "attack_path_result",
        "entity_reference",
        "architecture_relationship",
        "architecture_element",
        "vulnerability",
        "asset",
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

  it("connects assets only within the organisation", async () => {
    expect(
      (await call("connections", "POST", a.fw!, { targetAssetId: a.foreign }))
        .status,
    ).toBe(422);
    for (const [from, to] of [
      [a.fw, a.app],
      [a.app, a.db],
    ]) {
      expect(
        (await call("connections", "POST", from!, { targetAssetId: to }))
          .status,
      ).toBe(201);
    }
    const res = await call("connections", "GET", a.app!);
    const data = (
      (await res.json()) as {
        data: {
          outgoing: Array<{ name: string }>;
          incoming: Array<{ name: string }>;
        };
      }
    ).data;
    expect(data.outgoing.map((o) => o.name)).toEqual(["Customer database"]);
    expect(data.incoming.map((o) => o.name)).toEqual(["Perimeter firewall"]);
  });

  it("names the missing precondition, then finds the path", async () => {
    expect(
      (await call("attack-surface", "PUT", a.fw!, { exposure: "internet" }))
        .status,
    ).toBe(200);
    const before = await compute();
    expect(before.status).toBe(200);
    expect(before.data).toMatchObject({ pathCount: 0, crownJewels: 0 });

    expect(
      (await call("attack-surface", "PUT", a.db!, { isCrownJewel: true }))
        .status,
    ).toBe(200);
    const after = await compute();
    expect(after.status).toBe(201);
    expect(after.data.pathCount).toBe(1);

    const res = await call("batch", "GET", after.data.batchId);
    const [path] = (
      (await res.json()) as {
        data: Array<{
          riskScore: string;
          hopCount: number;
          pathJson: Array<{ assetName: string }>;
        }>;
      }
    ).data;
    expect(path!.pathJson.map((h) => h.assetName)).toEqual([
      "Perimeter firewall",
      "Application server",
      "Customer database",
    ]);
    // 0.2 (firewall) x 0.7 (open high vulnerability) x 0.2 (the critical one
    // on the database is mitigated)
    expect(Number(path!.riskScore)).toBe(2.8);
  });

  it("follows relationships of the architecture model", async () => {
    // A VPN gateway that reaches the database only through the EAM model.
    // architecture_relationship reaches the graph through entity_reference
    // (trigger sync_arch_rel_to_entity_ref), which the route reads.
    // Its element accesses the database host element.
    const vpn = await one(`INSERT INTO asset (org_id, name, exposure)
      VALUES ('${orgId}', 'VPN gateway', 'internet') RETURNING id`);
    const element = (name: string, asset: string) =>
      one(`INSERT INTO architecture_element (org_id, name, layer, type, asset_id)
           VALUES ('${orgId}', '${name}', 'technology', 'server', '${asset}')
           RETURNING id`);
    const vpnEl = await element("VPN appliance", vpn);
    const dbEl = await element("Database host", a.db!);
    await suClient.unsafe(`
      INSERT INTO architecture_relationship (org_id, source_id, target_id, relationship_type)
      VALUES ('${orgId}', '${vpnEl}', '${dbEl}', 'accesses')`);

    const after = await compute();
    expect(after.status).toBe(201);
    const res = await call("batch", "GET", after.data.batchId);
    const paths = (
      (await res.json()) as {
        data: Array<{ pathJson: Array<{ assetName: string }> }>;
      }
    ).data.map((p) => p.pathJson.map((h) => h.assetName).join(" > "));
    expect(paths).toContain("VPN gateway > Customer database");
  });
});
