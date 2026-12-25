import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";
import {
  sharedCoverageConfig,
  coverageFor,
} from "../../vitest.coverage.shared";

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: "node",
    // 5s default flakes under full parallel load: route-module imports alone
    // take ~3.7s on cold transform, so unrelated tests tip over the limit.
    // Raised to 15s (2026-07-10) — real hangs still fail fast enough.
    //
    // [OP-319] 15s was still not enough, and HOW it failed is worth knowing.
    // welle-4b-3-tote-bindungen.test.ts calls vi.resetModules() in beforeEach,
    // so every test re-imports its route cold. Its first test hit 15009ms —
    // and its second then failed an assertion it should have passed, because
    // the timed-out call was still in flight and landed on the SECOND test's
    // mock, pushing the first test's SQL into the second test's capture array.
    // One slow import, two red tests, and the visible failure was the
    // assertion, which made it look like a product defect in a route the
    // branch under test never touched.
    //
    // [OP-307] The same limit failed the same way on 2026-10-10, run
    // 38008715168: 6 of 3160 tests failed and every one was a timeout, all in
    // the route-module suites (welle-4b-3, welle-4b-4, resend-webhook). Those
    // files pass on their own — measured, 31 tests in 22 s — so this is
    // contention, not a hang. What changed is the machine, not the tests: CI
    // runs five lanes on 32 cores, and VITEST_MAX_WORKERS=4 bounds how many
    // workers ONE job starts while nothing bounds how many other jobs share
    // the box.
    //
    // 30s: a route import that genuinely hangs still fails well inside the
    // job's own timeout, and a budget that trips on a cold transform cache is
    // not measuring the code. A timeout guards against a hang; it is not a
    // performance budget — the same argument as OP-309 one level up, where job
    // timeouts calibrated on an idle machine started reading as cancellations.
    // Deliberately NOT patched with a per-test timeout — a third argument to
    // it() silently beats this value, which is how nine files kept failing at
    // 15000ms while this line said otherwise.
    //
    // [OP-307] 60s since 2026-10-21. With three lanes running full jobs side
    // by side, cold route-module imports in the first test of a file took
    // longer than 30 s on their own: ai-router-health, set-password,
    // auth-switch-org and findings-cross-module-links timed out in five PR
    // runs that night and passed on rerun, none of them touched by the PR.
    // Same argument as above: a hang still fails, inside the job's timeout.
    // A hang detector, not a performance budget: 180 s since 2026-12-24.
    // The runners share one workstation with the developer's own work, and
    // under that load cold imports and container round trips have outlasted
    // every tighter value in turn (OP-307, OP-328, and the runs of
    // 2026-12-23/24 that failed on 30 s, 60 s and 120 s limits in code the
    // change under test did not touch). A test that hangs still fails.
    testTimeout: 180_000,
    // Wait budget of Testing Library's findBy*/waitFor, default 1000 ms.
    setupFiles: ["src/__tests__/setup/async-util-timeout.ts"],
    include: ["src/__tests__/**/*.test.ts", "src/__tests__/**/*.test.tsx"],
    // rls-route-chain needs a live DB + grc_app (APP_DATABASE_URL); it runs via
    // vitest.rls.config.ts in the integration-tests CI job, not the DB-less unit run.
    exclude: [
      "src/__tests__/api/helpers/**",
      "src/__tests__/rls-route-chain/**",
    ],
    // `environmentMatchGlobs` was removed in vitest 4; component tests now
    // pick up jsdom via the `@vitest-environment jsdom` pragma at the top of
    // each .test.tsx file. Re-add a `projects`-based mapping later if needed.
    coverage: coverageFor("apps/web", {
      include: ["src/**/*.{ts,tsx}"],
      // Next.js generated + Auth.js boundary code excluded
      exclude: [
        ...(sharedCoverageConfig.exclude ?? []),
        "src/middleware.ts",
        "src/auth.ts",
        "src/app/layout.tsx",
        "src/app/not-found.tsx",
        "src/i18n/**",
        ".next/**",
      ],
    }),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
