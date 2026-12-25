/**
 * [ARCTOS-FULL-2026-08-31 / WP12 · S12-21, S14-09…S14-13, S14-19]
 *
 * What changed and why:
 *
 *  - `eslint-config-next` was declared in `package.json` but never imported
 *    (S12-21). Every React and Next rule was therefore inert — including
 *    `react/jsx-no-script-url`, which would have caught S12-06 and S12-12 on
 *    the day they were written. It is loaded here, and the three
 *    security-relevant React rules are raised to `error` explicitly rather
 *    than left at the preset's default severity.
 *  - `eslint-plugin-jsx-a11y` was not configured at all (S14-19 / G4), so the
 *    systematic accessibility defects S14-09…S14-13 had no lint instance. The
 *    recommended rule set is enabled. NOTE: the plugin object itself is
 *    registered by `eslint-config-next`, so only its RULES are spread in —
 *    registering a plugin twice is a hard error in flat config.
 *  - `@typescript-eslint/no-explicit-any` was `"off"` while `AGENTS.md:338`
 *    and Critical Rule 6 forbid `any` outright (S14-19). It is an error now.
 *  - `@typescript-eslint/no-unused-vars` was `"off"`; 1.127 dead bindings had
 *    accumulated behind it. On, with the conventional `^_` opt-out.
 *  - `react-hooks/rules-of-hooks` was `"warn"`, so a genuine hook-order bug
 *    did not fail CI. Now `error`.
 *
 * Deliberate residual exceptions are grouped at the bottom, each with its
 * reason and, where the debt belongs to another remediation package, its
 * owner. No blanket `"off"` is left in this file.
 */
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import next from "eslint-config-next/core-web-vitals";
import jsxA11y from "eslint-plugin-jsx-a11y";

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...(Array.isArray(next) ? next : [next]),
  {
    // Rules only — see the note above about double plugin registration.
    rules: { ...jsxA11y.flatConfigs.recommended.rules },
  },
  {
    rules: {
      // ── TypeScript strictness (S14-19) ──────────────────────────────
      "@typescript-eslint/no-explicit-any": "error",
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
      "@typescript-eslint/no-empty-object-type": [
        "error",
        // `interface InputProps extends React.InputHTMLAttributes<…> {}` is
        // the idiomatic way to name a prop type — the rule's own escape hatch.
        { allowInterfaces: "with-single-extends" },
      ],
      "@typescript-eslint/no-require-imports": "error",
      "@typescript-eslint/triple-slash-reference": "error",

      // ── React / Next security rules (S12-21) ────────────────────────
      // Each of these maps to a finding in this audit.
      "react/jsx-no-script-url": "error", // S12-06, S12-12
      "react/no-danger": "error", //          S12-20 — `customCss` must never be
      //                                      wired up via dangerouslySetInnerHTML
      "react/jsx-no-target-blank": [
        "error",
        { enforceDynamicLinks: "always", allowReferrer: false },
      ],
      "react-hooks/rules-of-hooks": "error",

      // The wrapping-label pattern — `<label><input/><div><span>Text</span>
      // </div></label>` — is a valid HTML association, but the rule's default
      // `depth: 2` cannot see the text through the extra wrapper and reports
      // "A form label must have accessible text". Raising the depth to 3
      // recognises the pattern; it does not weaken the check, because nesting
      // at any depth is a real `for`-less association in HTML.
      "jsx-a11y/label-has-associated-control": [
        "error",
        { assert: "either", depth: 3 },
      ],

      // ── Architecture guards for the POSITIVE findings ───────────────
      // S12-01 and S12-02 are positive findings that each rest on a single
      // property with no test behind it. These turn both into enforced
      // invariants instead of facts that merely happen to hold today.
      "no-restricted-syntax": [
        "error",
        {
          // S12-01: the app has no Server Actions, which is why `middleware.ts`
          // really does see every server entry point. The first `"use server"`
          // would create an endpoint that bypasses withAuth/requireModule.
          selector: "ExpressionStatement > Literal[value='use server']",
          message:
            "S12-01: ARCTOS deliberately has no Server Actions — every server entry point is a route handler, so middleware.ts and withAuth() see it. Introducing one needs an ADR first.",
        },
        {
          // S12-02: `force-dynamic` in the root layout is what keeps tenant
          // data out of the Full Route Cache. Re-enabling ISR or the data
          // cache on any segment reintroduces a cross-tenant leak.
          selector:
            "ExportNamedDeclaration > VariableDeclaration > VariableDeclarator[id.name='revalidate']",
          message:
            "S12-02: `export const revalidate` reintroduces caching of tenant-scoped renders; the root layout sets `force-dynamic` on purpose.",
        },
        {
          selector:
            "CallExpression[callee.name='unstable_cache'], CallExpression[callee.name='revalidateTag'], CallExpression[callee.name='revalidatePath']",
          message:
            "S12-02: the Next.js data cache is not tenant-aware here. Use the request-scoped DB context instead.",
        },
      ],

      "no-empty": "error",
      "no-extra-boolean-cast": "error",
      "prefer-const": "error",
    },
  },

  // ── The gate for OP-152: no `console.*` on the server paths ──────────
  //
  // [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-152]
  //
  // Until Wave 4b this configuration did not know `no-console` at all —
  // for the largest workspace in the repository there was no rule for this
  // class of defect, not even as `warn`. The lint ratchet also did not
  // count `apps/web`, so the existing stock was not capped either.
  //
  // [Wave 4b-5 · OP-173] The second half-sentence no longer holds: since
  // Wave 4b-5 `.eslint-ratchet.json` has its own `apps/web` section
  // (measured with `cwd: apps/web`, i.e. against EXACTLY THIS file), and its
  // stock stands at 0. Every new finding — error and warning alike — fails
  // `scripts/lint-ratchet.mjs`.
  //
  // The scope is deliberately exactly the SERVER-SIDE code, because only
  // there does the reasoning from ADR-017 apply:
  //
  //   * `src/lib/**`      — Node and Edge runtime, writes to the process
  //                         log stream that goes to the log receiver.
  //                         All ten calls have been converted.
  //   * `src/auth.ts`, `src/middleware.ts`, `src/app/api/auth/**`,
  //     `src/app/api/health/**` — the same runtime, already free of
  //     `console.*` today. The rule keeps them free.
  //   * `src/app/api/v1/**` — IN scope since Wave 4b, strand 3. The 53
  //     calls in this directory have been converted to `@/lib/logger`;
  //     see docs/UMSETZUNG-WELLE-4B-3.md §2.
  //
  // NOT in scope, each with its reason:
  //
  //   * `"use client"` components (26 calls in 24 pages, `src/hooks`,
  //     `src/components`) — they run in the user's BROWSER. There is
  //     neither `process.stdout` nor a log receiver there that anything
  //     could bypass; since WP10 the logger's header comment has said
  //     explicitly that browser code stays with `console.*`. Bringing them
  //     under this rule would mean answering a DIFFERENT question (console
  //     noise in the browser) under the number of OP-152.
  {
    files: [
      "src/lib/**/*.{ts,tsx}",
      "src/auth.ts",
      "src/middleware.ts",
      "src/app/api/auth/**/*.{ts,tsx}",
      "src/app/api/health/**/*.{ts,tsx}",
      // [Wave 4b · strand 3] 1.375 route files, 53 calls converted.
      "src/app/api/v1/**/*.{ts,tsx}",
    ],
    // No options: until Wave 4b this configuration did not know `no-console`
    // at all, so there is no `allow` list from an earlier block that could be
    // inherited. (`{ allow: [] }` would not be a way out anyway — the ESLint
    // schema requires at least one entry for `allow`.) If a more lenient
    // block is added later, it belongs, as in the root configuration, in an
    // object of its own with `ignores`, not before this one.
    rules: { "no-console": "error" },
  },

  // ── Deliberate exceptions ─────────────────────────────────────────────
  //
  // [ARCTOS-FULL-2026-08-31 / Wave 7a · OP-080]
  //
  // Until Wave 7a this place held EIGHT disabled rules with ONE shared
  // justification: converting them would be "a behaviour change in 18/19
  // pages that this package cannot verify without the E2E suite".
  //
  // Both halves of this justification have been measured and both were
  // wrong:
  //
  //   * The E2E suite runs (OP-204, Wave 6c). It was never blocked by the
  //     production build; outside CI `playwright.config.ts` starts
  //     `npm run dev`.
  //   * The NUMBERS were wrong, and the DESCRIPTION of the occurrences was
  //     wrong. Measured on 2026-09-08 against exactly this configuration
  //     (`npx eslint . -f json --rule '{…:"error"}'`, 2.290 files):
  //
  //       Rule                             recorded  measured   today
  //       ──────────────────────────────── ───────── ────────── ──────
  //       react-hooks/exhaustive-deps      23        37         0  ON
  //       react-hooks/set-state-in-effect  19        20         0  ON
  //       react-hooks/purity                8         8         0  ON
  //       react-hooks/static-components     3         3         0  ON
  //       react-hooks/immutability          2         3         0  ON
  //       react-hooks/incompatible-library  2         2         2  off
  //       react-hooks/preserve-manual-mem.  1         1         0  ON
  //       react-hooks/refs                  1         2         0  ON
  //       ──────────────────────────────── ───────── ────────── ──────
  //       Total                            59        76         2
  //
  //     Four of the eight numbers were too low; `exhaustive-deps` by 14.
  //
  // [Wave 7b · OP-080] The "today" column has been brought up to date: seven
  // of eight rules are ON. `set-state-in-effect` has fallen from 20 to 0 —
  // re-measured with the same command line, 2.293 files. What remains is ONE
  // rule, `incompatible-library`, and its justification is not "not done
  // yet" but "not fixable from here".
  //
  // Seven rules are thus ON (six since Wave 7a, `set-state-in-effect` since
  // Wave 7b), and none of them was a matter of style — the findings and
  // their evidence are in `docs/UMSETZUNG-WELLE-7A.md`. The "one rule per
  // entry" separation is kept for the same reason as before: so that a
  // different kind of report is not silenced along with it.
  {
    rules: {
      // ── What is ON now ──────────────────────────────────────────────
      //
      // These seven are NOT listed here — they no longer appear anywhere in
      // this file, so they apply like any other rule of the rule set:
      //
      //   react-hooks/exhaustive-deps          37 → 0
      //   react-hooks/purity                    8 → 0
      //   react-hooks/static-components         3 → 0
      //   react-hooks/immutability              3 → 0
      //   react-hooks/refs                      2 → 0
      //   react-hooks/preserve-manual-memoization 1 → 0
      //   react-hooks/set-state-in-effect      20 → 0   [Wave 7b]
      //
      // ── What stays off, with measured number and reason ─────────────

      // [Wave 7b · OP-080] Since this wave `react-hooks/set-state-in-effect`
      // is NO longer listed here — it applies like any other rule of the
      // rule set.
      //
      // Measured 2026-09-08 against exactly this configuration: 20
      // occurrences before, 0 after, 2.293 files. No `eslint-disable` at any
      // occurrence.
      //
      // The old justification said: "every one of them is the same shape: a
      // `useEffect` that fetches on mount", and that the resolution was
      // `@tanstack/react-query`. Wave 7a re-counted and found that this holds
      // for NINE out of twenty. Wave 7b looked at every occurrence
      // individually and arrives at yet another split — the "browser
      // storage" shape had been drawn too broadly:
      //
      //   A  fetch on mount                     9  → @tanstack/react-query
      //   B  reset form on open                 4  → mount instead of effect
      //   C  browser storage on mount           2  → useSyncExternalStore
      //   C' mirrored server state              2  → derive during render
      //   D  hydration sentinel                 1  → useSyncExternalStore
      //   D' transition of a prop               1  → adjust during render
      //   E  derived display state              1  → derive during render
      //
      // Wave 7a had listed C with 5 and D with 2; two of the five C
      // occurrences (`use-nav-preferences`) do not read browser storage but
      // mirror a react-query result, and one of the two C occurrences in
      // `use-tab-navigation` was derived display state. Details and evidence
      // in `docs/UMSETZUNG-WELLE-7B.md`.

      // 2 occurrences, measured 2026-09-08 — and both are the SAME fact
      // about a third-party library, not about this code:
      //
      //   audit-log/page.tsx:1321   useReactTable(...)
      //   components/ui/data-table.tsx:68   useReactTable(...)
      //
      // The full message text: "TanStack Table's `useReactTable()` API
      // returns functions that cannot be memoized safely" — and the message
      // is explicitly a NOTICE ("Compilation Skipped"), not a defect at the
      // occurrence: the compiler forgoes the optimisation there. There is no
      // fix other than dropping `@tanstack/react-table`, and that is not a
      // question a lint rule decides. Unlike the six rules that were
      // switched on, the status here is therefore not "not done yet" but
      // "not fixable from here".
      // [Wave 8e · OP-080] Up to this point the rule was globally `off`.
      // That is a statement about TWO files, but it applied to 2.298 — a
      // third `useReactTable` site would have slipped in silently, and the
      // justification "not fixable from here" would have covered it without
      // anyone ever having read it. Exactly this pattern — a true
      // justification that covers more than what it justifies — has been
      // the cause several times in this audit.
      //
      // It is therefore now SET TO ERROR, and `off` applies only to the two
      // named files (block below). If a third is added, the lint run fails
      // and the decision is made deliberately instead of being inherited.
      // Decision and alternatives:
      // docs/ADR-028-tanstack-table-und-react-compiler.md.
      "react-hooks/incompatible-library": "error",
      // `react-hooks/rules-of-hooks` — the rule that finds a genuine bug in
      // hook order — is ERROR above.
    },
  },
  {
    // [Wave 8e · OP-080] The two — and only the two — files that call
    // `useReactTable`. Measured on 2026-09-09 against exactly this
    // configuration: two occurrences, both with the same message text
    // ("Compilation Skipped: Use of incompatible library"), both a notice
    // about @tanstack/react-table and none about this code.
    //
    // The exception is BY NAME, not global: a third call site stands out.
    // Nor is it an `eslint-disable` on the line, because the justification
    // does not hang on the line but on the dependency — it belongs in the
    // configuration and in the ADR, where it will be found again at the
    // next library change.
    files: [
      "src/app/(dashboard)/audit-log/page.tsx",
      "src/components/ui/data-table.tsx",
    ],
    rules: {
      "react-hooks/incompatible-library": "off",
    },
  },
  {
    // `<img>` on three pages shows a marketplace listing image and an
    // org-uploaded logo. `next/image` needs `images.remotePatterns` for the
    // first and gives no benefit for the second (the logo is served from the
    // app's own /uploads and is already small). The rule is a performance
    // hint, not a correctness or accessibility one — all four elements carry
    // an `alt`, which `jsx-a11y/alt-text` enforces.
    files: [
      "src/app/(dashboard)/marketplace/**",
      "src/app/(dashboard)/settings/branding/**",
    ],
    rules: { "@next/next/no-img-element": "off" },
  },
  {
    // Test and E2E code: `any` is the natural shape of a mock or a partially
    // typed fixture, and banning it there produces casts that assert more than
    // the test actually knows. The AGENTS.md convention is about product code.
    files: [
      "**/__tests__/**",
      "**/*.test.ts",
      "**/*.test.tsx",
      "**/*.spec.ts",
      "**/*.spec.tsx",
      "e2e/**",
      "tests/**",
    ],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  // ── The handover under `src/app/api/v1/**` has been honoured ──────────
  //
  // [ARCTOS-FULL-2026-08-31 / Wave 4b · strand 3 — OP-076, OP-077]
  //
  // Until Wave 4b this place held a separate configuration object for
  // `src/app/api/v1/**` with two disabled rules:
  //
  //   "@typescript-eslint/no-explicit-any": "off"   (measured 128 sites)
  //   "@typescript-eslint/no-unused-vars":  "off"   (measured 500 sites)
  //
  // Both were justified as a HANDOVER, not on the merits: WP12 was not
  // allowed to touch these 1.375 route files. Strand 3 of this wave owns
  // the files and has cleared the stock — both numbers stand at 0,
  // re-measured with `eslint --rule` against the same rule set that applies
  // above to the rest of the workspace.
  //
  // The object is therefore dropped without replacement: the two rules
  // apply in this directory again like everywhere else. Details and the
  // findings that became visible along the way are in
  // docs/UMSETZUNG-WELLE-4B-3.md.
  //
  // (The third exception of this object,
  // `@next/next/no-assign-module-variable`, had already gone in Wave 4b-1
  // with OP-078.)

  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "coverage/**",
      "next-env.d.ts",
      // Build output of `scripts/build-messages.ts`, not source (S14-07).
      "messages/de.json",
      "messages/en.json",
      "playwright-report/**",
      "test-results/**",
    ],
  },
);
