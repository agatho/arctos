import { defineConfig } from "vitest/config";
import { coverageFor } from "../../vitest.coverage.shared";

// Pure unit tests — no Postgres connection needed. Postgres-backed suites
// live under tests/db/ and run separately via vitest.db.config.ts (`npm run
// test:db`) so a machine without a database still runs this project green.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/db/**"],
    coverage: coverageFor("packages/mail", {
      include: ["src/**/*.ts"],
    }),
  },
});
