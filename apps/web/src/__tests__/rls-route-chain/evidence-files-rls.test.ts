// [OP-495] Real route-chain test for ICS evidence files under the
// non-superuser runtime role grc_app (RLS live), with the local FileStorage
// backend in a temporary directory:
//
//   POST /api/v1/evidence               — multipart upload, stored on disk
//   GET  /api/v1/evidence/:id/download  — the stored bytes, org-scoped
//
// THE DEFECT. Evidence was metadata with a free-text path: no file was ever
// stored, nothing could be downloaded, and an upload against a control of
// another organisation was accepted (the entity id was never checked).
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
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

import {
  db,
  requestClient,
  requestDbStorage,
  baseDb,
  type RequestDbStore,
} from "@grc/db";
import { __resetFileStorageCache } from "@grc/shared/lib/file-storage";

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

// withAuth pins the org connection only once it can register its release
// with after(); outside a Next request that hook does not exist.
vi.mock("next/server", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      h.afterCbs.push(fn);
    },
  };
});

async function drainAfterCallbacks(): Promise<void> {
  for (const cb of h.afterCbs.splice(0)) {
    try {
      await cb();
    } catch {
      /* ignore */
    }
  }
}

const SU_URL = process.env.DATABASE_URL!; // [OP-170] no fallback: setup-require-roles.ts enforces it
const suClient = postgres(SU_URL, { max: 1 });

const suffix = Date.now();
let orgId = "";
let otherOrgId = "";
let userId = "";
let controlId = "";
let foreignControlId = "";
let evidenceId = "";
let referenceId = "";
let uploadDir = "";
const previousEnv = {
  UPLOAD_DIR: process.env.UPLOAD_DIR,
  STORAGE_BACKEND: process.env.STORAGE_BACKEND,
};

const PDF_BYTES = Buffer.from(
  "%PDF-1.7\n%\xE2\xE3\xCF\xD3\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n",
);

type Handler = (...args: unknown[]) => Promise<Response>;

function makeBaseStore(): RequestDbStore {
  return { db: baseDb, reserved: null, orgId: "", userId: "", released: true };
}

async function upload(entityId: string): Promise<Response> {
  const mod =
    (await import("@/app/api/v1/evidence/route")) as unknown as Record<
      string,
      Handler
    >;
  const fd = new FormData();
  fd.append(
    "file",
    new File([PDF_BYTES], "access-recertification.pdf", {
      type: "application/pdf",
    }),
  );
  fd.append("entityType", "control");
  fd.append("entityId", entityId);
  fd.append("category", "report");
  const req = new Request("http://localhost/api/v1/evidence", {
    method: "POST",
    body: fd,
  });
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req, { params: Promise.resolve({}) }),
  )) as Response;
}

async function download(id: string): Promise<Response> {
  const mod =
    (await import("@/app/api/v1/evidence/[id]/download/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(`http://localhost/api/v1/evidence/${id}/download`);
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET!(req, { params: Promise.resolve({ id }) }),
  )) as Response;
}

function actAs(org: string) {
  h.currentOrgId = org;
}

describe("OP-495 evidence files are stored, served and org-scoped", () => {
  beforeAll(async () => {
    uploadDir = mkdtempSync(path.join(tmpdir(), "op495-evidence-"));
    process.env.UPLOAD_DIR = uploadDir;
    process.env.STORAGE_BACKEND = "local";
    __resetFileStorageCache();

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
      VALUES ('ics', 'IKS', 'ICS', 4) ON CONFLICT DO NOTHING`);

    const ids: string[] = [];
    for (const name of ["OP495 Org", "OP495 Other Org"]) {
      const [o] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      ids.push(o!.id);
    }
    [orgId, otherOrgId] = ids as [string, string];
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op495-${suffix}@test.dev', 'OP495 Control Owner', 'x') RETURNING id`,
    );
    userId = u!.id;
    for (const org of [orgId, otherOrgId]) {
      await suClient.unsafe(`
        INSERT INTO user_organization_role (user_id, org_id, role)
        VALUES ('${userId}', '${org}', 'control_owner');
        INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
        VALUES ('${org}', 'ics', 'enabled', true);`);
    }
    const [c] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO control (org_id, title, control_type)
       VALUES ('${orgId}', 'Quarterly access recertification', 'detective')
       RETURNING id`,
    );
    controlId = c!.id;
    const [fc] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO control (org_id, title, control_type)
       VALUES ('${otherOrgId}', 'Foreign control', 'preventive') RETURNING id`,
    );
    foreignControlId = fc!.id;
    // A row as the old metadata-only route wrote it: free-text path, no object.
    const [r] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO evidence (org_id, entity_type, entity_id, category,
                             file_name, file_path, uploaded_by)
       VALUES ('${orgId}', 'control', '${controlId}', 'document',
               'legacy-export.csv', '/evidence/2025/legacy-export.csv',
               '${userId}') RETURNING id`,
    );
    referenceId = r!.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op495-${suffix}@test.dev`;
    h.sessionName = "OP495 Control Owner";
    h.roles = [
      { orgId, role: "control_owner" },
      { orgId: otherOrgId, role: "control_owner" },
    ];
    actAs(orgId);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "evidence",
        "data_export_log",
        "control",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${id}'`);
      }
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${id}'`);
    }
    if (userId) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    rmSync(uploadDir, { recursive: true, force: true });
    for (const [k, v] of Object.entries(previousEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    __resetFileStorageCache();

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("stores an uploaded file under the org prefix and records its hash", async () => {
    actAs(orgId);
    const res = await upload(controlId);
    expect(res.status, await res.clone().text()).toBe(201);
    evidenceId = ((await res.json()) as { data: { id: string } }).data.id;

    const [row] = await suClient.unsafe<
      {
        kind: string;
        storage_key: string;
        sha256: string;
        file_path: string | null;
        file_size: string;
        mime_type: string;
      }[]
    >(
      `SELECT kind, storage_key, sha256, file_path, file_size, mime_type
         FROM evidence WHERE id = '${evidenceId}'`,
    );
    expect(row!.kind).toBe("file");
    expect(row!.file_path).toBeNull();
    expect(row!.mime_type).toBe("application/pdf");
    expect(Number(row!.file_size)).toBe(PDF_BYTES.length);
    expect(row!.storage_key.startsWith(`${orgId}/evidence/`)).toBe(true);
    expect(row!.sha256).toBe(
      createHash("sha256").update(PDF_BYTES).digest("hex"),
    );
    const onDisk = readFileSync(path.join(uploadDir, row!.storage_key));
    expect(onDisk.equals(PDF_BYTES)).toBe(true);
  });

  it("refuses a control of another organisation", async () => {
    actAs(orgId);
    const res = await upload(foreignControlId);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { code: string }).code).toBe(
      "entity_not_found",
    );
    const [{ n }] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM evidence WHERE entity_id = '${foreignControlId}'`,
    );
    expect(n).toBe(0);
  });

  it("serves the stored bytes and records the download", async () => {
    actAs(orgId);
    const res = await download(evidenceId);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).equals(PDF_BYTES)).toBe(true);
    expect(res.headers.get("Content-Disposition")).toContain(
      'filename="access-recertification.pdf"',
    );
    const [{ n }] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM data_export_log
        WHERE org_id = '${orgId}' AND export_type = 'evidence_download'`,
    );
    expect(n).toBe(1);
  });

  it("answers 404 to the same user acting in another organisation", async () => {
    actAs(otherOrgId);
    const res = await download(evidenceId);
    expect(res.status).toBe(404);
    actAs(orgId);
  });

  it("answers 409 reference_only for a row written before files were stored", async () => {
    actAs(orgId);
    const res = await download(referenceId);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe(
      "reference_only",
    );
  });
});
