import { defineConfig } from "vitest/config";
import { coverageFor } from "../../vitest.coverage.shared";

export default defineConfig({
  test: {
    globals: true,
    environment: "jsdom",
    include: ["test/**/*.test.ts"],
    // [OP-335] This package had no budget, so vitest's 5 s default applied --
    // and it is the package that pulls bpmn-js into jsdom. The consequence is
    // in the register twice: OP-301 (2026-10-09) and OP-323 (2026-10-13) each
    // handed ONE hook `60_000`, because there was no package budget to raise.
    //
    // 30 s is not a guess here, it is what this package's own tests already
    // chose. Of the 18 per-test overrides in `test/`, ten sit at exactly
    // 30 000 ms, and all ten are a11y renders (`editor/a11y` ×6, `grc/a11y`
    // ×2, `draw/a11y` ×2) -- the cold-import family. The other eight are
    // 60 s, 300 s, 600 s and 900 s and stay as they are: those are deliberate,
    // their comments justify them, and a package budget does not touch an
    // override above it.
    //
    // The same value every package that has met this carries: apps/web,
    // apps/worker, packages/db and packages/ai (OP-307, OP-328). The ten
    // redundant 30 s overrides are left in place -- redundant is not wrong,
    // and removing them would be churn with no effect.
    // A hang detector, not a performance budget: 180 s since 2026-12-24.
    // The runners share one workstation with the developer's own work, and
    // under that load cold imports and container round trips have outlasted
    // every tighter value in turn (OP-307, OP-328, and the runs of
    // 2026-12-23/24 that failed on 30 s, 60 s and 120 s limits in code the
    // change under test did not touch). A test that hangs still fails.
    testTimeout: 180_000,
    coverage: coverageFor("packages/bpmn", {
      include: ["src/**/*.ts"],
    }),
  },
});
