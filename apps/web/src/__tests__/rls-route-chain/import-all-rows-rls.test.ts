// [OP-367] Real route-chain test for the bulk import under the runtime role
// grc_app: upload → validate → execute.
//
// THE DEFECT. The upload parsed the whole file but stored only the five
// preview rows, and validation and execution read those five as the data:
// an upload of seven risks imported five and reported success.
//
// WHAT THIS TEST PROVES: every row of the upload is validated and imported,
// and a job uploaded before the rows were kept is refused instead of being
// imported in part.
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

type Handler = (...args: unknown[]) => Promise<Response>;

const ROUTES = {
  upload: () => import("@/app/api/v1/import/upload/route"),
  validate: () => import("@/app/api/v1/import/[jobId]/validate/route"),
  execute: () => import("@/app/api/v1/import/[jobId]/execute/route"),
};

async function call(
  route: keyof typeof ROUTES,
  req: Request,
  params?: Record<string, string>,
): Promise<Response> {
  const mod = (await ROUTES[route]()) as unknown as Record<string, Handler>;
  return (await requestDbStorage.run(makeBaseStore(), () =>
    params
      ? mod.POST!(req, { params: Promise.resolve(params) })
      : mod.POST!(req),
  )) as Response;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

const ROWS = 7;

function csv(): string {
  const lines = ["Title,Category,Source"];
  for (let i = 1; i <= ROWS; i++)
    lines.push(`OP367 import risk ${i},operational,erm`);
  return lines.join("\n") + "\n";
}

describe("OP-367 bulk import keeps and imports every row", () => {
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
    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP367 Import Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op367-import-${suffix}@test.dev', 'OP367 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');`);

    h.sessionUserId = userId;
    h.sessionEmail = `op367-import-${suffix}@test.dev`;
    h.sessionName = "OP367 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "risk",
        "import_job",
        "work_item",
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
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("imports all rows of an upload larger than the preview", async () => {
    const form = new FormData();
    form.append("file", new File([csv()], "risks.csv", { type: "text/csv" }));
    form.append("entityType", "risk");
    const upload = await call(
      "upload",
      new Request("http://localhost/api/v1/import/upload", {
        method: "POST",
        body: form,
      }),
    );
    expect(upload.status).toBe(201);
    const uploaded = (await upload.json()) as {
      jobId: string;
      totalRows: number;
      autoMapping: Record<string, string | null>;
    };
    expect(uploaded.totalRows).toBe(ROWS);

    const validate = await call(
      "validate",
      new Request("http://localhost/api/v1/import/x/validate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mapping: uploaded.autoMapping, dryRun: true }),
      }),
      { jobId: uploaded.jobId },
    );
    expect(validate.status).toBe(200);
    const validated = (await validate.json()) as {
      totalRows: number;
      validRows: number;
    };
    expect(validated.totalRows).toBe(ROWS);
    expect(validated.validRows).toBe(ROWS);

    const execute = await call(
      "execute",
      new Request("http://localhost/api/v1/import/x/execute", {
        method: "POST",
      }),
      { jobId: uploaded.jobId },
    );
    expect(execute.status).toBe(200);
    expect(((await execute.json()) as { imported: number }).imported).toBe(
      ROWS,
    );

    const [{ n }] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM risk
        WHERE org_id = '${orgId}' AND title LIKE 'OP367 import risk %'`,
    );
    expect(n).toBe(ROWS);
  });

  it("refuses a job that kept only part of its rows", async () => {
    const preview = Array.from({ length: 5 }, (_, i) => ({
      Title: `OP367 legacy ${i + 1}`,
      Category: "operational",
      Source: "erm",
    }));
    const jobId = await one(`
      INSERT INTO import_job (org_id, entity_type, file_name, file_size,
                              mime_type, status, total_rows, column_mapping,
                              raw_preview_rows, created_by)
      VALUES ('${orgId}', 'risk', 'legacy.csv', 100, 'text/csv', 'validated',
              ${ROWS},
              '{"Title":"title","Category":"risk_category","Source":"risk_source"}',
              '${JSON.stringify(preview)}', '${userId}')
      RETURNING id`);

    const execute = await call(
      "execute",
      new Request("http://localhost/api/v1/import/x/execute", {
        method: "POST",
      }),
      { jobId },
    );
    expect(execute.status).toBe(409);
    const [{ n }] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM risk
        WHERE org_id = '${orgId}' AND title LIKE 'OP367 legacy %'`,
    );
    expect(n).toBe(0);
  });
});
