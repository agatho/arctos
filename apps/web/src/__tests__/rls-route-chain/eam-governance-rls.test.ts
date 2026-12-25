// [OP-394] Real route-chain test for the EAM governance routes (publish,
// bulk, roles) under the non-superuser runtime role grc_app.
//
// THE DEFECT. The bulk route set any element to any status and reported
// every element as a success; the single route left approved elements
// stuck (approved led only to a status no action reaches) and refused
// every admin who was not the examiner; examiners from another
// organisation were accepted.
//
// WHAT THIS TEST PROVES: both routes follow one lifecycle with four eyes,
// a rejection needs a reason, and only members can be examiner.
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
let secondAdminId = "";
let outsiderId = "";
const el: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

function as(user: string) {
  h.sessionUserId = user;
  h.sessionEmail = `op394-${user}@test.dev`;
  h.sessionName = "OP394 user";
  h.currentOrgId = orgId;
  h.roles = [{ orgId, role: "admin" }];
}

async function post(
  route: "publish" | "bulk" | "roles",
  body: unknown,
  elementId?: string,
) {
  const mod = (route === "publish"
    ? await import("@/app/api/v1/eam/governance/publish/route")
    : route === "bulk"
      ? await import("@/app/api/v1/eam/governance/bulk/route")
      : await import("@/app/api/v1/eam/governance/roles/route")) as unknown as Record<
    string,
    Handler
  >;
  const q = elementId ? `?elementId=${elementId}` : "";
  const req = new Request(
    `http://localhost/api/v1/eam/governance/${route}${q}`,
    {
      method: route === "roles" ? "PUT" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  const handler = route === "roles" ? mod.PUT! : mod.POST!;
  return (await requestDbStorage.run(makeBaseStore(), () =>
    handler(req),
  )) as Response;
}

async function status(id: string): Promise<string> {
  const [row] = await suClient.unsafe<{ governance_status: string }[]>(
    `SELECT governance_status FROM architecture_element WHERE id = '${id}'`,
  );
  return row!.governance_status;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-394 EAM governance follows one lifecycle", () => {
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
      VALUES ('eam', 'EAM', 'EAM', 14) ON CONFLICT DO NOTHING`);

    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP394 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP394 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    const user = (who: string) =>
      one(`INSERT INTO "user" (email, name, password_hash)
           VALUES ('op394-${who}-${suffix}@test.dev', 'OP394 ${who}', 'x') RETURNING id`);
    userId = await user("submitter");
    secondAdminId = await user("reviewer");
    outsiderId = await user("outsider");
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${userId}', '${orgId}', 'admin'),
        ('${secondAdminId}', '${orgId}', 'admin'),
        ('${outsiderId}', '${otherOrgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'eam', 'enabled', true);`);

    for (const [key, gs] of [
      ["draft", "draft"],
      ["pending", "pending_review"],
      ["pending2", "pending_review"],
      ["approved", "approved"],
      ["archived", "archived"],
    ] as const) {
      el[key] =
        await one(`INSERT INTO architecture_element (org_id, name, layer, type, governance_status)
        VALUES ('${orgId}', 'Element ${key}', 'application', 'application', '${gs}') RETURNING id`);
    }
    // Both pending elements were submitted by the first admin.
    await suClient.unsafe(`
      INSERT INTO eam_governance_log (org_id, element_id, element_type, from_status, to_status, action, performed_by)
      VALUES
        ('${orgId}', '${el.pending}', 'application', 'draft', 'pending_review', 'publish', '${userId}'),
        ('${orgId}', '${el.pending2}', 'application', 'draft', 'pending_review', 'publish', '${userId}');`);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "eam_governance_log",
        "architecture_element",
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
    for (const id of [userId, secondAdminId, outsiderId]) {
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("bulk applies the lifecycle per element and changes only allowed ones", async () => {
    as(userId);
    const res = await post("bulk", {
      elementIds: [el.draft, el.archived],
      action: "publish",
    });
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as {
      data: {
        processedCount: number;
        results: Array<{ elementId: string; success: boolean }>;
      };
    };
    expect(data.processedCount).toBe(1);
    expect(
      Object.fromEntries(data.results.map((r) => [r.elementId, r.success])),
    ).toEqual({ [el.draft!]: true, [el.archived!]: false });
    expect(await status(el.draft!)).toBe("pending_review");
    expect(await status(el.archived!)).toBe("archived");
  });

  it("bulk needs a reason for a rejection", async () => {
    as(secondAdminId);
    const res = await post("bulk", {
      elementIds: [el.pending2],
      action: "reject",
    });
    const { data } = (await res.json()) as { data: { processedCount: number } };
    expect(data.processedCount).toBe(0);
    expect(await status(el.pending2!)).toBe("pending_review");
  });

  it("lets an admin review, but not the person who submitted", async () => {
    as(userId);
    expect(
      (await post("publish", { action: "approve" }, el.pending)).status,
    ).toBe(403);
    as(secondAdminId);
    const res = await post("publish", { action: "approve" }, el.pending);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await status(el.pending!)).toBe("approved");
  });

  it("archives an approved element", async () => {
    as(userId);
    const res = await post("publish", { action: "archive" }, el.approved);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await status(el.approved!)).toBe("archived");
  });

  it("assigns only members of the organisation as examiner", async () => {
    as(userId);
    expect(
      (await post("roles", { examinerId: outsiderId }, el.draft)).status,
    ).toBe(422);
    expect(
      (await post("roles", { examinerId: secondAdminId }, el.draft)).status,
    ).toBe(200);
  });
});
