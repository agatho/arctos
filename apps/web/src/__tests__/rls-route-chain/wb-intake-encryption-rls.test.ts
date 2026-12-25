// [OP-400] Real route-chain test for POST /api/v1/whistleblowing/intake/submit
// and /intake/record under the non-superuser runtime role grc_app.
//
// THE DEFECT. The public intake stored the report text and the contact
// address in plaintext, hashed the IP without a salt and resolved the
// organisation by its short name instead of its intake code. Reports
// received by telephone, post or in person could not be recorded.
//
// WHAT THIS TEST PROVES: the report is stored encrypted (and decrypts), the
// IP hash is keyed, the anonymous mailbox is opened, an unknown code is a
// 404, without a key the report is refused; the office records reports
// with their channel and no IP, an ombudsperson only as ombudsperson.
//
// Runs under APP_DATABASE_URL (grc_app, RLS live) like the other files in
// this directory — see vitest.rls.config.ts.

import { createHash } from "node:crypto";
import { decrypt } from "@grc/shared";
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

const ORG_CODE = `T4${String(suffix).slice(-8)}`;
const TEXT = "The quarterly invoices of supplier X were approved twice.";
const KEY = "a".repeat(64);

type Handler = (...args: unknown[]) => Promise<Response>;

async function submit(body: Record<string, unknown>) {
  const mod =
    (await import("@/app/api/v1/whistleblowing/intake/submit/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(
    "http://localhost/api/v1/whistleblowing/intake/submit",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.7",
      },
      body: JSON.stringify(body),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

let ombudId = "";

async function record(body: Record<string, unknown>, method = "POST") {
  const mod =
    (await import("@/app/api/v1/whistleblowing/intake/record/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(
    "http://localhost/api/v1/whistleblowing/intake/record",
    {
      method,
      headers: { "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req),
  )) as Response;
}

function as(id: string, role: string) {
  h.sessionUserId = id;
  h.sessionEmail = `op400-${role}-${suffix}@test.dev`;
  h.sessionName = "OP400 " + role;
  h.currentOrgId = orgId;
  h.roles = [{ orgId, role }];
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

describe("OP-400 the public intake stores reports encrypted", () => {
  const previousKey = process.env.WB_ENCRYPTION_KEY;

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
    orgId = await one(`INSERT INTO organization (name, type, country, org_code)
      VALUES ('OP400 Org ${suffix}', 'subsidiary', 'DEU', '${ORG_CODE}') RETURNING id`);
    process.env.WB_ENCRYPTION_KEY = KEY;
    await suClient.unsafe(`
      INSERT INTO module_definition (module_key, display_name_de, display_name_en, nav_order)
      VALUES ('whistleblowing', 'Hinweisgebersystem', 'Whistleblowing', 12)
      ON CONFLICT DO NOTHING`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op400-officer-${suffix}@test.dev', 'OP400 officer', 'x') RETURNING id`);
    ombudId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op400-ombud-${suffix}@test.dev', 'OP400 ombud', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${userId}', '${orgId}', 'whistleblowing_officer'),
        ('${ombudId}', '${orgId}', 'ombudsperson');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'whistleblowing', 'enabled', true);`);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    if (previousKey === undefined) delete process.env.WB_ENCRYPTION_KEY;
    else process.env.WB_ENCRYPTION_KEY = previousKey;
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      await suClient.unsafe(
        `DELETE FROM wb_anonymous_mailbox WHERE report_id IN
           (SELECT id FROM wb_report WHERE org_id = '${orgId}')`,
      );
      for (const table of [
        "wb_ombudsperson_activity",
        "wb_case",
        "wb_report",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
      }
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${orgId}'`);
    }
    for (const id of [userId, ombudId]) {
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("encrypts text and contact, salts the IP hash and opens the mailbox", async () => {
    const res = await submit({
      orgCode: ORG_CODE,
      category: "fraud",
      description: TEXT,
      contactEmail: "tipster@example.org",
      language: "en",
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const { data } = (await res.json()) as {
      data: { mailboxToken: string; caseNumber: string };
    };
    expect(data.mailboxToken).toBeTruthy();

    const [row] = await suClient.unsafe<
      {
        description: string;
        contact_email: string;
        ip_hash: string;
        mailboxes: number;
      }[]
    >(`SELECT r.description, r.contact_email, r.ip_hash,
              (SELECT count(*)::int FROM wb_anonymous_mailbox m WHERE m.report_id = r.id) AS mailboxes
         FROM wb_report r WHERE r.org_id = '${orgId}'`);
    expect(row!.description).not.toContain("invoices");
    expect(row!.contact_email).not.toContain("tipster");
    expect(decrypt(row!.description)).toBe(TEXT);
    expect(row!.ip_hash).not.toBe(
      createHash("sha256").update("203.0.113.7").digest("hex"),
    );
    expect(row!.mailboxes).toBe(1);
  });

  it("answers 404 for an unknown intake code", async () => {
    const res = await submit({
      orgCode: "NOPE00",
      category: "fraud",
      description: TEXT,
    });
    expect(res.status).toBe(404);
  });

  it("refuses the report instead of storing it in plaintext without a key", async () => {
    delete process.env.WB_ENCRYPTION_KEY;
    const res = await submit({
      orgCode: ORG_CODE,
      category: "other",
      description: TEXT,
    });
    process.env.WB_ENCRYPTION_KEY = KEY;
    expect(res.status).toBe(503);
    const [c] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM wb_report WHERE org_id = '${orgId}'`,
    );
    expect(c!.n).toBe(1);
  });

  it("records a telephone report without an IP, and an ombudsperson passes one on", async () => {
    as(userId, "whistleblowing_officer");
    const res = await record({
      channel: "telephone",
      category: "corruption",
      description: "Caller reports a supplier kickback in purchasing.",
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const [row] = await suClient.unsafe<
      { channel: string; ip_hash: string | null }[]
    >(
      `SELECT channel, ip_hash FROM wb_report WHERE org_id = '${orgId}' AND channel = 'telephone'`,
    );
    expect(row).toEqual({ channel: "telephone", ip_hash: null });

    as(ombudId, "ombudsperson");
    expect(
      (
        await record({
          channel: "postal",
          category: "other",
          description: "A letter about harassment in the warehouse.",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await record({
          channel: "ombudsperson",
          category: "other",
          description: "A letter about harassment in the warehouse.",
        })
      ).status,
    ).toBe(201);
    const [act] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM wb_ombudsperson_activity WHERE org_id = '${orgId}' AND action = 'record_report'`,
    );
    expect(act!.n).toBe(1);
  });

  it("counts reports per channel for the officer", async () => {
    as(userId, "whistleblowing_officer");
    const res = await record({}, "GET");
    expect(res.status).toBe(200);
    const rows = (
      (await res.json()) as {
        data: Array<{ channel: string; total: number }>;
      }
    ).data;
    expect(
      Object.fromEntries(rows.map((r) => [r.channel, Number(r.total)])),
    ).toEqual({
      web_form: 1,
      telephone: 1,
      ombudsperson: 1,
    });
  });
});
