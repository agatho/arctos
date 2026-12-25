import { defineConfig } from "vitest/config";

// See vitest.rls.config.ts for the rationale on the vitest 4
// fileParallelism + singleFork combination.
export default defineConfig({
  test: {
    include: ["tests/integration/**/*.test.ts"],
    // A hang detector, not a performance budget: 180 s since 2026-12-24.
    // The runners share one workstation with the developer's own work, and
    // under that load cold imports and container round trips have outlasted
    // every tighter value in turn (OP-307, OP-328, and the runs of
    // 2026-12-23/24 that failed on 30 s, 60 s and 120 s limits in code the
    // change under test did not touch). A test that hangs still fails.
    testTimeout: 180_000,
    hookTimeout: 180_000,
    pool: "forks",
    fileParallelism: false,
    poolOptions: { forks: { singleFork: true } },
  },
});
