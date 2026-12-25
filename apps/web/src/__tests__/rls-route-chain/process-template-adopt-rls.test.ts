// [OP-387] Real route-chain test for GET /api/v1/bpm/templates and
// POST /api/v1/bpm/templates/[id]/adopt under grc_app.
//
// THE DEFECT. The library pointed to an adopt route that did not exist,
// and the domain filter listed unpublished templates.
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

// The route emits entity.created fire-and-forget. That emission is not under
// test here, and on a slow runner it races the release of the request
// connection and stalls the after-callback drain for the full hook timeout
// (CI runs 39775234519). Recorded instead, so the test can still check it.
const emitted = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("@/lib/entity-events", () => ({
  emitEntityCreated: (params: Record<string, unknown>) => {
    emitted.push(params);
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

let otherUserId = "";
let publishedId = "";
let draftId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

const BPMN = `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D1"><bpmn:process id="P1"><bpmn:startEvent id="S1"/></bpmn:process></bpmn:definitions>`;

async function list(query: string) {
  const mod =
    (await import("@/app/api/v1/bpm/templates/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(`http://localhost/api/v1/bpm/templates${query}`);
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET!(req),
  )) as Response;
}

async function adopt(id: string, body: unknown) {
  const mod =
    (await import("@/app/api/v1/bpm/templates/[id]/adopt/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(`http://localhost/api/v1/bpm/templates/${id}/adopt`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req, { params: Promise.resolve({ id }) }),
  )) as Response;
}

describe("OP-387 process template library and adoption under grc_app", () => {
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
      VALUES ('bpm', 'BPM', 'BPM', 6) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP387 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    for (const who of ["owner", "outsider"] as const) {
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op387-${who}-${suffix}@test.dev', 'OP387 ${who}', 'x') RETURNING id`,
      );
      if (who === "owner") userId = u!.id;
      else otherUserId = u!.id;
    }
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'process_owner');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'bpm', 'enabled', true);`);
    for (const published of [true, false]) {
      const [t] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO process_template (domain, name, description, bpmn_xml, complexity, is_published)
         VALUES ('op387-${suffix}', '{"de": "Test template DE", "en": "Test template"}',
                 '{"en": "Used by OP-387"}', '${BPMN}', 'simple', ${published})
         RETURNING id`,
      );
      if (published) publishedId = t!.id;
      else draftId = t!.id;
    }

    h.sessionUserId = userId;
    h.sessionEmail = `op387-owner-${suffix}@test.dev`;
    h.sessionName = "OP387 owner";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "process_owner" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "process_version",
        "process",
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
    await suClient.unsafe(
      `DELETE FROM process_template WHERE domain = 'op387-${suffix}'`,
    );
    for (const id of [userId, otherUserId]) {
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("lists only published templates, also when filtered by domain", async () => {
    const res = await list(`?domain=op387-${suffix}`);
    expect(res.status, await res.clone().text()).toBe(200);
    const { data } = (await res.json()) as { data: Array<{ id: string }> };
    expect(data.map((t) => t.id)).toEqual([publishedId]);
  });

  it("adopts a template into a draft process with its BPMN model", async () => {
    const res = await adopt(publishedId, { locale: "en" });
    expect(res.status, await res.clone().text()).toBe(201);
    const { data } = (await res.json()) as { data: { id: string } };
    expect(emitted).toEqual([
      expect.objectContaining({ entityType: "process", entityId: data.id }),
    ]);
    const [row] = await suClient.unsafe<
      {
        name: string;
        description: string;
        status: string;
        bpmn_xml: string;
        is_current: boolean;
      }[]
    >(
      `SELECT p.name, p.description, p.status, v.bpmn_xml, v.is_current
         FROM process p JOIN process_version v ON v.process_id = p.id
        WHERE p.id = '${data.id}' AND p.org_id = '${orgId}'`,
    );
    expect(row).toMatchObject({
      name: "Test template",
      description: "Used by OP-387",
      status: "draft",
      is_current: true,
    });
    expect(row!.bpmn_xml).toContain('id="P1"');
  });

  it("refuses an unpublished template and an owner from outside", async () => {
    expect((await adopt(draftId, {})).status).toBe(404);
    expect(
      (await adopt(publishedId, { processOwnerId: otherUserId })).status,
    ).toBe(422);
  });
});
