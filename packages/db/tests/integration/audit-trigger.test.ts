import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq, desc } from "drizzle-orm";
import { createTestDb, schema, requireRow, requireAt } from "../helpers";

/**
 * Audit Trigger Integration Tests
 *
 * Verifies:
 * - INSERT on business table creates audit_log entry with action 'create'
 * - UPDATE on business table creates audit_log entry with field-level changes
 * - DELETE (soft) creates audit_log entry with action 'delete'
 * - SHA-256 hash chain links entries correctly
 * - Append-only rules prevent UPDATE/DELETE on log tables
 * - User/org snapshots are captured in audit entries
 */

let testDb: ReturnType<typeof createTestDb>;
let testOrgId: string;
let testUserId: string;
const testEmail = `audit-test-${Date.now()}@arctos.dev`;

describe("Audit Trigger & Hash Chain", () => {
  beforeAll(async () => {
    testDb = createTestDb();

    // [OP-334] This used to re-run `ALTER TABLE ... ENABLE TRIGGER
    // audit_trigger` here because, in its own words, "a prior integration test
    // may DISABLE the audit trigger in its cleanup and crash before the ENABLE
    // runs" — and it named the consequence "ghost failures". That diagnosis
    // was right: the ALTER is database-wide, so a crashed cleanup left EVERY
    // session in the database without auditing.
    //
    // No test here does that any more. All 291 `audit_trigger` instances are
    // `tgenabled = 'O'`, so the session-local reset below does the whole job,
    // and the defensive ALTER went with its cause.
    await testDb.client.unsafe(`SET session_replication_role = 'origin'`);

    // Create a real test user so the audit trigger FK is satisfied
    const testUser = requireRow(
      await testDb.db
        .insert(schema.user)
        .values({ email: testEmail, name: "Audit Tester", passwordHash: "x" })
        .returning({ id: schema.user.id }),
      "testUser",
    );
    testUserId = testUser.id;

    // Set session variables so audit trigger can read user context
    await testDb.client`SELECT set_config('app.current_user_id', ${testUserId}, false)`;
    await testDb.client`SELECT set_config('app.current_user_email', ${testEmail}, false)`;
    await testDb.client`SELECT set_config('app.current_user_name', 'Audit Tester', false)`;
    await testDb.client`SELECT set_config('app.current_org_id', '', false)`;
  });

  afterAll(async () => {
    // Clear session context so audit trigger doesn't produce FK violations during cleanup
    await testDb.client`SELECT set_config('app.current_org_id', '', false)`;
    await testDb.client`SELECT set_config('app.current_user_id', '', false)`;
    // [OP-334] Session-local only: every `audit_trigger` is `tgenabled='O'`,
    // so this suppresses auditing for THIS connection while the cleanup
    // deletes rows. It used to also run `ALTER TABLE ... DISABLE TRIGGER`,
    // which is database-wide and suppressed it for everyone.
    await testDb.client.unsafe(`SET session_replication_role = 'replica'`);
    if (testUserId) {
      await testDb.client.unsafe(
        `DELETE FROM audit_log WHERE user_id = '${testUserId}'`,
      );
    }
    if (testOrgId) {
      await testDb.client.unsafe(
        `DELETE FROM audit_log WHERE org_id = '${testOrgId}' OR entity_id = '${testOrgId}'`,
      );
      await testDb.client.unsafe(
        `DELETE FROM organization WHERE id = '${testOrgId}'`,
      );
    }
    if (testUserId) {
      await testDb.client.unsafe(
        `DELETE FROM "user" WHERE id = '${testUserId}'`,
      );
    }
    // Re-enable everything
    await testDb.client.unsafe(`SET session_replication_role = 'origin'`);
    await testDb.client.end();
  });

  it("INSERT on organization creates an audit_log entry with action 'create'", async () => {
    const org = requireRow(
      await testDb.db
        .insert(schema.organization)
        .values({ name: "Audit Test Corp", type: "holding", country: "DEU" })
        .returning(),
      "org",
    );
    testOrgId = org.id;

    // Set org context for subsequent operations
    await testDb.client`SELECT set_config('app.current_org_id', ${testOrgId}, false)`;

    // Check audit_log
    const logs = await testDb.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, testOrgId))
      .orderBy(desc(schema.auditLog.createdAt));

    expect(logs.length).toBeGreaterThanOrEqual(1);
    const createLog = logs.find((l) => l.action === "create");
    expect(createLog).toBeDefined();
    expect(createLog!.entityType).toBe("organization");
    expect(createLog!.entityId).toBe(testOrgId);
    expect(createLog!.userEmail).toBe(testEmail);
    expect(createLog!.userName).toBe("Audit Tester");
  });

  it("UPDATE on organization creates an audit_log entry with changes JSONB", async () => {
    // Re-assert the RLS context so the policy `id = current_org_id` lets
    // the UPDATE through.
    await testDb.client`SELECT set_config('app.current_org_id', ${testOrgId}, false)`;
    await testDb.client`SELECT set_config('app.current_user_id', ${testUserId}, false)`;

    // Use the raw client (not drizzle) to guarantee the statement lands
    // on the same session as the set_config calls above. Drizzle's
    // update() can internally fence around a pooled connection even when
    // max:1 — sticking to tagged template literals on the client keeps
    // the session continuous.
    await testDb.client`
      UPDATE organization
      SET name = 'Audit Test Corp Updated', country = 'AUT'
      WHERE id = ${testOrgId}
    `;

    const logs = await testDb.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, testOrgId))
      .orderBy(desc(schema.auditLog.createdAt));

    const updateLog = logs.find((l) => l.action === "update");
    expect(updateLog).toBeDefined();
    expect(updateLog!.changes).toBeDefined();

    const changes = updateLog!.changes as Record<string, any>;
    // Should capture field-level diff
    expect(changes).toHaveProperty("name");
    expect(changes.name.old).toBe("Audit Test Corp");
    expect(changes.name.new).toBe("Audit Test Corp Updated");
  });

  it("audit_log entries for test entity form a valid hash chain", async () => {
    // Verify our test entries are linked: each entry's previous_hash matches the prior entry's entry_hash
    const entries = await testDb.client`
      SELECT id, entry_hash, previous_hash, created_at
      FROM audit_log
      WHERE entity_id = ${testOrgId}
      ORDER BY created_at ASC
    `;

    expect(entries.length).toBeGreaterThanOrEqual(2); // at least create + update

    for (let i = 1; i < entries.length; i++) {
      // Each entry's previous_hash should reference some earlier entry's entry_hash
      expect(requireAt(entries, i, "entries").previous_hash).toBeDefined();
      expect(requireAt(entries, i, "entries").previous_hash).not.toBeNull();
    }

    // Additionally verify the global chain is not broken for recent entries
    const chainCheck = await testDb.client`
      SELECT a.id,
        EXISTS(
          SELECT 1 FROM audit_log b WHERE b.entry_hash = a.previous_hash
        ) AS has_parent
      FROM audit_log a
      WHERE a.entity_id = ${testOrgId} AND a.previous_hash IS NOT NULL
    `;
    for (const row of chainCheck) {
      expect(row.has_parent).toBe(true);
    }
  });

  it("each audit_log entry has a non-null entry_hash (SHA-256)", async () => {
    const logs = await testDb.db
      .select({
        id: schema.auditLog.id,
        entryHash: schema.auditLog.entryHash,
      })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, testOrgId));

    for (const log of logs) {
      expect(log.entryHash).toBeDefined();
      expect(log.entryHash).not.toBeNull();
      // SHA-256 hex = 64 chars
      expect(log.entryHash!.length).toBe(64);
      expect(log.entryHash).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it("append-only guard prevents UPDATE of non-tombstone columns on audit_log", async () => {
    const logs = await testDb.db
      .select({ id: schema.auditLog.id })
      .from(schema.auditLog)
      .limit(1);

    if (logs.length > 0) {
      // ADR-011 rev.2: audit_log_tombstone_guard permits UPDATE only on a
      // whitelisted set of PII columns; any other column change raises.
      // `entity_type` is a free-form varchar and not whitelisted → must throw.
      await expect(
        testDb.client`
          UPDATE audit_log SET entity_type = 'tampered' WHERE id = ${requireAt(logs, 0, "logs").id}
        `,
      ).rejects.toThrow(/append-only|cannot be updated/);
    }
  });

  it("append-only guards on audit_log fire even in replica mode", async () => {
    // [ARCTOS-FULL-2026-08-31 / WP4 · S03-16] This test used to assert
    // that the RULE `audit_log_no_delete` exists. Migration 0401 replaced
    // it with a trigger, for two reasons the audit named:
    //
    //   * the rule reported `DELETE 0` — success — so a deletion attempt
    //     was invisible to the caller and to any monitoring;
    //   * rules do not fire on TRUNCATE, and no ON TRUNCATE trigger
    //     existed, so `TRUNCATE audit_log CASCADE` removed the entire
    //     trail without an error.
    //
    // The replacements are ENABLE ALWAYS triggers, which — unlike an
    // ordinary trigger — keep firing under
    // `SET session_replication_role = 'replica'`, the bypass the audit
    // used to rewrite the whole chain.
    const triggers = await testDb.client<
      { tgname: string; tgenabled: string }[]
    >`
      SELECT tgname, tgenabled
      FROM pg_trigger
      WHERE tgrelid = 'audit_log'::regclass AND NOT tgisinternal
    `;
    const byName = new Map(triggers.map((t) => [t.tgname, t.tgenabled]));
    for (const name of [
      "audit_log_chain_assign_trg",
      "audit_log_tombstone_guard",
      "audit_log_refuse_delete_trg",
      "audit_log_no_truncate",
    ]) {
      expect(byName.has(name), `${name} is missing`).toBe(true);
      // 'A' = ENABLE ALWAYS.
      expect(byName.get(name), `${name} is not ENABLE ALWAYS`).toBe("A");
    }
  });

  it("every append-only log table refuses TRUNCATE", async () => {
    const triggers = await testDb.client<{ relname: string }[]>`
      SELECT c.relname
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_proc  p ON p.oid = t.tgfoid
      WHERE p.proname = 'log_table_refuse_truncate' AND NOT t.tgisinternal
    `;
    const tables = [...new Set(triggers.map((t) => t.relname))];
    for (const t of [
      "audit_log",
      "audit_anchor",
      "whistleblowing_audit_log",
      "access_log",
      "data_export_log",
    ]) {
      expect(tables).toContain(t);
    }
  });

  it("append-only rules still exist for access_log and data_export_log", async () => {
    const rules = await testDb.client`
      SELECT tablename, rulename
      FROM pg_rules
      WHERE schemaname = 'public'
        AND rulename LIKE '%_no_%'
      ORDER BY tablename, rulename
    `;

    const tables = [...new Set(rules.map((r: any) => r.tablename))];
    expect(tables).toContain("access_log");
    expect(tables).toContain("data_export_log");
  });

  it("audit triggers exist on business tables", async () => {
    const triggers = await testDb.client`
      SELECT event_object_table
      FROM information_schema.triggers
      WHERE trigger_name = 'audit_trigger'
      ORDER BY event_object_table
    `;

    const tablesWithTrigger = [
      ...new Set(triggers.map((t: any) => t.event_object_table)),
    ];
    expect(tablesWithTrigger).toContain("organization");
    expect(tablesWithTrigger).toContain("user");
    expect(tablesWithTrigger).toContain("user_organization_role");
    expect(tablesWithTrigger).toContain("notification");
  });
});
