import { defineConfig } from "vitest/config";

// Postgres-backed suites. Kept separate from the unit project so a machine
// without a database still runs the pure tests.
//
// fileParallelism/singleFork: these suites all write audit-triggering rows
// (email_delivery) with org_id NULL, which the shared audit_log hash chain
// files under one scope ("org:platform"). Running test FILES in parallel
// (vitest's default) puts genuinely concurrent OS processes/connections
// against that one scope; empirically this outraces the chain's per-scope
// advisory lock (audit_log_chain_assign(), packages/db/drizzle/0402) and
// permanently forks it (23505 on audit_log_scope_prev_uniq — irrecoverable,
// since audit_log is append-only). Same failure shape and same fix as
// packages/db/vitest.rls.config.ts's file-parallelism note.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/db/**/*.test.ts"],
    // A hang detector, not a performance budget: 180 s since 2026-12-24.
    // The runners share one workstation with the developer's own work, and
    // under that load cold imports and container round trips have outlasted
    // every tighter value in turn (OP-307, OP-328, and the runs of
    // 2026-12-23/24 that failed on 30 s, 60 s and 120 s limits in code the
    // change under test did not touch). A test that hangs still fails.
    testTimeout: 180_000,
    hookTimeout: 180_000,
    fileParallelism: false,
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
  },
});
