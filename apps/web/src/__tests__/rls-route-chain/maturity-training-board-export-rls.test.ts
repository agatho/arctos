// [OP-379] Real route-chain test for GET /api/v1/erm/maturity (training
// source) and POST /api/v1/risk-quantification/export under grc_app.
//
// THE DEFECTS. The training source counted every user of every organisation
// as data and scored a constant 0, pulling the maturity level down once the
// academy module was on. The export answered 202 "queued" and queued
// nothing.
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
let summaryId = "";
const userIds: string[] = [];

type Handler = (...args: unknown[]) => Promise<Response>;

async function maturity() {
  const mod =
    (await import("@/app/api/v1/erm/maturity/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request("http://localhost/api/v1/erm/maturity");
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET!(req),
  )) as Response;
}

async function exportSummary(body: Record<string, unknown>) {
  const mod =
    (await import("@/app/api/v1/risk-quantification/export/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(
    "http://localhost/api/v1/risk-quantification/export",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

describe("OP-379 maturity training source and board export under grc_app", () => {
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
      VALUES ('erm', 'ERM', 'ERM', 1), ('academy', 'Akademie', 'Academy', 20)
      ON CONFLICT DO NOTHING`);

    const ids: string[] = [];
    for (const name of ["OP379 Org", "OP379 Other Org"]) {
      const [o] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      ids.push(o!.id);
    }
    [orgId, otherOrgId] = ids as [string, string];
    for (let i = 0; i < 6; i++) {
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op379-${i}-${suffix}@test.dev', 'OP379 User ${i}', 'x') RETURNING id`,
      );
      userIds.push(u!.id);
    }
    userId = userIds[0]!;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'erm', 'enabled', true), ('${orgId}', 'academy', 'enabled', true);`);

    // Six users with a mandatory course, three completed; one more
    // completed enrollment in an optional course and six in another
    // organisation, neither of which may count.
    const [c] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO academy_course (org_id, course_type, title, is_mandatory)
       VALUES ('${orgId}', 'info_security', 'Security basics', true) RETURNING id`,
    );
    const [opt] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO academy_course (org_id, course_type, title, is_mandatory)
       VALUES ('${orgId}', 'info_security', 'Optional deep dive', false) RETURNING id`,
    );
    const [fc] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO academy_course (org_id, course_type, title, is_mandatory)
       VALUES ('${otherOrgId}', 'info_security', 'Foreign course', true) RETURNING id`,
    );
    for (const [i, uid] of userIds.entries()) {
      await suClient.unsafe(
        `INSERT INTO academy_enrollment (org_id, user_id, course_id, status, completed_at)
         VALUES ('${orgId}', '${uid}', '${c!.id}', '${i < 3 ? "completed" : "assigned"}',
                 ${i < 3 ? "now() - interval '30 days'" : "NULL"}),
                ('${otherOrgId}', '${uid}', '${fc!.id}', 'completed', now())`,
      );
    }
    await suClient.unsafe(
      `INSERT INTO academy_enrollment (org_id, user_id, course_id, status, completed_at)
       VALUES ('${orgId}', '${userId}', '${opt!.id}', 'completed', now())`,
    );

    const [s] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO risk_executive_summary
         (org_id, title, period_label, executive_summary, top_risks, recommendations, key_metrics, created_by)
       VALUES ('${orgId}', 'Board risk summary Q3', 'Q3 2026', 'Exposure fell after the backup programme.',
               '[{"riskId":"00000000-0000-4000-8000-000000000001","title":"Ransomware","exposure":1200000,"trend":"down"}]',
               '[{"title":"Fund the second data centre","description":"Removes the single point of failure.","priority":"high"}]',
               '{"totalAle": 3400000}', '${userId}')
       RETURNING id`,
    );
    summaryId = s!.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op379-0-${suffix}@test.dev`;
    h.sessionName = "OP379 User 0";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "risk_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "risk_executive_summary",
        "academy_enrollment",
        "academy_course",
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
    for (const id of userIds) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("scores training from this organisation's mandatory enrollments", async () => {
    const res = await maturity();
    expect(res.status, await res.clone().text()).toBe(200);
    const { data } = (await res.json()) as {
      data: {
        activeSources: Array<{
          source: string;
          score: number;
          dataCount: number;
        }>;
      };
    };
    const training = data.activeSources.find((s) => s.source === "training");
    expect(training, "training must be an active source").toBeDefined();
    expect(training).toMatchObject({ score: 50, dataCount: 6 });
  });

  it("returns the board summary as a PDF", async () => {
    const res = await exportSummary({
      summaryId,
      format: "pdf",
      language: "en",
    });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it("refuses PPTX instead of promising a queued export", async () => {
    const res = await exportSummary({ summaryId, format: "pptx" });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "format_not_available" });
  });
});
