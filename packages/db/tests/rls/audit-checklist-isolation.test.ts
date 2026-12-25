import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  createTestDb,
  createAppDb,
  setRlsContext,
  clearRlsContext,
  requireRow,
} from "../helpers";

/**
 * RLS Cross-Tenant Isolation — Audit-Checklist-Item (incl. method_entries jsonb).
 *
 * Overnight session task 5. Verifies that:
 *   • Org B does not see Org A's audit_checklist entries
 *   • Org B does not see Org A's audit_checklist_item entries (incl.
 *     method_entries jsonb)
 *   • The GIN index query `@> '[{"method":"interview"}]'` respects RLS
 *
 * The jsonb field method_entries (migration 0292) potentially contains
 * sensitive details (interviewees, system names, sample IDs).
 */

let adminDb: ReturnType<typeof createTestDb>;
let appDb: ReturnType<typeof createAppDb>;
let orgAId: string;
let orgBId: string;
let userAId: string;
let userBId: string;
let auditAId: string;
let checklistAId: string;
let itemAId: string;
const suffix = Date.now();

describe("RLS Audit-Checklist-Item Isolation (method_entries jsonb)", () => {
  beforeAll(async () => {
    adminDb = createTestDb();

    await adminDb.client.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO grc_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
      -- [ARCTOS-FULL-2026-08-31 / WP2 · S01-04, S01-08] The blanket GRANT
      -- above also covers the Auth.js token tables (deny-all since migration
      -- 0392) and the materialized views (no security_invoker possible,
      -- migration 0393). Without this REVOKE it lifts exactly the controls
      -- that tenant-isolation-systemtest.test.ts checks — a test running
      -- later would then find them open.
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

    appDb = createAppDb();

    // Zwei Test-Orgs + User
    const orgA = requireRow(
      await adminDb.client<{ id: string }[]>`
      INSERT INTO organization (name, type, country)
      VALUES (${"RLS Audit Org A " + suffix}, 'subsidiary', 'DEU')
      RETURNING id
    `,
      "orgA",
    );
    const orgB = requireRow(
      await adminDb.client<{ id: string }[]>`
      INSERT INTO organization (name, type, country)
      VALUES (${"RLS Audit Org B " + suffix}, 'subsidiary', 'AUT')
      RETURNING id
    `,
      "orgB",
    );
    orgAId = orgA.id;
    orgBId = orgB.id;

    const uA = requireRow(
      await adminDb.client<{ id: string }[]>`
      INSERT INTO "user" (email, name, password_hash)
      VALUES (${"rls-audit-a-" + suffix + "@test.dev"}, 'Audit User A', 'x')
      RETURNING id
    `,
      "uA",
    );
    const uB = requireRow(
      await adminDb.client<{ id: string }[]>`
      INSERT INTO "user" (email, name, password_hash)
      VALUES (${"rls-audit-b-" + suffix + "@test.dev"}, 'Audit User B', 'x')
      RETURNING id
    `,
      "uB",
    );
    userAId = uA.id;
    userBId = uB.id;

    await adminDb.client`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES (${userAId}, ${orgAId}, 'auditor'),
             (${userBId}, ${orgBId}, 'auditor')
    `;

    // Audit for Org A
    const audit = requireRow(
      await adminDb.client<{ id: string }[]>`
      INSERT INTO audit (org_id, title, audit_type, status)
      VALUES (${orgAId}, ${"RLS Audit " + suffix}, 'internal', 'fieldwork')
      RETURNING id
    `,
      "audit",
    );
    auditAId = audit.id;

    // Checklist for Org A
    const cl = requireRow(
      await adminDb.client<{ id: string }[]>`
      INSERT INTO audit_checklist (org_id, audit_id, name, source_type)
      VALUES (${orgAId}, ${auditAId}, ${"RLS Checklist " + suffix}, 'custom')
      RETURNING id
    `,
      "cl",
    );
    checklistAId = cl.id;

    // Checklist item for Org A with method_entries (sensitive details)
    const methodEntriesJson = JSON.stringify([
      {
        id: "entry-rls-1",
        method: "interview",
        interviewee: "Geheim McVertraulich",
        intervieweeRole: "CISO",
      },
      {
        id: "entry-rls-2",
        method: "sampling",
        populationSize: 100,
        sampleSize: 10,
        sampleIds: ["SECRET-001", "SECRET-002"],
      },
    ]);
    const item = requireRow(
      await adminDb.client<{ id: string }[]>`
      INSERT INTO audit_checklist_item (
        org_id, checklist_id, question, result, method_entries
      )
      VALUES (
        ${orgAId},
        ${checklistAId},
        'RLS-Test: vertrauliche Item-Frage',
        'major_nonconformity',
        ${methodEntriesJson}::jsonb
      )
      RETURNING id
    `,
      "item",
    );
    itemAId = item.id;
  });

  afterAll(async () => {
    await adminDb.client.unsafe(`SET session_replication_role = 'replica'`);
    await adminDb.client.unsafe(`
      DELETE FROM audit_checklist_item WHERE org_id IN ('${orgAId}', '${orgBId}');
      DELETE FROM audit_checklist WHERE org_id IN ('${orgAId}', '${orgBId}');
      DELETE FROM audit WHERE org_id IN ('${orgAId}', '${orgBId}');
      DELETE FROM user_organization_role WHERE org_id IN ('${orgAId}', '${orgBId}');
      DELETE FROM audit_log WHERE user_id IN ('${userAId}', '${userBId}');
      DELETE FROM "user" WHERE id IN ('${userAId}', '${userBId}');
      DELETE FROM organization WHERE id IN ('${orgAId}', '${orgBId}');
    `);
    await adminDb.client.unsafe(`SET session_replication_role = 'origin'`);
    await appDb.client.end();
    await adminDb.client.end();
  });

  it("Org A sees its own audit_checklist_item with method_entries", async () => {
    await setRlsContext(appDb.client, orgAId, userAId);
    const rows = await appDb.client<{ id: string }[]>`
      SELECT id FROM audit_checklist_item WHERE id = ${itemAId}
    `;
    await clearRlsContext(appDb.client);
    expect(rows.length).toBe(1);
  });

  it("Org B does NOT see Org A's audit_checklist_item", async () => {
    await setRlsContext(appDb.client, orgBId, userBId);
    const rows = await appDb.client<{ id: string }[]>`
      SELECT id FROM audit_checklist_item WHERE id = ${itemAId}
    `;
    await clearRlsContext(appDb.client);
    expect(rows.length).toBe(0);
  });

  it("Org B does NOT see Org A's audit_checklist via audit_id", async () => {
    await setRlsContext(appDb.client, orgBId, userBId);
    const rows = await appDb.client<{ id: string }[]>`
      SELECT id FROM audit_checklist WHERE id = ${checklistAId}
    `;
    await clearRlsContext(appDb.client);
    expect(rows.length).toBe(0);
  });

  it("method_entries jsonb GIN query respects RLS", async () => {
    // Org B must find nothing, even when it searches for the jsonb
    // predicate that would actually match Org A's data.
    await setRlsContext(appDb.client, orgBId, userBId);
    const rows = await appDb.client<{ id: string }[]>`
      SELECT id
      FROM audit_checklist_item
      WHERE method_entries @> '[{"method":"interview"}]'::jsonb
    `;
    await clearRlsContext(appDb.client);
    // If further audit_checklist_items with interview entries exist in the
    // test DB, they belong either to Org B or to a third tenant — the item
    // from setup MUST be absent.
    expect(rows.map((r) => r.id)).not.toContain(itemAId);
  });

  it("sensitive detail values from method_entries do not leak to Org B", async () => {
    await setRlsContext(appDb.client, orgBId, userBId);
    const rows = await appDb.client<{ entries: unknown }[]>`
      SELECT method_entries AS entries
      FROM audit_checklist_item
      WHERE org_id = ${orgAId}
    `;
    await clearRlsContext(appDb.client);
    // Whatever RLS returns — there must be no row with Org A's data.
    expect(rows.length).toBe(0);
  });
});
