// [OP-354] Real route-chain test for the working-paper folder route, the
// working-paper route that depends on it, and the resource-allocation route
// that the QA review's independence check reads — under grc_app.
//
// THE DEFECT. Nothing created audit_wp_folder, and POST
// /audit-mgmt/working-papers requires a folder, so no working paper could be
// created. Nothing created audit_resource_allocation either, so the QA
// review's check "the reviewer is allocated to this audit" could never fire.
//
// WHAT THIS TEST PROVES, end to end through the real routes: a folder is
// created (and a duplicate code refused), a working paper in it gets the
// reference "A.1", an auditor is allocated (and a duplicate refused), and a QA
// review by that auditor is then refused as not independent.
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
let auditId = "";
let reviewerId = "";
let profileId = "";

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

describe("OP-354 folders, working papers and allocations under grc_app", () => {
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
       VALUES ('OP354f Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op354f-${suffix}@test.dev', 'OP354 Auditor', 'x') RETURNING id`,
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
    const [r] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op354f-rev-${suffix}@test.dev', 'OP354 Reviewer', 'x') RETURNING id`,
    );
    reviewerId = r!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${reviewerId}', '${orgId}', 'auditor');`);
    const [pf] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO auditor_profile (org_id, user_id, seniority)
       VALUES ('${orgId}', '${reviewerId}', 'senior') RETURNING id`,
    );
    profileId = pf!.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op354f-${suffix}@test.dev`;
    h.sessionName = "OP354 Auditor";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "auditor" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "audit_qa_checklist_item",
        "audit_qa_review",
        "audit_working_paper",
        "audit_wp_folder",
        "audit_resource_allocation",
        "auditor_profile",
        "audit",
        "module_config",
        "user_organization_role",
        "role_permission",
        "audit_log",
      ]) {
        if (table === "audit_qa_checklist_item") {
          await suClient.unsafe(
            `DELETE FROM audit_qa_checklist_item WHERE qa_review_id IN
               (SELECT id FROM audit_qa_review WHERE org_id = '${orgId}')`,
          );
          continue;
        }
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
      await suClient.unsafe(
        `DELETE FROM "user" WHERE id IN ('${userId}', '${reviewerId}')`,
      );
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  async function call(
    modulePath: string,
    url: string,
    body: unknown,
    params?: Record<string, string>,
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    const mod = (await import(modulePath)) as Record<
      string,
      (req: Request, ctx?: unknown) => Promise<Response>
    >;
    const req = new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const res = (await requestDbStorage.run(makeBaseStore(), () =>
      mod.POST!(req, params ? { params: Promise.resolve(params) } : undefined),
    )) as Response;
    const json = (await res.json()) as Record<string, unknown>;
    await drainAfterCallbacks();
    return { status: res.status, json };
  }

  it("creates a folder, a working paper in it, an allocation, and the QA check sees it", async () => {
    const base = "http://localhost/api/v1/audit-mgmt";

    const folder = await call(
      "@/app/api/v1/audit-mgmt/working-papers/folders/route",
      `${base}/working-papers/folders?auditId=${auditId}`,
      { code: "A", title: "Zugriffskontrollen" },
    );
    expect(folder.status, JSON.stringify(folder.json)).toBe(201);
    const folderId = (folder.json.data as { id: string }).id;

    const again = await call(
      "@/app/api/v1/audit-mgmt/working-papers/folders/route",
      `${base}/working-papers/folders?auditId=${auditId}`,
      { code: "A", title: "Doppelt" },
    );
    expect(again.status).toBe(409);

    const paper = await call(
      "@/app/api/v1/audit-mgmt/working-papers/route",
      `${base}/working-papers?auditId=${auditId}`,
      { folderId, title: "Pruefung der Berechtigungsvergabe" },
    );
    expect(paper.status, JSON.stringify(paper.json)).toBe(201);
    expect((paper.json.data as { reference: string }).reference).toBe("A.1");

    const alloc = await call(
      "@/app/api/v1/audit-mgmt/audits/[id]/resources/route",
      `${base}/audits/${auditId}/resources`,
      { auditorId: profileId, role: "team_member", plannedHours: 40 },
      { id: auditId },
    );
    expect(alloc.status, JSON.stringify(alloc.json)).toBe(201);

    const allocAgain = await call(
      "@/app/api/v1/audit-mgmt/audits/[id]/resources/route",
      `${base}/audits/${auditId}/resources`,
      { auditorId: profileId, role: "observer", plannedHours: 4 },
      { id: auditId },
    );
    expect(allocAgain.status).toBe(409);

    const qa = await call(
      "@/app/api/v1/audit-mgmt/qa-review/route",
      `${base}/qa-review?auditId=${auditId}`,
      { reviewerId },
    );
    expect(qa.status, JSON.stringify(qa.json)).toBe(422);
    expect(qa.json.conflict).toBe("resource_allocation");
  });
});
