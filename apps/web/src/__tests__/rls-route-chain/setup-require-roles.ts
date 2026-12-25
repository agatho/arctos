// setup-require-roles.ts — [ARCTOS-FULL-2026-08-31 · OP-170]
//
// This suite checks the route chain under the production-like role
// `grc_app` (no SUPERUSER, no BYPASSRLS). Exactly that was so far not
// assured, but hoped for:
//
//   * Every file had a hard-wired fallback value pointing to the
//     database `grc_platform`. If `APP_DATABASE_URL` was missing, the suite ran
//     silently against a DIFFERENT database than the privileged
//     channel — measured on 2026-09-03: `DATABASE_URL` pointed to `grc_v4b`,
//     `APP_DATABASE_URL` fell back to `grc_platform`. The failure read
//     like an RLS defect and was an environment error.
//   * If `APP_DATABASE_URL` was missing altogether, the suite could run as SUPERUSER
//     and still report green — a test called "under grc_app" that never
//     saw the role.
//
// This is the same class of defect as OP-168 and as the three "gates that cannot
// fail" from Waves 0–3: the guard over the matter was broken.
// A test that guesses its own precondition checks something other than
// what its name claims.
//
// Therefore: both connections must be set, and they must point to
// THE SAME database. Otherwise the suite aborts instead of guessing.

function dbName(url: string): string {
  // No URL parser: `postgres://` is valid for `new URL`, but the
  // path part is all that matters here — and passwords with special characters
  // should not accidentally end up in an error message.
  const withoutQuery = url.split("?")[0] ?? "";
  const lastSlash = withoutQuery.lastIndexOf("/");
  return lastSlash < 0 ? "" : withoutQuery.slice(lastSlash + 1);
}

const su = process.env.DATABASE_URL;
const app = process.env.APP_DATABASE_URL;

if (!su || !app) {
  throw new Error(
    "The route-chain suite needs BOTH connections:\n" +
      `  DATABASE_URL      ${su ? "set" : "MISSING"}  (privileged, creates the fixtures)\n` +
      `  APP_DATABASE_URL  ${app ? "set" : "MISSING"}  (grc_app, the role checked here)\n` +
      "\n" +
      "Without APP_DATABASE_URL the suite would run as SUPERUSER and report green\n" +
      "without ever having seen the role. It therefore aborts instead.\n" +
      "Setup: deploy/provision-grc-app.sh <database>",
  );
}

const suDb = dbName(su);
const appDb = dbName(app);

if (suDb !== appDb) {
  throw new Error(
    "DATABASE_URL and APP_DATABASE_URL point at DIFFERENT databases:\n" +
      `  DATABASE_URL      → ${suDb}\n` +
      `  APP_DATABASE_URL  → ${appDb}\n` +
      "\n" +
      "The fixtures would then be created in one and looked for in the\n" +
      "other. The failure would look like an RLS defect and would not be one.",
  );
}
