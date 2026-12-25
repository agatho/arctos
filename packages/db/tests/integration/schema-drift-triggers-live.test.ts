// [ARCTOS-FULL-2026-08-31 · OP-155] The trigger part of the drift comparison,
// against the running database.
//
// The unit test (`tests/unit/schema-drift.test.ts`) checks the logic against
// invented rows — it cannot know whether the registry
// `ALWAYS_ENABLED_GUARDS` still matches the schema. That is exactly the
// question here: a list of 18 names in the source is a claim about a
// database, and a claim without a measurement ages.
//
// Why a registry at all and not a derivation from the migrations: six of the
// eighteen are not set as a literal but in a loop
// (`0401_audit_chain_assign_and_guards.sql:458` writes
// `EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER %I', t,
// t || '_no_truncate')`). A text scan over `drizzle/*.sql` therefore finds 11
// of 18 — measured on 2026-09-03 (Wave 4b/OP-087 added the eighteenth:
// arctos_rls_guard_settle_trg from migration 0477). A target state that
// overlooks a third of the guards is worse than none.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb } from "../helpers";
import {
  ALWAYS_ENABLED_GUARDS,
  compareTriggers,
  DRIFT_QUERIES,
  type DbTrigger,
} from "../../src/schema-drift";

let admin: ReturnType<typeof createTestDb>;
let triggers: DbTrigger[] = [];

describe("OP-155 · ENABLE state of the triggers against the running database", () => {
  beforeAll(async () => {
    admin = createTestDb();
    triggers = await admin.client.unsafe<DbTrigger[]>(DRIFT_QUERIES.triggers);
  }, 180_000);

  afterAll(async () => {
    await admin.client.end({ timeout: 5 });
  });

  it("reads triggers at all — otherwise everything below would be empty and green", () => {
    // The query can come back empty through a typo in the schema filter.
    // Without this assertion `triggerDrift: []` would then not be a result
    // but merely the absence of a measurement — the same confusion that
    // OP-155 describes in the first place.
    expect(triggers.length).toBeGreaterThan(100);
  });

  it("knows exactly the 18 ENABLE ALWAYS guards the database carries", () => {
    const inDb = triggers
      .filter((t) => t.tgenabled === "A")
      .map((t) => `${t.table_name}.${t.trigger_name}`)
      .sort();
    const registered = ALWAYS_ENABLED_GUARDS.map(
      (g) => `${g.table}.${g.trigger}`,
    ).sort();
    expect(inDb).toEqual(registered);
  });

  it("reports no trigger drift against a freshly migrated database", () => {
    expect(compareTriggers(triggers)).toEqual([]);
  });

  // The proof that the check bites — not as a line of reasoning but on a
  // real trigger in a real database. The state is recorded, downgraded,
  // measured and restored. What matters is the route: `ENABLE TRIGGER ALL`
  // is exactly the command that WP11 found in `tenant-isolation-cleanup.sql`
  // and WP1b found in `seed-all.ts`.
  it("turns red when ENABLE TRIGGER ALL downgrades a guard", async () => {
    const guard = ALWAYS_ENABLED_GUARDS.find(
      (g) => g.trigger === "audit_log_refuse_delete_trg",
    )!;
    const before = triggers.find(
      (t) => t.trigger_name === guard.trigger && t.table_name === guard.table,
    );
    expect(before?.tgenabled).toBe("A");

    try {
      await admin.client.unsafe(
        `ALTER TABLE public.${guard.table} DISABLE TRIGGER ALL`,
      );
      await admin.client.unsafe(
        `ALTER TABLE public.${guard.table} ENABLE TRIGGER ALL`,
      );

      const nachher = await admin.client.unsafe<DbTrigger[]>(
        DRIFT_QUERIES.triggers,
      );
      const downgraded = nachher.find(
        (t) => t.trigger_name === guard.trigger && t.table_name === guard.table,
      );
      // The measurement from Wave 1b, reproduced here: 'A' becomes 'O'.
      expect(downgraded?.tgenabled).toBe("O");

      const drift = compareTriggers(nachher);
      expect(drift).toContainEqual({
        table: guard.table,
        trigger: guard.trigger,
        kind: "guard-not-always",
        expected: "A",
        actual: "O",
      });
    } finally {
      // Every guard of the table back to its initial state — not a blanket
      // `ENABLE TRIGGER ALL`, because that is the command that does the
      // damage. A clean-up that permanently defuses a security control is
      // worse than no clean-up (WP11 · S11-11).
      for (const t of triggers.filter((x) => x.table_name === guard.table)) {
        const verb =
          t.tgenabled === "A"
            ? "ENABLE ALWAYS"
            : t.tgenabled === "R"
              ? "ENABLE REPLICA"
              : t.tgenabled === "D"
                ? "DISABLE"
                : "ENABLE";
        await admin.client.unsafe(
          `ALTER TABLE public.${t.table_name} ${verb} TRIGGER "${t.trigger_name}"`,
        );
      }
    }

    const wiederhergestellt = await admin.client.unsafe<DbTrigger[]>(
      DRIFT_QUERIES.triggers,
    );
    expect(compareTriggers(wiederhergestellt)).toEqual([]);
  }, 180_000);
});
