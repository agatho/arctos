import { defineConfig } from "vitest/config";

// Vitest 4 moved pool options to the top level — the old
// `test.poolOptions` shape is silently ignored, which lets test
// files run in parallel and produces races in beforeAll seed code
// ("tuple concurrently updated", catalogId undefined).
export default defineConfig({
  test: {
    include: ["tests/rls/**/*.test.ts"],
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
