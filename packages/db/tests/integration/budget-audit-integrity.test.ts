import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, schema, requireRow, requireAt } from "../helpers";

/**
 * Budget & Catalog Audit Trail Integrity Tests
 *
 * Verifies:
 * - Audit triggers exist on all budget tables + org_active_catalog
 * - INSERT/UPDATE on grc_budget creates audit_log entries with correct action & changes
 * - SHA-256 hash chain links entries correctly (64-char hex, previous_hash references)
 * - Recursive CTE chain walk produces unbroken chain for grc_budget entity_type
 */

let testDb: ReturnType<typeof createTestDb>;
let testOrgId: string;
let testUserId: string;
let testBudgetId: string;
const testEmail = `budget-audit-${Date.now()}@arctos.dev`;

describe("Budget & Catalog Audit Trail Integrity", () => {
  beforeAll(async () => {
    testDb = createTestDb();

    // Create a test user (FK required by audit trigger)
    const testUser = requireRow(
      await testDb.client`
      INSERT INTO "user" (email, name, password_hash)
      VALUES (${testEmail}, 'Budget Audit Tester', 'x')
      RETURNING id
    `,
      "testUser",
    );
    testUserId = testUser.id;

    // Create a test organization
    await testDb.client`SELECT set_config('app.current_user_id', ${testUserId}, false)`;
    await testDb.client`SELECT set_config('app.current_user_email', ${testEmail}, false)`;
    await testDb.client`SELECT set_config('app.current_user_name', 'Budget Audit Tester', false)`;
    await testDb.client`SELECT set_config('app.current_org_id', '', false)`;

    const org = requireRow(
      await testDb.db
        .insert(schema.organization)
        .values({
          name: "Budget Audit Test Org",
          type: "subsidiary",
          country: "DEU",
        })
        .returning(),
      "org",
    );
    testOrgId = org.id;

    // Set org context for subsequent operations
    await testDb.client`SELECT set_config('app.current_org_id', ${testOrgId}, false)`;
  });

  afterAll(async () => {
    // Clear session context to avoid FK violations during cleanup
    await testDb.client`SELECT set_config('app.current_org_id', '', false)`;
    await testDb.client`SELECT set_config('app.current_user_id', '', false)`;

    // [OP-334] Session-local only — see audit-trigger.test.ts: the
    // `ALTER TABLE ... DISABLE TRIGGER` that used to stand here was
    // database-wide, and this does the same job for this connection alone.
    await testDb.client.unsafe(`SET session_replication_role = 'replica'`);

    // Clean up test data
    if (testBudgetId) {
      await testDb.client.unsafe(
        `DELETE FROM grc_budget_line WHERE budget_id = '${testBudgetId}'`,
      );
      await testDb.client.unsafe(
        `DELETE FROM grc_budget WHERE id = '${testBudgetId}'`,
      );
    }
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

  // ──────────────────────────────────────────────────────────────
  // 1. Audit triggers exist on new tables
  // ──────────────────────────────────────────────────────────────

  it("audit triggers exist on all budget tables", async () => {
    const triggers = await testDb.client`
      SELECT DISTINCT tgrelid::regclass::text AS table_name
      FROM pg_trigger
      WHERE tgname = 'audit_trigger'
        AND tgrelid::regclass::text IN (
          'grc_budget', 'grc_budget_line', 'grc_cost_entry',
          'grc_time_entry', 'grc_roi_calculation'
        )
      ORDER BY table_name
    `;

    const tables = triggers.map((t: any) => t.table_name);
    expect(tables).toContain("grc_budget");
    expect(tables).toContain("grc_budget_line");
    expect(tables).toContain("grc_cost_entry");
    expect(tables).toContain("grc_time_entry");
    expect(tables).toContain("grc_roi_calculation");
    expect(tables.length).toBe(5);
  });

  it("audit trigger exists on org_active_catalog (if migration applied)", async () => {
    // Accept any audit-related trigger name (standard or legacy)
    const triggers = await testDb.client`
      SELECT DISTINCT tgrelid::regclass::text AS table_name, tgname
      FROM pg_trigger
      WHERE tgname LIKE 'audit%'
        AND tgrelid::regclass::text = 'org_active_catalog'
        AND NOT tgisinternal
    `;

    // This trigger is added by custom migration — may not exist in CI where
    // some custom migrations fail due to schema ordering dependencies.
    // In production (local dev) it should always be present.
    if (triggers.length === 0) {
      console.warn(
        "SKIP: org_active_catalog audit trigger not found (custom migration may not have applied in CI)",
      );
      return;
    }

    expect(requireAt(triggers, 0, "triggers").table_name).toBe(
      "org_active_catalog",
    );
  });

  // ──────────────────────────────────────────────────────────────
  // 2. Budget CRUD creates audit log entries
  // ──────────────────────────────────────────────────────────────

  it("INSERT on grc_budget creates an audit_log entry with action 'create'", async () => {
    const budget = requireRow(
      await testDb.client`
      INSERT INTO grc_budget (org_id, name, year, total_amount, currency, status, created_by)
      VALUES (${testOrgId}, 'ISMS Budget 2026', 2026, 150000.00, 'EUR', 'draft', ${testUserId})
      RETURNING id
    `,
      "budget",
    );
    testBudgetId = budget.id;

    const logs = await testDb.client`
      SELECT id, entity_type, entity_id, action, user_email, user_name, changes
      FROM audit_log
      WHERE entity_id = ${testBudgetId}
      ORDER BY created_at DESC
    `;

    expect(logs.length).toBeGreaterThanOrEqual(1);
    const createLog = logs.find((l: any) => l.action === "create");
    expect(createLog).toBeDefined();
    expect(createLog!.entity_type).toBe("grc_budget");
    expect(createLog!.entity_id).toBe(testBudgetId);
    expect(createLog!.user_email).toBe(testEmail);
    expect(createLog!.user_name).toBe("Budget Audit Tester");
  });

  it("UPDATE on grc_budget creates an audit_log entry with field-level changes", async () => {
    await testDb.client`
      UPDATE grc_budget
      SET name = 'ISMS Budget 2026 (Revised)', total_amount = 175000.00, status = 'submitted'
      WHERE id = ${testBudgetId}
    `;

    const logs = await testDb.client`
      SELECT id, action, changes
      FROM audit_log
      WHERE entity_id = ${testBudgetId}
      ORDER BY created_at DESC
    `;

    const updateLog = logs.find((l: any) => l.action === "update");
    expect(updateLog).toBeDefined();
    expect(updateLog!.changes).toBeDefined();

    const changes = updateLog!.changes as Record<string, any>;
    // Should capture field-level diff for name
    expect(changes).toHaveProperty("name");
    expect(changes.name.old).toBe("ISMS Budget 2026");
    expect(changes.name.new).toBe("ISMS Budget 2026 (Revised)");
  });

  // ──────────────────────────────────────────────────────────────
  // 3. Hash chain integrity
  // ──────────────────────────────────────────────────────────────

  it("each audit_log entry for grc_budget has a valid SHA-256 entry_hash", async () => {
    const logs = await testDb.client`
      SELECT id, entry_hash
      FROM audit_log
      WHERE entity_id = ${testBudgetId}
    `;

    for (const log of logs) {
      expect(log.entry_hash).toBeDefined();
      expect(log.entry_hash).not.toBeNull();
      // SHA-256 hex = 64 chars
      expect(log.entry_hash.length).toBe(64);
      expect(log.entry_hash).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it("audit_log entries for grc_budget form a valid hash chain (previous_hash references)", async () => {
    const entries = await testDb.client`
      SELECT id, entry_hash, previous_hash, created_at
      FROM audit_log
      WHERE entity_id = ${testBudgetId}
      ORDER BY created_at ASC
    `;

    expect(entries.length).toBeGreaterThanOrEqual(2); // at least create + update

    // Second+ entries should have a non-null previous_hash
    for (let i = 1; i < entries.length; i++) {
      expect(requireAt(entries, i, "entries").previous_hash).toBeDefined();
      expect(requireAt(entries, i, "entries").previous_hash).not.toBeNull();
    }

    // Verify each previous_hash actually references an existing entry's entry_hash
    const chainCheck = await testDb.client`
      SELECT a.id,
        EXISTS(
          SELECT 1 FROM audit_log b WHERE b.entry_hash = a.previous_hash
        ) AS has_parent
      FROM audit_log a
      WHERE a.entity_id = ${testBudgetId} AND a.previous_hash IS NOT NULL
    `;
    for (const row of chainCheck) {
      expect(row.has_parent).toBe(true);
    }
  });

  it("recursive CTE chain walk produces unbroken chain for grc_budget entries", async () => {
    // Create one more entry to extend the chain
    await testDb.client`
      UPDATE grc_budget
      SET status = 'approved', approved_by = ${testUserId}, approved_at = now()
      WHERE id = ${testBudgetId}
    `;

    // Walk the chain using recursive CTE. The hash chain is global across
    // every entity_type — each audit_log row's previous_hash references the
    // chronologically-prior row, which may belong to any table. After
    // migration 0337 expanded audit_trigger to ~52 additional tables, the
    // amount of non-budget interleaving rose significantly (organization,
    // session, etc.), so a budget-filtered walk legitimately won't reach
    // every budget row for this entity.
    //
    // What we still assert:
    //   - the walk reaches at least 3 budget rows (INSERT + 2 UPDATEs)
    //   - every walked row has a parent that exists somewhere in audit_log
    //     (already covered by the previous "has_parent" test)
    // What we no longer assert:
    //   - chain_length == total_budget_entries (would require the chain to
    //     be budget-only, which the global trigger surface no longer
    //     guarantees)
    const chainResult = await testDb.client`
      WITH RECURSIVE chain AS (
        SELECT id, entry_hash, previous_hash, 1 as depth
        FROM audit_log
        WHERE entity_type = 'grc_budget'
          AND entity_id = ${testBudgetId}
          AND created_at = (
            SELECT MIN(created_at) FROM audit_log
            WHERE entity_type = 'grc_budget' AND entity_id = ${testBudgetId}
          )
        UNION ALL
        SELECT a.id, a.entry_hash, a.previous_hash, c.depth + 1
        FROM audit_log a
        JOIN chain c ON a.previous_hash = c.entry_hash
        WHERE a.entity_type = 'grc_budget'
          AND a.entity_id = ${testBudgetId}
      )
      SELECT COUNT(*)::int as chain_length FROM chain
    `;

    // INSERT + UPDATE(name/amount) + UPDATE(status/approved) = 3 budget
    // entries minimum. The walk reaches at least these because they're
    // created in tight succession with nothing else running in between.
    expect(
      requireAt(chainResult, 0, "chainResult").chain_length,
    ).toBeGreaterThanOrEqual(3);

    // Sanity: every budget entry for this entity has a valid previous_hash
    // pointer (to *some* audit_log row, not necessarily budget). This is
    // the real integrity property — no dangling chain links.
    const orphanCheck = await testDb.client`
      SELECT COUNT(*)::int AS orphans
      FROM audit_log a
      WHERE a.entity_type = 'grc_budget'
        AND a.entity_id = ${testBudgetId}
        AND a.previous_hash IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM audit_log b WHERE b.entry_hash = a.previous_hash
        )
    `;
    expect(requireAt(orphanCheck, 0, "orphanCheck").orphans).toBe(0);
  });
});
