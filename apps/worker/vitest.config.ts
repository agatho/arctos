import { defineConfig } from "vitest/config";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";
import { coverageFor } from "../../vitest.coverage.shared";

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    include: ["src/**/*.{test,spec}.ts", "tests/**/*.{test,spec}.ts"],
    passWithNoTests: true,
    // Each test file mocks @grc/db with its own table set; ensure a fresh
    // module graph per file so destructured imports pick up the right mock.
    isolate: true,
    pool: "forks",
    // [OP-307] 60s since 2026-10-21, as in apps/web: with three lanes running
    // full jobs side by side, the first test of a file -- which pays the cold
    // module import -- outlasted 30 s (no-fabricated-evidence,
    // assurance-snapshot) and passed on rerun. The timeout guards a hang, not
    // performance.
    // A hang detector, not a performance budget: 180 s since 2026-12-24.
    // The runners share one workstation with the developer's own work, and
    // under that load cold imports and container round trips have outlasted
    // every tighter value in turn (OP-307, OP-328, and the runs of
    // 2026-12-23/24 that failed on 30 s, 60 s and 120 s limits in code the
    // change under test did not touch). A test that hangs still fails.
    testTimeout: 180_000,
    coverage: coverageFor("apps/worker", {
      include: ["src/**/*.ts"],
    }),
  },
  resolve: {
    alias: {
      "@grc/db": resolve(__dirname, "../../packages/db/src"),
      "@grc/shared": resolve(__dirname, "../../packages/shared/src"),
      "@grc/email": resolve(__dirname, "../../packages/email/src"),
      "@grc/events": resolve(__dirname, "../../packages/events/src"),
    },
  },
});
