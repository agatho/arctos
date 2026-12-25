/**
 * [ARCTOS-FULL-2026-08-31 / WP10 · S13-17]
 *
 * Until the audit, ESLint ran in exactly ONE of twelve workspaces
 * (`apps/web`) — and not via `turbo lint` but via a direct
 * `npx eslint .` in `ci.yml`. `apps/worker` (132 files) and all ten
 * packages, among them `packages/auth`, `packages/db` and
 * `packages/shared`, were completely unlinted, because they defined no
 * `lint` script and `turbo lint` silently skips workspaces without the
 * task.
 *
 * This file is the base configuration for the eleven non-web workspaces.
 * `apps/web` keeps its own, considerably stricter configuration
 * (`apps/web/eslint.config.mjs`, WP12) — flat config searches upwards from
 * the linted file and finds that one first, which is why `apps/web` is
 * additionally ignored here.
 *
 * Severity policy: the rules that hit real defect classes from this audit
 * are `error`. Rules whose existing violations first have to be worked
 * off are `warn` and are capped via `scripts/lint-ratchet.mjs` with a
 * committed upper bound — the number may only fall. There is no blanket
 * `off`.
 */
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/.turbo/**",
      "**/coverage/**",
      "**/*.d.ts",
      // own, stricter rule set (WP12)
      "apps/web/**",
      // generated artefacts
      "SBOM/**",
      "packages/db/drizzle/**",
      "docs/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: [
      "apps/worker/**/*.{ts,tsx,mjs,js}",
      "packages/*/**/*.{ts,tsx,mjs,js}",
      "scripts/**/*.{ts,mjs,js}",
    ],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: {
        process: "readonly",
        console: "readonly",
        Buffer: "readonly",
        __dirname: "readonly",
        __filename: "readonly",
        URL: "readonly",
        URLSearchParams: "readonly",
        TextEncoder: "readonly",
        TextDecoder: "readonly",
        fetch: "readonly",
        Response: "readonly",
        Request: "readonly",
        Headers: "readonly",
        AbortController: "readonly",
        AbortSignal: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        queueMicrotask: "readonly",
        structuredClone: "readonly",
        crypto: "readonly",
        performance: "readonly",
        Blob: "readonly",
        File: "readonly",
        FormData: "readonly",
        ReadableStream: "readonly",
        WritableStream: "readonly",
        TransformStream: "readonly",
        globalThis: "readonly",
      },
    },
    rules: {
      // ── Defect classes from this audit: hard ─────────────────────────
      // S10-11: 39 empty `catch` blocks silently swallowed errors; that is
      // exactly the class that made S13-04 and S13-23 big.
      "no-empty": ["error", { allowEmptyCatch: false }],
      // Forgotten `await`s are the cause of several "reports success, does
      // nothing" findings (S14-02, S10-06).
      "require-atomic-updates": "error",
      "no-unsafe-finally": "error",
      "no-fallthrough": "error",
      "no-self-assign": "error",
      "no-constant-condition": ["error", { checkLoops: false }],
      // `eval`/`new Function` — injection surface (S04).
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          args: "after-used",
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrors: "all",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],
      "@typescript-eslint/no-require-imports": "error",
      "@typescript-eslint/triple-slash-reference": "error",

      // ── Existing violations being worked off: ratchet instead of `off` ──
      // S14-19 counts 267 `any` in the repo. The rule stays active (`warn`)
      // and the total is capped via scripts/lint-ratchet.mjs; it may only
      // fall. `off` would have made the existing violations invisible —
      // exactly the state S14-19 objects to.
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-empty-object-type": "warn",
      "@typescript-eslint/no-unused-expressions": "warn",
      "@typescript-eslint/ban-ts-comment": "warn",
    },
  },

  {
    // [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-152] A `console.log` bypasses
    // the log shipper's field scrubbing (S13-15). The `allow` list is the
    // reason why the ratchet here saw only 23 findings where there were 88
    // `console.*` calls: `warn`, `error`, `info` and `debug` were exempt —
    // i.e. precisely the levels at which an error object is printed.
    //
    // This lenient set deliberately sits in a SEPARATE object with
    // `ignores` instead of in the base block: flat config keeps the OPTIONS
    // of an earlier block when a later one only sets the severity. Had the
    // `allow` list been in the base block, it could not be got rid of
    // further down at all — `"no-console": ["error", { allow: [] }]` is no
    // way out, because the ESLint schema requires at least one entry for
    // `allow` (`Value [] should NOT have fewer than 1 items`). Both were
    // noticed by the gate test itself
    // (`apps/worker/tests/lib/no-console-gate.test.ts`).
    //
    // This object therefore does not apply to `apps/worker/src/**`; there,
    // `"no-console": "error"` further down applies without inherited
    // exceptions. For `packages/**` the leniency still stands, because
    // there is a remainder there that this strand has not worked off.
    ignores: ["apps/worker/src/**/*.ts", "apps/worker/src/**/*.tsx"],
    rules: {
      "no-console": ["warn", { allow: ["warn", "error", "info", "debug"] }],
    },
  },
  {
    // Test files: fixtures may use `any` and empty functions.
    // `require-atomic-updates` is consistently a false positive here: tests
    // deliberately set `process.env.X` around an `await`.
    files: [
      "**/tests/**/*.{ts,tsx,mjs,js}",
      // `packages/bpmn` keeps its tests under `test/`, not `tests/`.
      // Without this pattern 3,400 lines of test bench would fall under the
      // production rule set — noticed through `no-console` in
      // `test/model/measure-roundtrip.ts`, a measuring tool whose output
      // is the report.
      "**/test/**/*.{ts,tsx,mjs,js}",
      "**/__tests__/**/*.{ts,tsx}",
      "**/*.test.{ts,tsx}",
    ],
    // The `eslint-disable` directives in the test files were written against
    // the stricter apps/web configuration; here they are unused. That is
    // not a defect and should not fill the ratchet counter.
    linterOptions: { reportUnusedDisableDirectives: "off" },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "no-console": "off",
      "require-atomic-updates": "off",
      "@typescript-eslint/no-empty-function": "off",
    },
  },
  {
    // One-shot command-line runners: their output **is** the interface.
    //
    // [ARCTOS-FULL-2026-08-31 · OP-064] The justification of the rule above
    // explicitly names the worker: there `console.log` bypasses the log
    // shipper (S13-15). A seed that an operator starts with
    // `npm run db:seed` and whose last lines name the variables to export
    // has no log shipper it could bypass. Switching it to the structured
    // logger would mean sending the output to a destination where the
    // person at the terminal does not see it.
    //
    // The scope is therefore restricted to exactly these files and not to
    // `packages/db/**`: everything else in the package runs in the server
    // process and stays under the rule. `scripts/**` is extended to `.ts`
    // here — that `coverage-aggregate.ts` used to fall under the rule and
    // `coverage-aggregate.mjs` did not was a gap in the file extension,
    // not a statement.
    files: [
      "scripts/**/*.{mjs,js,ts}",
      "**/*.mjs",
      "packages/db/src/seed.ts",
      "packages/db/src/seed-*.ts",
      "packages/db/src/seeds/**/*.ts",
      "packages/db/src/migrate-all.ts",
      "packages/db/src/migrate-all-report.ts",
      "packages/db/src/create-admin.ts",
    ],
    rules: {
      "no-console": "off",
    },
  },
  {
    // ── The gate for OP-152 ──────────────────────────────────────────────
    //
    // [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-152]
    //
    // `apps/worker/src` had 85 `console.*` calls. They went raw to
    // stdout/stderr — without field scrubbing, although ADR-017 makes
    // scrubbing a precondition for external log shipping. All 85 have been
    // switched to `apps/worker/src/lib/logger.ts`.
    //
    // Without a gate this does not hold: the next copy-paste template
    // brings the next `console.error(err)` back. Hence `error` here WITHOUT
    // an `allow` list — the old list exempted `warn`/`error`/`info`/`debug`
    // and thereby let 65 of the 88 calls slip invisibly through the ratchet.
    //
    // The scope is exactly `src/`: `apps/worker/tests/**` stays exempt (test
    // code, handled further up), and `tests/require-db.mjs` is a one-shot
    // runner whose output the operator reads before `npm test` — there is
    // no log receiver there that anything could bypass.
    //
    // The only permitted outlet for a finished, already scrubbed line is
    // `writeLine()` in `packages/shared/src/logger.ts`; it carries a named
    // `eslint-disable` directive there.
    files: ["apps/worker/src/**/*.{ts,tsx}"],
    rules: {
      // Without an inherited `allow` list: the lenient set further up
      // explicitly excludes `apps/worker/src/**`, so the severity is enough
      // here. Were the leniency in the base block, flat config would keep
      // its OPTIONS and `console.error(err)` would still be allowed in the
      // worker — exactly the form OP-152 is about.
      "no-console": "error",
    },
  },
  {
    // k6 load scripts run in the k6 runtime, not in Node: `__ENV`, `__VU`
    // and `__ITER` are runtime globals there.
    files: ["scripts/perf/**/*.js"],
    languageOptions: {
      globals: {
        __ENV: "readonly",
        __VU: "readonly",
        __ITER: "readonly",
        console: "readonly",
      },
    },
  },
);
