import { defineConfig } from "vitest/config";
import { coverageFor } from "../../vitest.coverage.shared";

// Pure unit tests — no Postgres connection needed. Postgres-backed suites
// live under tests/db/ and run separately via vitest.db.config.ts (`npm run
// test:db`) so a machine without a database still runs this project green.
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
    exclude: ["tests/db/**"],
    coverage: coverageFor("packages/mail", {
      include: ["src/**/*.ts"],
    }),
  },
});
