import { defineConfig } from "vitest/config";
import {
  sharedCoverageConfig,
  coverageFor,
} from "../../vitest.coverage.shared";

// [ARCTOS-FULL-2026-08-31 / WP11 · S11-16]
// `packages/reporting` had no `test:coverage` script, so it never produced a
// coverage-summary.json and `scripts/coverage-aggregate.ts` did not list it.
// Script added; the coverage block now comes from the shared config.
export default defineConfig({
  test: {
    // 180 s, like every other project here: the runners share a workstation
    // with everything else on it, and the default of 5 s fails file-scanning
    // tests there without anything being wrong (run 51668281684). A test that
    // hangs still fails.
    testTimeout: 180_000,
    hookTimeout: 180_000,
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.ts"],
    coverage: coverageFor("packages/reporting", {
      include: ["src/**/*.ts"],
      exclude: [
        ...(sharedCoverageConfig.exclude ?? []),
        "src/seed.ts",
        "src/default-templates.ts",
      ],
    }),
  },
});
