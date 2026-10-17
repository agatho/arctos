import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  createTestDb,
  createAppDb,
  setRlsContext,
  clearRlsContext,
  requireRow,
} from "../helpers";

/**
 * OP-274: the ledger is org-scoped, and rows with no org (registration mail)
 * are invisible to every tenant. Both halves are asserted here, because the
 * second one is the whole reason the column is nullable.
 */
describe("RLS email_delivery isolation", () => {
  let adminDb: ReturnType<typeof createTestDb>;
  let appDb: ReturnType<typeof createAppDb>;
  let orgAId: string;
  let orgBId: string;
  let userAId: string;
  let userBId: string;
  const suffix = Date.now();

  beforeAll(async () => {
    adminDb = createTestDb();

    // Ensure the app role exists so createAppDb() below can authenticate.
    // Other RLS suites create it defensively too, and this file may run
    // standalone rather than as part of the whole suite.
    await adminDb.client.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO grc_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
    `);

    appDb = createAppDb();

    // org_code is varchar(10) — the full millisecond suffix does not fit, so
    // only its last 7 digits are used (still unique enough for a test run).
    const shortSuffix = String(suffix).slice(-7);
    const orgA = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO organization (name, org_code)
        VALUES (${"Meridian Holdings GmbH " + suffix}, ${"MER" + shortSuffix})
        RETURNING id`,
      "orgA",
    );
    const orgB = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO organization (name, org_code)
        VALUES (${"Arctis Logistik GmbH " + suffix}, ${"ARC" + shortSuffix})
        RETURNING id`,
      "orgB",
    );
    orgAId = orgA.id;
    orgBId = orgB.id;

    // setRlsContext() also stamps app.current_user_id, and audit_log.user_id
    // carries a FK to "user" — so the RLS context needs a real user row, not
    // just any UUID, or the audit trigger on the fixture insert would fail.
    const userA = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO "user" (email, name, password_hash)
        VALUES (${"email-delivery-a-" + suffix + "@example.com"}, 'Delivery Test User A', 'x')
        RETURNING id`,
      "userA",
    );
    const userB = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO "user" (email, name, password_hash)
        VALUES (${"email-delivery-b-" + suffix + "@example.com"}, 'Delivery Test User B', 'x')
        RETURNING id`,
      "userB",
    );
    userAId = userA.id;
    userBId = userB.id;

    await adminDb.client`
      INSERT INTO email_delivery (org_id, to_address, template_key, idempotency_key)
      VALUES (${orgAId}, ${"a@example.com"}, ${"task_reminder"}, ${"k-a-" + suffix})`;
    await adminDb.client`
      INSERT INTO email_delivery (org_id, to_address, template_key, idempotency_key)
      VALUES (${null}, ${"nobody@example.com"}, ${"task_reminder"}, ${"k-null-" + suffix})`;
  });

  afterAll(async () => {
    // session_replication_role='replica' disables the audit trigger and the
    // FK-enforcement triggers for the duration of cleanup, so the delete
    // order below does not have to satisfy audit_log's FKs to organization
    // and "user" — the same pattern used in audit-checklist-isolation.test.ts.
    await adminDb.client.unsafe(`SET session_replication_role = 'replica'`);
    await adminDb.client.unsafe(`
      DELETE FROM email_delivery WHERE idempotency_key LIKE 'k-%-${suffix}';
      DELETE FROM audit_log WHERE user_id IN ('${userAId}', '${userBId}');
      DELETE FROM "user" WHERE id IN ('${userAId}', '${userBId}');
      DELETE FROM organization WHERE id IN ('${orgAId}', '${orgBId}');
    `);
    await adminDb.client.unsafe(`SET session_replication_role = 'origin'`);
    await adminDb.client.end();
    await appDb.client.end();
  });

  it("org B cannot see org A's deliveries", async () => {
    await setRlsContext(appDb.client, orgBId, userBId);
    const rows = await appDb.client`
      SELECT id FROM email_delivery WHERE idempotency_key = ${"k-a-" + suffix}`;
    expect(rows).toHaveLength(0);
    await clearRlsContext(appDb.client);
  });

  it("org A sees its own delivery", async () => {
    await setRlsContext(appDb.client, orgAId, userAId);
    const rows = await appDb.client`
      SELECT id FROM email_delivery WHERE idempotency_key = ${"k-a-" + suffix}`;
    expect(rows).toHaveLength(1);
    await clearRlsContext(appDb.client);
  });

  it("an org-less delivery is invisible to every tenant", async () => {
    for (const [org, user] of [
      [orgAId, userAId],
      [orgBId, userBId],
    ] as const) {
      await setRlsContext(appDb.client, org, user);
      const rows = await appDb.client`
        SELECT id FROM email_delivery WHERE idempotency_key = ${"k-null-" + suffix}`;
      expect(rows).toHaveLength(0);
      await clearRlsContext(appDb.client);
    }
  });
});
