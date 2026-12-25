import { db, ssoConfig } from "@grc/db";
import { eq, and, isNull } from "drizzle-orm";
import { withErrorHandler } from "@/lib/api-wrapper";
import { problem, getRequestId } from "@/lib/api-errors";

// GET /api/v1/auth/sso/config?orgId=... — Public endpoint to check SSO availability
// Used by the login page to determine whether to show SSO button
//
// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-116] `orgId` came unchecked from
// the query string and was passed as a comparison value to a `uuid` column.
// Measured on 2026-09-04 against `grc_v4c`:
//
//     select 1 from sso_config where org_id = 'not-a-uuid';
//     ERROR:  invalid input syntax for type uuid: "not-a-uuid"
//
// The route had no error path — a 500 with an EMPTY body, on an
// unauthenticated endpoint that the login page queries on EVERY call.
// Now a statement about the input (422) instead of a crash, and the
// wrapper around it, so that a database outage also has a shape.
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GET = withErrorHandler(async function GET(req: Request) {
  const url = new URL(req.url);
  const orgId = url.searchParams.get("orgId");

  if (!orgId) {
    return Response.json({ sso: null });
  }

  if (!UUID_RE.test(orgId)) {
    return problem.validation({
      requestId: getRequestId(req),
      instance: req.url,
      detail: "The 'orgId' query parameter must be a UUID.",
      errors: [{ path: "orgId", message: "expected a valid uuid" }],
    });
  }

  const [config] = await db
    .select({
      provider: ssoConfig.provider,
      displayName: ssoConfig.displayName,
      isActive: ssoConfig.isActive,
      enforceSSO: ssoConfig.enforceSSO,
    })
    .from(ssoConfig)
    .where(
      and(
        eq(ssoConfig.orgId, orgId),
        eq(ssoConfig.isActive, true),
        isNull(ssoConfig.deletedAt),
      ),
    );

  if (!config) {
    return Response.json({ sso: null });
  }

  return Response.json({
    sso: {
      provider: config.provider,
      displayName: config.displayName ?? "SSO",
      enforceSSO: config.enforceSSO,
    },
  });
});
