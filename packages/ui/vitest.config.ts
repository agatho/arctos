import { defineConfig } from "vitest/config";
import {
  sharedCoverageConfig,
  coverageFor,
} from "../../vitest.coverage.shared";

// [ARCTOS-FULL-2026-08-31 / WP11 · S11-05, S11-16]
// This config existed, but `packages/ui/package.json` had no `scripts` block
// at all — so `turbo test` never ran the package and the aggregator never saw
// a summary for it. Both are fixed; the coverage block now comes from the
// shared config so reporters and thresholds match every other package.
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
    coverage: coverageFor("packages/ui", {
      include: ["src/**/*.ts"],
      exclude: [...(sharedCoverageConfig.exclude ?? []), "src/components/**"],
    }),
  },
});
