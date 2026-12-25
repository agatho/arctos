// [OP-079 / OP-462] SCIM v2 Groups are not supported by this service provider.
//
// Every handler under `/scim/v2/Groups` used to read and write the tables
// `user_group` and `user_group_member`. Neither table exists: there is no
// migration, no Drizzle schema and no equivalent group or team table in
// `packages/db`. OP-079 made the handlers answer 501 once Postgres rejected
// the statement with 42P01 (undefined_table); OP-462 removes the statements
// themselves, because SQL against relations that do not exist is a defect
// the raw-SQL scan (`scripts/audit-sql-columns.mjs`) reports, and the round
// trip could only ever end in the same 501.
//
// The answer is 501 Not Implemented in SCIM error form (RFC 7644 §3.12), not
// an empty ListResponse: identity providers read an empty list as "this
// tenant has no groups", while 501 lands in their sync report as "not
// supported". Authentication still comes first, so an unauthenticated caller
// learns nothing about the service.
//
// When group storage is built, the handlers need a real implementation
// against the new tables (list with startIndex/count, create with members).

import { validateScimToken } from "@grc/auth/scim";
import { buildScimError } from "@grc/auth/scim";
// See `apps/web/src/lib/api-scim.ts`: `withErrorHandler` would be wrong here,
// because it normalises to `application/problem+json`, while a SCIM client
// expects `application/scim+json` (RFC 7644 §3.12).
import {
  scimResponse,
  scimError,
  withScimErrorHandler,
  GROUPS_UNSUPPORTED_DETAIL,
} from "@/lib/api-scim";

// GET /api/v1/scim/v2/Groups — List groups
export const GET = withScimErrorHandler(async function GET(req: Request) {
  const authCtx = await validateScimToken(req.headers.get("Authorization"));
  if (!authCtx) {
    return scimResponse(buildScimError("Unauthorized", 401), 401);
  }
  return scimError(GROUPS_UNSUPPORTED_DETAIL, 501);
}, "GET /api/v1/scim/v2/Groups");

// POST /api/v1/scim/v2/Groups — Create group
export const POST = withScimErrorHandler(async function POST(req: Request) {
  const authCtx = await validateScimToken(req.headers.get("Authorization"));
  if (!authCtx) {
    return scimResponse(buildScimError("Unauthorized", 401), 401);
  }
  return scimError(GROUPS_UNSUPPORTED_DETAIL, 501);
}, "POST /api/v1/scim/v2/Groups");
