// [OP-079 / OP-462] SCIM v2 Groups are not supported by this service provider
// — see `../route.ts`. The tables `user_group` and `user_group_member` that
// these handlers used to query do not exist, so both answer 501 in SCIM error
// form after authentication, without a database round trip. In particular
// `GET /Groups/:id` must not answer 404 "Group not found": that would be a
// statement about a group nobody looked up.

import { validateScimToken } from "@grc/auth/scim";
import { buildScimError } from "@grc/auth/scim";
import {
  scimResponse,
  scimError,
  withScimErrorHandler,
  GROUPS_UNSUPPORTED_DETAIL,
} from "@/lib/api-scim";

// GET /api/v1/scim/v2/Groups/:id — Get single group
export const GET = withScimErrorHandler(async function GET(
  req: Request,
  _ctx: { params: Promise<{ id: string }> },
) {
  const authCtx = await validateScimToken(req.headers.get("Authorization"));
  if (!authCtx) {
    return scimResponse(buildScimError("Unauthorized", 401), 401);
  }
  return scimError(GROUPS_UNSUPPORTED_DETAIL, 501);
}, "GET /api/v1/scim/v2/Groups/[id]");

// PATCH /api/v1/scim/v2/Groups/:id — Update group membership
export const PATCH = withScimErrorHandler(async function PATCH(
  req: Request,
  _ctx: { params: Promise<{ id: string }> },
) {
  const authCtx = await validateScimToken(req.headers.get("Authorization"));
  if (!authCtx) {
    return scimResponse(buildScimError("Unauthorized", 401), 401);
  }
  return scimError(GROUPS_UNSUPPORTED_DETAIL, 501);
}, "PATCH /api/v1/scim/v2/Groups/[id]");
