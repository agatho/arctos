// [OP-354] Real route-chain test for POST /api/v1/audit-mgmt/audits/[id]/audit-pack
// under the non-superuser runtime role grc_app.
//
// THE DEFECT. Two of the route's raw queries named columns that do not
// exist: the checklist query joined on `ci.audit_checklist_id` and read
// `ci.title` / `ci.description` (the item has `checklist_id`, `question`,
// `expected_evidence`), and the working-paper query read `content_summary`.
// PostgreSQL rejects an unknown column while planning, so the export failed
// for EVERY audit, with or without checklist items or working papers.
//
// WHAT THIS TEST PROVES: for an audit with a checklist item the route answers
// 200 with a zip whose checklist.csv carries the item's question, and whose
// working-papers.csv has the conclusion column.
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
import JSZip from "jszip";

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
let auditId = "";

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

describe("OP-354 audit pack under grc_app", () => {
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
      VALUES ('audit', 'Audit', 'Audit', 5) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP354 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op354-${suffix}@test.dev', 'OP354 Auditor', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'auditor');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'audit', 'enabled', true);`);

    const [a] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO audit (org_id, title) VALUES ('${orgId}', 'OP354 audit') RETURNING id`,
    );
    auditId = a!.id;
    const [ck] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO audit_checklist (org_id, audit_id, name)
       VALUES ('${orgId}', '${auditId}', 'OP354 checklist') RETURNING id`,
    );
    await suClient.unsafe(
      `INSERT INTO audit_checklist_item (org_id, checklist_id, question, expected_evidence, result)
       VALUES ('${orgId}', '${ck!.id}', 'Is access reviewed quarterly?', 'Review protocol', 'conforming')`,
    );

    h.sessionUserId = userId;
    h.sessionEmail = `op354-${suffix}@test.dev`;
    h.sessionName = "OP354 Auditor";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "auditor" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "audit_checklist_item",
        "audit_checklist",
        "audit",
        "module_config",
        "user_organization_role",
        "role_permission",
        "audit_log",
      ]) {
        if (table === "role_permission") {
          await suClient.unsafe(
            `DELETE FROM role_permission WHERE role_id IN
               (SELECT id FROM custom_role WHERE org_id = '${orgId}')`,
          );
          await suClient.unsafe(
            `DELETE FROM custom_role WHERE org_id = '${orgId}'`,
          );
          continue;
        }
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

  it("builds the pack: 200, a zip with the checklist question and the working-paper columns", async () => {
    const { POST } =
      await import("@/app/api/v1/audit-mgmt/audits/[id]/audit-pack/route");
    const req = new Request(
      `http://localhost/api/v1/audit-mgmt/audits/${auditId}/audit-pack`,
      { method: "POST" },
    );
    const res = (await requestDbStorage.run(makeBaseStore(), () =>
      POST(req, { params: Promise.resolve({ id: auditId }) }),
    )) as Response;
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(res.status, new TextDecoder().decode(bytes.slice(0, 300))).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");

    const zip = await JSZip.loadAsync(bytes);
    const checklist = await zip.file("checklist.csv")!.async("string");
    expect(checklist).toContain("Is access reviewed quarterly?");
    expect(checklist).toContain("Review protocol");
    const papers = await zip.file("working-papers.csv")!.async("string");
    expect(papers.split("\n")[0]).toBe("ID,Title,Status,Conclusion,Created");
  });
});
