import { defineConfig } from "vitest/config";
import { coverageFor } from "../../vitest.coverage.shared";

// [ARCTOS-FULL-2026-08-31 / WP6]
// `packages/ai` had five test files, but neither a `test` script nor a
// Vitest configuration — `turbo test` never ran them. The entire router and
// prompt logic was therefore effectively untested, even though tests were in
// the tree. Both have been added.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // [OP-328] This package had no budget at all and therefore vitest's 5 s
    // default, while holding the most filesystem-heavy test in the repository:
    // `regression-s05-20-21.test.ts` walks `apps/web/src` -- ANOTHER package's
    // tree, 2 314 files in 2 141 directories -- and reads every `.ts`/`.tsx`
    // of it looking for one string. It fell on 2026-10-14 in run 38516639573
    // at 6 455 ms against those 5 s.
    //
    // Measured on the runner's own filesystem with nothing else running: the
    // walk takes 57 ms and the read-and-scan of 2 147 files (11.6 MiB) takes
    // 78 ms. About 135 ms of work against 6 455 ms observed -- a factor of 48.
    // So this is NOT an inefficient test, and it was not treated as one:
    // `readdirSync(withFileTypes)` would bring the walk to 37 ms and Buffer
    // scanning would bring the read to 62 ms, which is 50 ms saved out of 135,
    // invisible against 6 455, and it would have looked like a fix. A
    // syscall-bound test degrades far worse under lane contention than a
    // CPU-bound one, and five lanes share one ext4-on-VHD here.
    //
    // 30 s is what every package that has already met this carries
    // (apps/web, apps/worker, packages/db, packages/mail's DB suite). This is
    // a measured budget for a package that never had one -- not another bump
    // of one that already exists, which is what the per-test ceilings in
    // OP-246 and OP-301 came to and what `scripts/perf/ci-baseline.js` warns
    // against in as many words.
    // A hang detector, not a performance budget: 180 s since 2026-12-24.
    // The runners share one workstation with the developer's own work, and
    // under that load cold imports and container round trips have outlasted
    // every tighter value in turn (OP-307, OP-328, and the runs of
    // 2026-12-23/24 that failed on 30 s, 60 s and 120 s limits in code the
    // change under test did not touch). A test that hangs still fails.
    testTimeout: 180_000,
    coverage: coverageFor("packages/ai", {
      include: ["src/**/*.ts"],
    }),
  },
});
