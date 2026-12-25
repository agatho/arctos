// [OP-374] Real route-chain test for the QA review under the
// non-superuser runtime role grc_app:
//
//   GET   /api/v1/audit-mgmt/qa-review                  (list)
//   PATCH /api/v1/audit-mgmt/qa-review/[id]/checklist
//   POST  /api/v1/audit-mgmt/qa-review/[id]/complete
//
// THE DEFECT. A QA review could be assigned (with the IIA 1130
// independence check) and then never assessed: no route wrote a checklist
// item, the score or the completion, and the page was a placeholder.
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

let reviewerId = "";
let auditId = "";
let reviewId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

async function call(
  mod: Record<string, Handler>,
  method: string,
  path: string,
  id: string | null,
  body?: unknown,
) {
  const req = new Request(`http://localhost/api/v1/audit-mgmt/${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const args = id ? [req, { params: Promise.resolve({ id }) }] : [req];
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(...args),
  )) as Response;
}

const reviewRoute = () =>
  import("@/app/api/v1/audit-mgmt/qa-review/route") as unknown as Promise<
    Record<string, Handler>
  >;
const checklistRoute = () =>
  import("@/app/api/v1/audit-mgmt/qa-review/[id]/checklist/route") as unknown as Promise<
    Record<string, Handler>
  >;
const completeRoute = () =>
  import("@/app/api/v1/audit-mgmt/qa-review/[id]/complete/route") as unknown as Promise<
    Record<string, Handler>
  >;

function actAs(id: string) {
  h.sessionUserId = id;
  h.sessionEmail = `${id}@test.dev`;
  h.sessionName = "OP374 user";
  h.roles = [{ orgId, role: "auditor" }];
}

async function items(): Promise<
  Array<{ id: string; section: string; compliance: string | null }>
> {
  return suClient.unsafe(
    `SELECT id, section, compliance FROM audit_qa_checklist_item
      WHERE qa_review_id = '${reviewId}' ORDER BY section, item_number`,
  );
}

describe("OP-374 QA review can be assessed and completed under grc_app", () => {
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
      VALUES ('audit', 'Audit', 'Audit', 3) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP374 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [lead] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op374-lead-${suffix}@test.dev', 'OP374 Lead', 'x') RETURNING id`,
    );
    userId = lead!.id;
    const [rev] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op374-qa-${suffix}@test.dev', 'OP374 Reviewer', 'x') RETURNING id`,
    );
    reviewerId = rev!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'auditor'), ('${reviewerId}', '${orgId}', 'auditor');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'audit', 'enabled', true);`);
    const [a] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO audit (org_id, title, lead_auditor_id)
       VALUES ('${orgId}', 'Access management audit', '${userId}') RETURNING id`,
    );
    auditId = a!.id;

    h.currentOrgId = orgId;
    actAs(userId);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      await suClient.unsafe(
        `DELETE FROM audit_qa_checklist_item WHERE qa_review_id IN
           (SELECT id FROM audit_qa_review WHERE org_id = '${orgId}')`,
      );
      for (const table of [
        "audit_qa_review",
        "audit",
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
    for (const id of [userId, reviewerId]) {
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("assigns an independent reviewer and lists the review", async () => {
    const res = await call(
      await reviewRoute(),
      "POST",
      `qa-review?auditId=${auditId}`,
      null,
      { reviewerId },
    );
    expect(res.status, await res.clone().text()).toBe(201);
    reviewId = ((await res.json()) as { data: { id: string } }).data.id;

    const list = await call(await reviewRoute(), "GET", "qa-review", null);
    expect(list.status, await list.clone().text()).toBe(200);
    const { data } = (await list.json()) as {
      data: Array<{
        id: string;
        auditTitle: string;
        reviewerName: string;
        status: string;
        assessed: number;
        total: number;
      }>;
    };
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      id: reviewId,
      auditTitle: "Access management audit",
      reviewerName: "OP374 Reviewer",
      status: "assigned",
      assessed: 0,
      total: 25,
    });
  });

  it("lets only the assigned reviewer assess the checklist", async () => {
    const [first] = await items();
    const res = await call(
      await checklistRoute(),
      "PATCH",
      `qa-review/${reviewId}/checklist`,
      reviewId,
      { items: [{ id: first!.id, compliance: "compliant" }] },
    );
    expect(res.status).toBe(403);
    expect((await items())[0]!.compliance).toBeNull();
  });

  it("refuses to complete a partly assessed review", async () => {
    actAs(reviewerId);
    const all = await items();
    const res = await call(
      await checklistRoute(),
      "PATCH",
      `qa-review/${reviewId}/checklist`,
      reviewId,
      { items: [{ id: all[0]!.id, compliance: "compliant" }] },
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const [r] = await suClient.unsafe<{ status: string }[]>(
      `SELECT status FROM audit_qa_review WHERE id = '${reviewId}'`,
    );
    expect(r!.status).toBe("in_progress");

    const done = await call(
      await completeRoute(),
      "POST",
      `qa-review/${reviewId}/complete`,
      reviewId,
      {},
    );
    expect(done.status).toBe(422);
    expect(await done.json()).toMatchObject({ assessed: 1, total: 25 });
  });

  it("refuses an item of another review and saves nothing", async () => {
    const all = await items();
    const res = await call(
      await checklistRoute(),
      "PATCH",
      `qa-review/${reviewId}/checklist`,
      reviewId,
      {
        items: [
          { id: all[1]!.id, compliance: "compliant" },
          {
            id: "00000000-0000-4000-8000-000000000000",
            compliance: "compliant",
          },
        ],
      },
    );
    expect(res.status).toBe(422);
    expect((await items())[1]!.compliance).toBeNull();
  });

  it("completes with the weighted score of the stored checklist", async () => {
    const all = await items();
    // Reporting items non-compliant, everything else compliant.
    const res = await call(
      await checklistRoute(),
      "PATCH",
      `qa-review/${reviewId}/checklist`,
      reviewId,
      {
        items: all.map((i) => ({
          id: i.id,
          compliance: i.section === "reporting" ? "non_compliant" : "compliant",
          reviewerComment:
            i.section === "reporting" ? "Criteria not stated." : undefined,
        })),
      },
    );
    expect(res.status, await res.clone().text()).toBe(200);

    const done = await call(
      await completeRoute(),
      "POST",
      `qa-review/${reviewId}/complete`,
      reviewId,
      { observations: "Reporting needs rework." },
    );
    expect(done.status, await done.clone().text()).toBe(200);
    const [r] = await suClient.unsafe<
      {
        status: string;
        overall_score: number;
        rating: string;
        observations: string;
        completed_at: Date | null;
      }[]
    >(
      `SELECT status, overall_score, rating, observations, completed_at
         FROM audit_qa_review WHERE id = '${reviewId}'`,
    );
    // Template weights: 92 in total, 21 of them in reporting -> 71/92 = 77 %.
    expect(r).toMatchObject({
      status: "completed",
      overall_score: 77,
      rating: "yellow",
      observations: "Reporting needs rework.",
    });
    expect(r!.completed_at).not.toBeNull();
  });

  it("keeps a completed review unchanged", async () => {
    const all = await items();
    const res = await call(
      await checklistRoute(),
      "PATCH",
      `qa-review/${reviewId}/checklist`,
      reviewId,
      { items: [{ id: all[0]!.id, compliance: "non_compliant" }] },
    );
    expect(res.status).toBe(409);
    const again = await call(
      await completeRoute(),
      "POST",
      `qa-review/${reviewId}/complete`,
      reviewId,
      {},
    );
    expect(again.status).toBe(409);
  });
});
