// [OP-481] Real route-chain test for GET /api/v1/questionnaire-templates,
// under the non-superuser runtime role grc_app.
//
// THE DEFECT. OP-480 added the number of questions to the list as a
// correlated subquery in the select list. Drizzle does not qualify the
// columns of a single-table select, so the subquery's reference to the
// template id came out as a bare "id" -- ambiguous against the section and
// question ids inside it. Postgres rejected every list request (42702) and
// the page showed "0 templates". The mocked-db unit test could not see it.
//
// WHAT THIS TEST PROVES: the list answers 200 and carries the question
// count of each template, 0 for a template without questions.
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
let withQuestions = "";
let empty = "";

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

describe("OP-481 questionnaire template list under grc_app", () => {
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
      VALUES ('tprm', 'TPRM', 'TPRM', 9) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP481 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op481-${suffix}@test.dev', 'OP481 Vendor Lead', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'tprm', 'enabled', true);`);

    const [t1] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO questionnaire_template (org_id, name, status)
       VALUES ('${orgId}', 'With questions', 'published') RETURNING id`,
    );
    withQuestions = t1!.id;
    const [t2] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO questionnaire_template (org_id, name)
       VALUES ('${orgId}', 'Empty draft') RETURNING id`,
    );
    empty = t2!.id;
    const sections = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO questionnaire_section (template_id, title_de, title_en, sort_order)
       VALUES ('${withQuestions}', 'Teil 1', 'Part 1', 0),
              ('${withQuestions}', 'Teil 2', 'Part 2', 1)
       RETURNING id`,
    );
    await suClient.unsafe(
      `INSERT INTO questionnaire_question
         (section_id, question_type, question_de, question_en, sort_order)
       VALUES ('${sections[0]!.id}', 'yes_no', 'Frage A', 'Question A', 0),
              ('${sections[0]!.id}', 'yes_no', 'Frage B', 'Question B', 1),
              ('${sections[1]!.id}', 'text', 'Frage C', 'Question C', 0)`,
    );

    h.sessionUserId = userId;
    h.sessionEmail = `op481-${suffix}@test.dev`;
    h.sessionName = "OP481 Vendor Lead";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "risk_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      await suClient.unsafe(
        `DELETE FROM questionnaire_question WHERE section_id IN
           (SELECT s.id FROM questionnaire_section s
              JOIN questionnaire_template t ON t.id = s.template_id
             WHERE t.org_id = '${orgId}')`,
      );
      await suClient.unsafe(
        `DELETE FROM questionnaire_section WHERE template_id IN
           (SELECT id FROM questionnaire_template WHERE org_id = '${orgId}')`,
      );
      for (const table of [
        "questionnaire_template",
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

  it("lists the templates with the number of their questions", async () => {
    const { GET } = await import("@/app/api/v1/questionnaire-templates/route");
    const req = new Request("http://localhost/api/v1/questionnaire-templates", {
      method: "GET",
    });
    const res = (await requestDbStorage.run(makeBaseStore(), () =>
      GET(req),
    )) as Response;
    const body = (await res.json()) as {
      data: Array<{ id: string; questionCount: number }>;
    };
    expect(res.status, JSON.stringify(body)).toBe(200);
    const counts = Object.fromEntries(
      body.data.map((t) => [t.id, t.questionCount]),
    );
    expect(counts).toEqual({ [withQuestions]: 3, [empty]: 0 });
  });
});
