// [OP-522] Real route-chain test, under the runtime role grc_app, for four
// small gaps and the plugin log retention:
//
//   - plugin installations are activated and deactivated (PATCH status),
//     along the transitions in @grc/shared, 409 otherwise;
//   - uninstalling works with execution log rows present: the installation
//     and its settings go, the log rows stay with installation_id NULL and
//     keep plugin_id and org_id (0528; before, the foreign key refused);
//   - the organisation's log retention period is read and set, 30..3650;
//   - DMN decisions are deleted softly and not while a process step uses
//     them (409 dmn_decision_in_use);
//   - one EAM change request is read with its votes, by the widened readers;
//   - /users/me tells the UI whether the caller is a platform administrator.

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
            name: "OP522 User",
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
let otherOrgId = "";
const users: Record<string, string> = {};
let pluginId = "";
let otherPluginId = "";
let installationId = "";
let oddInstallationId = "";
let linkedDecision = "";
let freeDecision = "";
let acrId = "";
let foreignAcrId = "";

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

const json = (method: string, body?: unknown) =>
  new Request("http://localhost/x", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const call = (fn: () => Promise<Response>) =>
  requestDbStorage.run(makeBaseStore(), fn) as Promise<Response>;

const one = async <T extends Record<string, unknown>>(q: string) =>
  (await suClient.unsafe<T[]>(q))[0]!;

describe("OP-522 small gaps under grc_app", () => {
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
      VALUES ('bpm', 'BPM', 'BPM', 3), ('eam', 'EAM', 'EAM', 12)
      ON CONFLICT DO NOTHING`);

    orgId = (
      await one<{ id: string }>(
        `INSERT INTO organization (name, type, country)
         VALUES ('OP522 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      )
    ).id;
    otherOrgId = (
      await one<{ id: string }>(
        `INSERT INTO organization (name, type, country)
         VALUES ('OP522 Other ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      )
    ).id;
    for (const key of ["admin", "viewer", "auditor", "owner"]) {
      users[key] = (
        await one<{ id: string }>(
          `INSERT INTO "user" (email, name, password_hash)
           VALUES ('op522-${key}-${suffix}@test.dev', 'OP522 ${key}', 'x') RETURNING id`,
        )
      ).id;
    }
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${users.admin}', '${orgId}', 'admin'),
        ('${users.viewer}', '${orgId}', 'viewer'),
        ('${users.auditor}', '${orgId}', 'auditor'),
        ('${users.owner}', '${orgId}', 'process_owner');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${orgId}', 'bpm', 'enabled', true),
        ('${orgId}', 'eam', 'enabled', true),
        ('${otherOrgId}', 'eam', 'enabled', true);`);

    // Plugins are the global registry; installations are per organisation.
    pluginId = (
      await one<{ id: string }>(
        `INSERT INTO plugin (key, name, version, entry_point)
         VALUES ('op522-a-${suffix}', 'OP522 Exporter', '1.0.0', 'main.wasm')
         RETURNING id`,
      )
    ).id;
    otherPluginId = (
      await one<{ id: string }>(
        `INSERT INTO plugin (key, name, version, entry_point)
         VALUES ('op522-b-${suffix}', 'OP522 Legacy', '1.0.0', 'main.wasm')
         RETURNING id`,
      )
    ).id;
    installationId = (
      await one<{ id: string }>(
        `INSERT INTO plugin_installation (org_id, plugin_id, installed_by)
         VALUES ('${orgId}', '${pluginId}', '${users.admin}') RETURNING id`,
      )
    ).id;
    // A legacy status that no transition leaves from.
    oddInstallationId = (
      await one<{ id: string }>(
        `INSERT INTO plugin_installation (org_id, plugin_id, installed_by, status)
         VALUES ('${orgId}', '${otherPluginId}', '${users.admin}', 'suspended')
         RETURNING id`,
      )
    ).id;
    await suClient.unsafe(`
      INSERT INTO plugin_setting (org_id, installation_id, key, value) VALUES
        ('${orgId}', '${installationId}', 'endpoint', '"https://example.test"');
      INSERT INTO plugin_execution_log (org_id, installation_id, hook_key, status) VALUES
        ('${orgId}', '${installationId}', 'risk.created', 'success'),
        ('${orgId}', '${installationId}', 'risk.updated', 'error');`);

    const proc = await one<{ id: string }>(
      `INSERT INTO process (org_id, name) VALUES ('${orgId}', 'Purchase to pay') RETURNING id`,
    );
    const step = await one<{ id: string }>(
      `INSERT INTO process_step (process_id, org_id, bpmn_element_id, name)
       VALUES ('${proc.id}', '${orgId}', 'Task_approve', 'Approve order') RETURNING id`,
    );
    linkedDecision = (
      await one<{ id: string }>(
        `INSERT INTO dmn_decision (org_id, name, dmn_xml, linked_process_step_id)
         VALUES ('${orgId}', 'Approval limit', '<definitions/>', '${step.id}') RETURNING id`,
      )
    ).id;
    freeDecision = (
      await one<{ id: string }>(
        `INSERT INTO dmn_decision (org_id, name, dmn_xml)
         VALUES ('${orgId}', 'Unused rule', '<definitions/>') RETURNING id`,
      )
    ).id;

    acrId = (
      await one<{ id: string }>(
        `INSERT INTO architecture_change_request (org_id, title, description, change_type, status)
         VALUES ('${orgId}', 'Retire the order system', 'Replace it', 'remove_element', 'under_review')
         RETURNING id`,
      )
    ).id;
    foreignAcrId = (
      await one<{ id: string }>(
        `INSERT INTO architecture_change_request (org_id, title, description, change_type)
         VALUES ('${otherOrgId}', 'Foreign request', 'Not yours', 'add_element')
         RETURNING id`,
      )
    ).id;
    await suClient.unsafe(`
      INSERT INTO architecture_change_vote (org_id, change_request_id, user_id, vote, comment, voted_at) VALUES
        ('${orgId}', '${acrId}', '${users.admin}', 'approve', 'Low risk', now() - interval '1 day'),
        ('${orgId}', '${acrId}', '${users.owner}', 'defer', NULL, now());`);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId].filter(Boolean)) {
      await suClient.unsafe(
        `DELETE FROM architecture_change_vote WHERE change_request_id IN
           (SELECT id FROM architecture_change_request WHERE org_id = '${id}')`,
      );
      for (const table of [
        "architecture_change_request",
        "dmn_decision",
        "process_step",
        "process",
        "plugin_execution_log",
        "plugin_setting",
        "plugin_installation",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${id}'`);
      }
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${id}'`);
    }
    for (const id of [pluginId, otherPluginId].filter(Boolean)) {
      await suClient.unsafe(`DELETE FROM plugin WHERE id = '${id}'`);
    }
    for (const id of Object.values(users)) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
  }, 180_000);

  it("tells the UI that an organisation admin is not a platform admin", async () => {
    as("admin", "admin");
    const { GET } = await import("@/app/api/v1/users/me/route");
    const res = await call(() => GET(json("GET")));
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await res.json()).data.isPlatformAdmin).toBe(false);

    const { POST } =
      await import("@/app/api/v1/data-sovereignty/regions/route");
    const create = await call(() =>
      POST(
        json("POST", {
          code: "eu_north",
          name: "Stockholm",
          location: "Stockholm",
          provider: "Example Cloud",
        }),
      ),
    );
    expect(create.status).toBe(403);
  });

  it("deactivates and reactivates an installation", async () => {
    as("admin", "admin");
    const { PATCH } =
      await import("@/app/api/v1/plugins/installations/[id]/route");
    const params = { params: Promise.resolve({ id: installationId }) };

    const off = await call(() =>
      PATCH(json("PATCH", { status: "disabled" }), params),
    );
    expect(off.status, await off.clone().text()).toBe(200);
    const offRow = await one<{ status: string; disabled_by: string | null }>(
      `SELECT status, disabled_by FROM plugin_installation WHERE id = '${installationId}'`,
    );
    expect(offRow).toMatchObject({
      status: "disabled",
      disabled_by: users.admin,
    });

    const again = await call(() =>
      PATCH(json("PATCH", { status: "disabled" }), params),
    );
    expect(again.status).toBe(200);

    const on = await call(() =>
      PATCH(json("PATCH", { status: "active" }), params),
    );
    expect(on.status).toBe(200);
    const onRow = await one<{ status: string; disabled_at: Date | null }>(
      `SELECT status, disabled_at FROM plugin_installation WHERE id = '${installationId}'`,
    );
    expect(onRow).toMatchObject({ status: "active", disabled_at: null });

    const error = await call(() =>
      PATCH(json("PATCH", { status: "error" }), params),
    );
    expect(error.status).toBe(422);
  });

  it("refuses a transition the state machine does not know with 409", async () => {
    as("admin", "admin");
    const { PATCH } =
      await import("@/app/api/v1/plugins/installations/[id]/route");
    const res = await call(() =>
      PATCH(json("PATCH", { status: "active" }), {
        params: Promise.resolve({ id: oddInstallationId }),
      }),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      detailCode: "invalid_transition",
    });
  });

  it("keeps status changes to admins", async () => {
    as("viewer", "viewer");
    const { PATCH } =
      await import("@/app/api/v1/plugins/installations/[id]/route");
    const res = await call(() =>
      PATCH(json("PATCH", { status: "disabled" }), {
        params: Promise.resolve({ id: installationId }),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("reads and sets the log retention period within 30 to 3650 days", async () => {
    as("admin", "admin");
    const { GET, PUT } =
      await import("@/app/api/v1/plugins/log-retention/route");
    const before = await call(() => GET(json("GET")));
    expect(before.status, await before.clone().text()).toBe(200);
    expect((await before.json()).data).toEqual({
      retentionDays: 365,
      defaultDays: 365,
      isDefault: true,
    });

    const tooShort = await call(() => PUT(json("PUT", { retentionDays: 10 })));
    expect(tooShort.status).toBe(422);

    const set = await call(() => PUT(json("PUT", { retentionDays: 90 })));
    expect(set.status, await set.clone().text()).toBe(200);
    expect((await set.json()).data).toMatchObject({
      retentionDays: 90,
      isDefault: false,
    });
    const stored = await one<{ days: number }>(
      `SELECT (settings->>'pluginExecutionLogRetentionDays')::int AS days
         FROM organization WHERE id = '${orgId}'`,
    );
    expect(stored.days).toBe(90);

    as("viewer", "viewer");
    const byViewer = await call(() => PUT(json("PUT", { retentionDays: 60 })));
    expect(byViewer.status).toBe(403);
  });

  it("uninstalls with execution log rows present and keeps the log", async () => {
    as("admin", "admin");
    const { DELETE } =
      await import("@/app/api/v1/plugins/installations/[id]/route");
    const res = await call(() =>
      DELETE(json("DELETE"), {
        params: Promise.resolve({ id: installationId }),
      }),
    );
    expect(res.status, await res.clone().text()).toBe(200);

    const left = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM plugin_installation WHERE id = '${installationId}'`,
    );
    expect(left[0]!.n).toBe(0);
    const settings = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM plugin_setting WHERE installation_id = '${installationId}'`,
    );
    expect(settings[0]!.n).toBe(0);

    const logs = await suClient.unsafe<
      { installation_id: string | null; plugin_id: string; org_id: string }[]
    >(
      `SELECT installation_id, plugin_id, org_id FROM plugin_execution_log
        WHERE org_id = '${orgId}' AND hook_key IN ('risk.created', 'risk.updated')`,
    );
    expect(logs).toHaveLength(2);
    for (const row of logs) {
      expect(row).toEqual({
        installation_id: null,
        plugin_id: pluginId,
        org_id: orgId,
      });
    }
  });

  it("refuses to delete a DMN decision a process step uses", async () => {
    as("owner", "process_owner");
    const { DELETE } = await import("@/app/api/v1/dmn/[id]/route");
    const res = await call(() =>
      DELETE(json("DELETE"), {
        params: Promise.resolve({ id: linkedDecision }),
      }),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      detailCode: "dmn_decision_in_use",
      detailParams: { process: "Purchase to pay", step: "Approve order" },
    });
    const row = await one<{ deleted_at: Date | null }>(
      `SELECT deleted_at FROM dmn_decision WHERE id = '${linkedDecision}'`,
    );
    expect(row.deleted_at).toBeNull();
  });

  it("deletes an unused DMN decision softly and hides it everywhere", async () => {
    as("viewer", "viewer");
    const { DELETE, GET } = await import("@/app/api/v1/dmn/[id]/route");
    const params = () => ({ params: Promise.resolve({ id: freeDecision }) });
    const byViewer = await call(() => DELETE(json("DELETE"), params()));
    expect(byViewer.status).toBe(403);

    as("owner", "process_owner");
    const res = await call(() => DELETE(json("DELETE"), params()));
    expect(res.status, await res.clone().text()).toBe(200);
    const row = await one<{ deleted_at: Date | null; deleted_by: string }>(
      `SELECT deleted_at, deleted_by FROM dmn_decision WHERE id = '${freeDecision}'`,
    );
    expect(row.deleted_at).not.toBeNull();
    expect(row.deleted_by).toBe(users.owner);

    const read = await call(() => GET(json("GET"), params()));
    expect(read.status).toBe(404);
    const twice = await call(() => DELETE(json("DELETE"), params()));
    expect(twice.status).toBe(404);

    const { GET: LIST } = await import("@/app/api/v1/dmn/route");
    const list = await call(() =>
      LIST(new Request("http://localhost/api/v1/dmn")),
    );
    const ids = ((await list.json()).data as { id: string }[]).map((d) => d.id);
    expect(ids).toContain(linkedDecision);
    expect(ids).not.toContain(freeDecision);
  });

  it("reads one change request with its votes", async () => {
    as("auditor", "auditor");
    const { GET } = await import("@/app/api/v1/eam/change-requests/[id]/route");
    const res = await call(() =>
      GET(json("GET"), { params: Promise.resolve({ id: acrId }) }),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const body = (await res.json()).data;
    expect(body.title).toBe("Retire the order system");
    expect(
      (
        body.votes as {
          voterName: string;
          vote: string;
          comment: string | null;
        }[]
      ).map((v) => [v.voterName, v.vote, v.comment]),
    ).toEqual([
      ["OP522 admin", "approve", "Low risk"],
      ["OP522 owner", "defer", null],
    ]);

    const foreign = await call(() =>
      GET(json("GET"), { params: Promise.resolve({ id: foreignAcrId }) }),
    );
    expect(foreign.status).toBe(404);

    const { GET: LIST } =
      await import("@/app/api/v1/eam/change-requests/route");
    const list = await call(() =>
      LIST(new Request("http://localhost/api/v1/eam/change-requests")),
    );
    expect(list.status).toBe(200);

    // [OP-537] The process owner reads EAM since OP-537; a role without EAM
    // read access (control_owner) is still refused.
    as("owner", "process_owner");
    const byOwner = await call(() =>
      GET(json("GET"), { params: Promise.resolve({ id: acrId }) }),
    );
    expect(byOwner.status).toBe(200);

    as("owner", "control_owner");
    const byControlOwner = await call(() =>
      GET(json("GET"), { params: Promise.resolve({ id: acrId }) }),
    );
    expect(byControlOwner.status).toBe(403);
  });
});
