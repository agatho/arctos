// [OP-357] Real route-chain test for the share links of BI reports under the
// non-superuser runtime role grc_app.
//
// THE DEFECTS. POST /api/v1/bi-reports/shares stored a link's password as
// given, in plain text, and returned it; and nothing read share_token, so
// the link led nowhere.
//
// WHAT THIS TEST PROVES:
//   * create and change store a bcrypt hash, never the password, and no
//     answer carries the hash;
//   * migration 0544 removes a password stored in plain text before it and
//     deactivates the link, and leaves a hash alone;
//   * the public view POST /api/v1/portal/bi-share/:token: no password →
//     401 password_required, a wrong one → 401 password_invalid, the right
//     one → the report, read in the link's organisation only; PDF on
//     request; an expired link → 410; an unknown or deactivated one → 404.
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
import { readFileSync } from "node:fs";
import path from "node:path";
import { compare } from "bcryptjs";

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

const SU_URL = process.env.DATABASE_URL!; // [OP-170] enforced by setup-require-roles.ts
const suClient = postgres(SU_URL, { max: 1 });

const MIGRATION = path.resolve(
  __dirname,
  "../../../../../packages/db/drizzle/0544_op357_bi_share_password_hash.sql",
);

const suffix = Date.now();
const PASSWORD = "share-pass-357";
const LEGACY_PASSWORD = "legacy-share-password";
let orgId = "";
let otherOrgId = "";
let userId = "";
let reportId = "";
let shareId = "";
let token = "";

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

async function storedPassword(id: string): Promise<string | null> {
  const [row] = await suClient<{ password: string | null }[]>`
    SELECT password FROM bi_shared_dashboard WHERE id = ${id}::uuid`;
  return row!.password;
}

async function createShare(body: Record<string, unknown>) {
  const { POST } = await import("@/app/api/v1/bi-reports/shares/route");
  const req = new Request("http://localhost/api/v1/bi-reports/shares", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reportId, ...body }),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    POST(req),
  )) as Response;
}

async function patchShare(id: string, body: Record<string, unknown>) {
  const { PATCH } = await import("@/app/api/v1/bi-reports/shares/[id]/route");
  const req = new Request(`http://localhost/api/v1/bi-reports/shares/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    PATCH(req, { params: Promise.resolve({ id }) }),
  )) as Response;
}

async function openShare(t: string, body: Record<string, unknown> = {}) {
  const { POST } = await import("@/app/api/v1/portal/bi-share/[token]/route");
  const req = new Request(`http://localhost/api/v1/portal/bi-share/${t}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    POST(req, { params: Promise.resolve({ token: t }) }),
  )) as Response;
}

describe("OP-357 BI share links: hashed passwords and a public view", () => {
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
      GRANT EXECUTE ON FUNCTION public.auth_resolve_bi_share_token(text) TO grc_app;
    `);

    await suClient.unsafe(`
      INSERT INTO module_definition (module_key, display_name_de, display_name_en, nav_order)
      VALUES ('reporting', 'Reporting', 'Reporting', 10) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP357 Share Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [other] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP357 Other Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    otherOrgId = other!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op357-share-${suffix}@example.test', 'OP357 Admin', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'reporting', 'enabled', true);`);

    const [r] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO bi_report (org_id, name, description)
       VALUES ('${orgId}', 'Shared report ${suffix}', 'For the board') RETURNING id`,
    );
    reportId = r!.id;
    await suClient.unsafe(
      `INSERT INTO bi_report (org_id, name) VALUES ('${otherOrgId}', 'Foreign report ${suffix}')`,
    );
    const [q] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO bi_query (org_id, name, sql_text, status)
       VALUES ('${orgId}', 'Reports', 'SELECT name FROM bi_report ORDER BY name', 'validated')
       RETURNING id`,
    );
    await suClient.unsafe(`
      INSERT INTO bi_report_widget (org_id, report_id, widget_type, title, data_source_type,
                                    query_id, config_json, sort_order)
      VALUES ('${orgId}', '${reportId}', 'text_block', 'Context', 'erm', NULL,
              '{"text":"Quarter end."}', 0),
             ('${orgId}', '${reportId}', 'table', 'Visible reports', 'erm', '${q!.id}',
              '{}', 1)`);

    h.sessionUserId = userId;
    h.sessionEmail = `op357-share-${suffix}@example.test`;
    h.sessionName = "OP357 Admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const org of [orgId, otherOrgId]) {
      if (!org) continue;
      for (const table of [
        "bi_shared_dashboard",
        "bi_report_widget",
        "bi_query",
        "bi_report",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${org}'`);
      }
      await suClient.unsafe(
        `DELETE FROM role_permission WHERE role_id IN
           (SELECT id FROM custom_role WHERE org_id = '${org}')`,
      );
      await suClient.unsafe(`DELETE FROM custom_role WHERE org_id = '${org}'`);
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${org}'`);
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

  it("create stores a bcrypt hash and answers without it", async () => {
    const res = await createShare({ password: PASSWORD });
    const json = (await res.json()) as { data: Record<string, unknown> };
    expect(res.status, JSON.stringify(json)).toBe(201);
    shareId = String(json.data.id);
    token = String(json.data.shareToken);
    expect(json.data.hasPassword).toBe(true);
    expect(json.data).not.toHaveProperty("passwordHash");
    expect(json.data).not.toHaveProperty("password");
    expect(json.data.shareUrl).toMatch(
      new RegExp(`/portal/bi-share/${token}$`),
    );

    const stored = await storedPassword(shareId);
    expect(stored).not.toBe(PASSWORD);
    expect(stored).toMatch(/^\$2[aby]\$12\$/);
    expect(await compare(PASSWORD, stored!)).toBe(true);
  });

  it("the list carries no hash", async () => {
    const { GET } = await import("@/app/api/v1/bi-reports/shares/route");
    const res = (await requestDbStorage.run(makeBaseStore(), () =>
      GET(
        new Request(
          `http://localhost/api/v1/bi-reports/shares?reportId=${reportId}`,
        ),
      ),
    )) as Response;
    const json = (await res.json()) as { data: Record<string, unknown>[] };
    expect(res.status).toBe(200);
    expect(json.data).toHaveLength(1);
    expect(JSON.stringify(json.data)).not.toContain("$2");
    expect(json.data[0]!.hasPassword).toBe(true);
  });

  it("the public view asks for the password and refuses a wrong one", async () => {
    const none = await openShare(token);
    expect(none.status).toBe(401);
    expect(((await none.json()) as { code: string }).code).toBe(
      "password_required",
    );
    const wrong = await openShare(token, { password: "not-the-password" });
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as { code: string }).code).toBe(
      "password_invalid",
    );
  });

  it("the right password opens the report, read in the link's organisation", async () => {
    const res = await openShare(token, { password: PASSWORD });
    const json = (await res.json()) as {
      data: {
        name: string;
        widgets: Array<{ title: string; text: string | null; rows: unknown }>;
      };
    };
    expect(res.status, JSON.stringify(json)).toBe(200);
    expect(json.data.name).toBe(`Shared report ${suffix}`);
    expect(json.data.widgets[0]).toMatchObject({
      title: "Context",
      text: "Quarter end.",
      rows: null,
    });
    const rows = JSON.stringify(json.data.widgets[1]!.rows);
    expect(rows).toContain(`Shared report ${suffix}`);
    expect(rows).not.toContain(`Foreign report ${suffix}`);

    const [row] = await suClient<{ view_count: number }[]>`
      SELECT view_count FROM bi_shared_dashboard WHERE id = ${shareId}::uuid`;
    expect(row!.view_count).toBe(1);
  });

  it("serves the PDF on request", async () => {
    const res = await openShare(token, { password: PASSWORD, format: "pdf" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("change stores a new hash; null removes the password", async () => {
    const before = await storedPassword(shareId);
    const res = await patchShare(shareId, { password: "another-pass-357" });
    const json = (await res.json()) as { data: Record<string, unknown> };
    expect(res.status).toBe(200);
    expect(json.data).not.toHaveProperty("passwordHash");
    const after = await storedPassword(shareId);
    expect(after).not.toBe(before);
    expect(await compare("another-pass-357", after!)).toBe(true);

    const cleared = await patchShare(shareId, { password: null });
    expect(cleared.status).toBe(200);
    expect(await storedPassword(shareId)).toBeNull();
    expect((await openShare(token)).status).toBe(200);
  });

  it("migration 0544 removes a plain-text password and closes the link, once", async () => {
    await suClient`
      UPDATE bi_shared_dashboard SET password = ${LEGACY_PASSWORD}
       WHERE id = ${shareId}::uuid`;
    const migration = readFileSync(MIGRATION, "utf8");
    await suClient.unsafe(migration);
    const [row] = await suClient<
      { password: string | null; is_active: boolean }[]
    >`SELECT password, is_active FROM bi_shared_dashboard WHERE id = ${shareId}::uuid`;
    expect(row).toEqual({ password: null, is_active: false });
    // The link is closed, not opened to anyone holding it.
    expect((await openShare(token)).status).toBe(404);

    // A hashed password is left alone by a second run.
    const set = await patchShare(shareId, {
      password: PASSWORD,
      isActive: true,
    });
    expect(set.status).toBe(200);
    const hashed = await storedPassword(shareId);
    await suClient.unsafe(migration);
    expect(await storedPassword(shareId)).toBe(hashed);
    expect((await openShare(token, { password: PASSWORD })).status).toBe(200);
  });

  it("an expired link answers 410", async () => {
    const res = await createShare({
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const json = (await res.json()) as { data: { shareToken: string } };
    expect(res.status).toBe(201);
    const opened = await openShare(json.data.shareToken);
    expect(opened.status).toBe(410);
    expect(((await opened.json()) as { code: string }).code).toBe(
      "share_expired",
    );
  });

  it("an unknown or deactivated link answers 404", async () => {
    expect((await openShare("f".repeat(96))).status).toBe(404);
    const off = await patchShare(shareId, { isActive: false });
    expect(off.status).toBe(200);
    const res = await openShare(token, { password: PASSWORD });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe(
      "share_not_found",
    );
  });
});
