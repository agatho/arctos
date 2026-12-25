// [OP-509] Real route-chain test, under the runtime role grc_app, for the two
// records of a confirmed policy.
//
// THE DEFECTS. Confirming a policy through a distribution
// (POST /policies/my-pending/:distId/acknowledge) never wrote the document's
// own acknowledgment, so the document list and GET
// /documents/:id/acknowledgment-status reported 0 % while the distribution
// showed 3 of 4. The status route counted a person once per role; the list
// had a column for the figure and nothing filled it.
//
// WHAT THIS TEST PROVES: a confirmation through the distribution records the
// document acknowledgment for the distributed version; the list and the
// status route both count each person once and agree.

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
            name: "OP509 Reader",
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
  // [OP-511] Collect and run what a route schedules with after(): dropping
  // it can leave a reserved connection unreleased and hang the cleanup.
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
let reader = "";
let other = "";
let documentId = "";
let distributionId = "";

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

function as(userId: string, role: string) {
  h.sessionUserId = userId;
  h.currentOrgId = orgId;
  h.roles = [{ orgId, role }];
}

describe("OP-509 policy confirmation reaches the document under grc_app", () => {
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
      VALUES ('dms', 'DMS', 'DMS', 5) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP509 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u1] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op509-reader-${suffix}@test.dev', 'OP509 Reader', 'x') RETURNING id`,
    );
    reader = u1!.id;
    const [u2] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op509-other-${suffix}@test.dev', 'OP509 Other', 'x') RETURNING id`,
    );
    other = u2!.id;
    // The second person holds two roles: still one person to confirm.
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${reader}', '${orgId}', 'viewer'),
        ('${other}', '${orgId}', 'admin'),
        ('${other}', '${orgId}', 'auditor');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'dms', 'enabled', true);`);

    const [doc] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO document (org_id, title, category, status, current_version,
                             requires_acknowledgment, published_at)
       VALUES ('${orgId}', 'Information security policy', 'policy', 'published',
               1, true, now()) RETURNING id`,
    );
    documentId = doc!.id;
    const [dist] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO policy_distribution (org_id, document_id, document_version,
                                        title, deadline, status)
       VALUES ('${orgId}', '${documentId}', 1, 'Policy 2026',
               now() + interval '14 days', 'active') RETURNING id`,
    );
    distributionId = dist!.id;
    await suClient.unsafe(`
      INSERT INTO policy_acknowledgment (org_id, distribution_id, user_id) VALUES
        ('${orgId}', '${distributionId}', '${reader}'),
        ('${orgId}', '${distributionId}', '${other}');`);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "acknowledgment",
        "policy_acknowledgment",
        "policy_distribution",
        "document",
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
    for (const id of [reader, other].filter(Boolean)) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("records the document acknowledgment and reports one person in two", async () => {
    as(reader, "viewer");
    const { POST: ACK } =
      await import("@/app/api/v1/policies/my-pending/[distId]/acknowledge/route");
    const acked = (await requestDbStorage.run(makeBaseStore(), () =>
      ACK(
        new Request(
          `http://localhost/api/v1/policies/my-pending/${distributionId}/acknowledge`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ readDurationSeconds: 30 }),
          },
        ),
        { params: Promise.resolve({ distId: distributionId }) },
      ),
    )) as Response;
    expect(acked.status, await acked.clone().text()).toBe(200);

    const [row] = await suClient.unsafe<{ version_acknowledged: number }[]>(
      `SELECT version_acknowledged FROM acknowledgment
        WHERE document_id = '${documentId}' AND user_id = '${reader}'`,
    );
    expect(row?.version_acknowledged).toBe(1);

    as(other, "admin");
    const { GET: STATUS } =
      await import("@/app/api/v1/documents/[id]/acknowledgment-status/route");
    const status = (await requestDbStorage.run(makeBaseStore(), () =>
      STATUS(
        new Request(
          `http://localhost/api/v1/documents/${documentId}/acknowledgment-status`,
        ),
        { params: Promise.resolve({ id: documentId }) },
      ),
    )) as Response;
    const statusBody = (await status.json()) as {
      data: {
        totalMembers: number;
        acknowledgedCount: number;
        complianceRate: number;
      };
    };
    expect(status.status, JSON.stringify(statusBody)).toBe(200);
    expect(statusBody.data).toMatchObject({
      totalMembers: 2,
      acknowledgedCount: 1,
      complianceRate: 50,
    });

    const { GET: LIST } = await import("@/app/api/v1/documents/route");
    const list = (await requestDbStorage.run(makeBaseStore(), () =>
      LIST(new Request("http://localhost/api/v1/documents?limit=10")),
    )) as Response;
    const listBody = (await list.json()) as {
      data: Array<{ id: string; acknowledgmentPct: number | null }>;
    };
    expect(list.status, JSON.stringify(listBody)).toBe(200);
    expect(
      listBody.data.find((d) => d.id === documentId)?.acknowledgmentPct,
    ).toBe(50);
  });

  // Migration 0523 carries over confirmations given through a distribution
  // before this change, and running it again changes nothing.
  it("backfills earlier distribution confirmations once", async () => {
    await suClient.unsafe(`
      UPDATE policy_acknowledgment
         SET status = 'acknowledged', acknowledged_at = now()
       WHERE distribution_id = '${distributionId}' AND user_id = '${other}'`);
    const migration = readFileSync(
      path.resolve(
        __dirname,
        "../../../../../packages/db/drizzle/0523_op509_policy_ack_to_document_ack.sql",
      ),
      "utf8",
    );
    await suClient.unsafe(migration);
    await suClient.unsafe(migration);
    const rows = await suClient.unsafe<
      { user_id: string; version_acknowledged: number }[]
    >(
      `SELECT user_id, version_acknowledged FROM acknowledgment
        WHERE document_id = '${documentId}' ORDER BY user_id`,
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.version_acknowledged === 1)).toBe(true);
  });
});
