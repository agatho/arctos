// GET /api/v1/meta/build
//
// #WAVE23-D1: self-service production commit SHA diagnosis.
//
// #WAVE23.3: Path was `/api/v1/_meta/build` originally — Next.js App
// Router treats folders prefixed with `_` as PRIVATE folders and
// silently excludes them from routing. The route file was built into
// the image but Next.js never registered the path, so every request
// 404'd to the catch-all HTML page. Renamed `_meta` → `meta`.
//
// Public discovery on purpose: the commit SHA, branch and build time are
// visible in every GitHub push event; they reveal no secrets.
// But: NO withAuth wrap → the health probe + the D1 diagnosis
// work even when the auth layer is red (e.g. when the
// user table has migration drift). Unlike `/api/v1/health`, which
// pings the auth DB, this endpoint has ZERO DB touches — it cannot
// 500 because of DB issues, which makes D1 reliable.

import { getRequestId } from "@/lib/api-errors";
// #WAVE23-D1: deliberately NOT wrapped in withErrorHandler. The
// route does no DB call, no auth check, no schema parse — there's
// no failure mode that needs the wrapper's RFC-7807 mapping. Pulling
// in withErrorHandler also pulled in `@/lib/logger` which transitively
// imports `next-auth` for SSR session reading; vitest can't resolve
// that without the full Next.js runtime, breaking the meta-build
// unit test. The route is pure and can't throw.

// Build-time substitutions via Next.js env vars. Set in the Dockerfile
// via `ARG GIT_SHA` + `ENV NEXT_PUBLIC_GIT_SHA=$GIT_SHA`. If they are
// missing at runtime (e.g. dev), they fall back to "unknown" so that
// the endpoint still returns 200 instead of crashing.
const COMMIT_SHA =
  process.env.NEXT_PUBLIC_GIT_SHA ?? process.env.GIT_SHA ?? "unknown";
const GIT_BRANCH =
  process.env.NEXT_PUBLIC_GIT_BRANCH ?? process.env.GIT_BRANCH ?? "unknown";
const BUILT_AT =
  process.env.NEXT_PUBLIC_BUILD_TIME ??
  process.env.BUILD_TIME ??
  // If no build time was injected, we take the boot time of the
  // Node process as a pessimistic upper bound ("the build happened
  // no later than this"). Good enough for drift diagnosis.
  new Date().toISOString();

export function GET(req: Request) {
  return Response.json({
    data: {
      commitSha: COMMIT_SHA,
      branch: GIT_BRANCH,
      builtAt: BUILT_AT,
      // [ARCTOS-FULL-2026-08-31 / WP12 · S12-19] `nodeVersion:
      // process.version` and `runtimeUptimeSeconds` were removed from this
      // response.
      //
      // The middleware justifies the endpoint being public with "only
      // build-time / process-time strings that are also visible in any GitHub
      // push event". That holds for commitSha / branch / builtAt. It does not
      // hold for `process.version`: that is the exact patch level of the
      // RUNNING runtime — not a build artefact, not derivable from the
      // repository, and precisely what an attacker needs to decide whether a
      // known Node CVE applies. `runtimeUptimeSeconds` compounded it by
      // stating how long since the last restart, and therefore how long since
      // the last possible patch. Unauthenticated, unrate-limited, one GET.
      //
      // They are not moved behind `withAuth` here: the whole point of this
      // route (see the WAVE23-D1 note above) is that it has zero DB touches
      // and zero auth dependencies, so it still answers when the auth layer
      // is down. Importing `auth()` would undo that and break the route's
      // unit test. An operator who needs the runtime version has it directly
      // from the container (`docker exec … node -v`, `docker ps` uptime);
      // an anonymous internet client has no reason to.
      requestId: getRequestId(req),
    },
  });
}
