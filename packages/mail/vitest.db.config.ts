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
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
  },
});
