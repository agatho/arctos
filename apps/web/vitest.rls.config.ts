import { defineConfig } from "vitest/config";
import path from "path";

// #SEC-F01b-RUN — dedicated config for the REAL route-chain RLS test. Kept out
// of the default `vitest.config.ts` run because it needs a live Postgres + the
// non-superuser `grc_app` role (APP_DATABASE_URL). CI runs it in the
// integration-tests job (which already provisions the DB + grc_app), NOT in the
// DB-less unit-tests job. Single fork so the shared `db`/request pools and the
// seed lifecycle don't race.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/__tests__/rls-route-chain/**/*.test.ts"],
    // [OP-170] Aborts when DATABASE_URL/APP_DATABASE_URL are missing or
    // point to different databases — see the file itself.
    setupFiles: ["src/__tests__/rls-route-chain/setup-require-roles.ts"],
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
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
