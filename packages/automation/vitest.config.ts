import { defineConfig } from "vitest/config";
import { coverageFor } from "../../vitest.coverage.shared";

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
    include: ["src/__tests__/**/*.test.ts"],
    coverage: coverageFor("packages/automation", {
      include: ["src/**/*.ts"],
    }),
  },
});
