// Central wait budget for Testing Library's async queries (findBy*, waitFor).
//
// Their default is 1000 ms. That is a statement about an idle machine: on the
// runner host under load a component test's first render with a mocked fetch
// took longer, and `marketplace-categories.test.tsx` failed in PR #228 with
// "Unable to find role=option" although the option appeared a moment later.
//
// Same reasoning as `testTimeout` in vitest.config.ts: a query that would
// never match still fails, only later, and inside the test's own limit. It
// is set once here and not per call, so no single test can fall behind it
// unnoticed.
//
// Node-environment tests have no document and never load the library.
if (typeof document !== "undefined") {
  const { configure } = await import("@testing-library/react");
  configure({ asyncUtilTimeout: 15_000 });
}

export {};
