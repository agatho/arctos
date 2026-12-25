// [OP-519] Real route-chain test, under the runtime role grc_app, for two
// findings of the role walk.
//
// THE DEFECTS. A SoA entry could be set to "not applicable" without a
// reason (ISO/IEC 27001 6.1.3 d), through the single and the bulk update.
// The document detail returned the reviewer and approver as ids only, so the
// page showed "—" for a reviewer that was set.
//
// WHAT THIS TEST PROVES: an exclusion without a justification is refused
// (422 `soa_justification_required`; per entry in the bulk update), one with
// a justification is saved, and the document detail names its reviewer and
// approver.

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
            email: null,
            name: "OP519 User",
            roles: h.roles,
          },
        }
      : null,
}));

vi.mock("@grc/auth/context", () => ({
  getCurrentOrgId: async () => h.currentOrgId || null,
}));

// Entity events race the connection release; every emitter is a no-op here.
vi.mock("@/lib/entity-events", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(actual).map((k) => [
      k,
      typeof actual[k] === "function" ? () => undefined : actual[k],
    ]),
  );
});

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

const suffix = Date.now();
let orgId = "";
let adminId = "";
let reviewerId = "";
let approverId = "";
let catalogId = "";
let controlCatalogId = "";
const entries: Record<string, string> = {};
const soa: Record<string, string> = {};
let documentId = "";

function makeBaseStore(): RequestDbStore {
  return { db: baseDb, reserved: null, orgId: "", userId: "", released: true };
}

async function drainAfterCallbacks(): Promise<void> {
  for (const cb of h.afterCbs.splice(0)) {
    try {
      await cb();
    } catch {
      /* ignore */
    }
  }
}

const json = (method: string, body: unknown) =>
  new Request("http://localhost/x", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const call = (fn: () => Promise<Response>) =>
  requestDbStorage.run(makeBaseStore(), fn) as Promise<Response>;

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

type Handler = (...args: unknown[]) => Promise<Response>;

async function putSoa(id: string, body: unknown) {
  const mod =
    (await import("@/app/api/v1/isms/soa/[id]/route")) as unknown as Record<
      string,
      Handler
    >;
  return call(() =>
    mod.PUT!(json("PUT", body), { params: Promise.resolve({ id }) }),
  );
}

async function bulkSoa(body: unknown) {
  const mod =
    (await import("@/app/api/v1/isms/soa/bulk/route")) as unknown as Record<
      string,
      Handler
    >;
  return call(() => mod.POST!(json("POST", body)));
}

async function soaRow(id: string) {
  const [row] = await suClient.unsafe<
    { applicability: string; applicability_justification: string | null }[]
  >(
    `SELECT applicability, applicability_justification
       FROM soa_entry WHERE id = '${id}'`,
  );
  return row!;
}

describe("OP-519 SoA exclusion reason and document names under grc_app", () => {
  beforeAll(async () => {
    await suClient.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO grc_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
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
      VALUES ('isms', 'ISMS', 'ISMS', 5), ('dms', 'DMS', 'DMS', 6)
      ON CONFLICT DO NOTHING`);

    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP519 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    const person = (key: string, name: string) =>
      one(`INSERT INTO "user" (email, name, password_hash)
           VALUES ('op519-${key}-${suffix}@test.dev', '${name}', 'x') RETURNING id`);
    adminId = await person("admin", "OP519 Admin");
    reviewerId = await person("reviewer", "Rita Reviewer");
    approverId = await person("approver", "Anton Approver");
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${adminId}', '${orgId}', 'admin'),
        ('${reviewerId}', '${orgId}', 'risk_manager'),
        ('${approverId}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${orgId}', 'isms', 'enabled', true),
        ('${orgId}', 'dms', 'enabled', true);`);

    catalogId = await one(`INSERT INTO catalog (name, catalog_type, source)
      VALUES ('OP519 catalog ${suffix}', 'control', 'test') RETURNING id`);
    controlCatalogId = await one(`INSERT INTO control_catalog (name, source)
      VALUES ('OP519 controls ${suffix}', 'test') RETURNING id`);
    for (const [key, code, name] of [
      ["backup", "T.8.13", "Information backup"],
      ["logging", "T.8.15", "Logging"],
      ["cloud", "T.5.23", "Cloud services"],
    ] as const) {
      const id = await one(`INSERT INTO control_catalog_entry
          (catalog_id, code, title_de, level)
        VALUES ('${controlCatalogId}', '${code}', '${name}', 1) RETURNING id`);
      await suClient.unsafe(`INSERT INTO catalog_entry (id, catalog_id, code, name)
        VALUES ('${id}', '${catalogId}', '${code}', '${name}')`);
      entries[key] = id;
      soa[key] = await one(`INSERT INTO soa_entry
          (org_id, catalog_entry_id, applicability, implementation)
        VALUES ('${orgId}', '${id}', 'applicable', 'not_implemented') RETURNING id`);
    }

    documentId = await one(`INSERT INTO document
        (org_id, title, category, status, current_version, owner_id,
         reviewer_id, approver_id)
      VALUES ('${orgId}', 'Access control policy', 'policy', 'draft', 1,
              '${adminId}', '${reviewerId}', '${approverId}') RETURNING id`);

    h.sessionUserId = adminId;
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await drainAfterCallbacks();
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "soa_entry",
        "document_version",
        "document",
        "work_item",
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
    if (catalogId) {
      await suClient.unsafe(
        `DELETE FROM catalog_entry WHERE catalog_id = '${catalogId}'`,
      );
      await suClient.unsafe(`DELETE FROM catalog WHERE id = '${catalogId}'`);
    }
    if (controlCatalogId) {
      await suClient.unsafe(
        `DELETE FROM control_catalog_entry WHERE catalog_id = '${controlCatalogId}'`,
      );
      await suClient.unsafe(
        `DELETE FROM control_catalog WHERE id = '${controlCatalogId}'`,
      );
    }
    for (const id of [adminId, reviewerId, approverId]) {
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("refuses an exclusion without a reason", async () => {
    const res = await putSoa(soa.backup!, { applicability: "not_applicable" });
    expect(res.status).toBe(422);
    expect((await res.json()).detailCode).toBe("soa_justification_required");

    const blank = await putSoa(soa.backup!, {
      applicability: "not_applicable",
      applicabilityJustification: "   ",
    });
    expect(blank.status).toBe(422);
    expect((await soaRow(soa.backup!)).applicability).toBe("applicable");
  });

  it("saves an exclusion with its reason, and keeps the reason required", async () => {
    const res = await putSoa(soa.backup!, {
      applicability: "not_applicable",
      applicabilityJustification: "No backups are operated in this scope.",
    });
    expect(res.status).toBe(200);
    expect(await soaRow(soa.backup!)).toEqual({
      applicability: "not_applicable",
      applicability_justification: "No backups are operated in this scope.",
    });

    // Clearing the reason of an excluded control is refused as well.
    const cleared = await putSoa(soa.backup!, {
      applicabilityJustification: "",
    });
    expect(cleared.status).toBe(422);

    // Other fields of an excluded control can still be changed.
    const notes = await putSoa(soa.backup!, {
      implementationNotes: "Reviewed in the annual SoA review.",
    });
    expect(notes.status).toBe(200);
  });

  it("refuses an exclusion without a reason per entry in the bulk update", async () => {
    const res = await bulkSoa({
      entries: [
        { catalogEntryId: entries.logging, applicability: "not_applicable" },
        {
          catalogEntryId: entries.cloud,
          applicability: "not_applicable",
          applicabilityJustification: "No cloud services are used.",
        },
      ],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()).data;
    expect(body.succeeded).toBe(1);
    expect(body.errors).toEqual([
      {
        catalogEntryId: entries.logging,
        error: "soa_justification_required",
      },
    ]);
    expect((await soaRow(soa.logging!)).applicability).toBe("applicable");
    expect((await soaRow(soa.cloud!)).applicability).toBe("not_applicable");
  });

  it("names the reviewer and the approver of a document", async () => {
    const mod =
      (await import("@/app/api/v1/documents/[id]/route")) as unknown as Record<
        string,
        Handler
      >;
    const res = await call(() =>
      mod.GET!(new Request("http://localhost/x"), {
        params: Promise.resolve({ id: documentId }),
      }),
    );
    expect(res.status).toBe(200);
    const doc = (await res.json()).data;
    expect(doc).toMatchObject({
      ownerName: "OP519 Admin",
      reviewerId,
      reviewerName: "Rita Reviewer",
      approverId,
      approverName: "Anton Approver",
    });
  });
});
