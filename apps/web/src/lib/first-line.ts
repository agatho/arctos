// [OP-513] Ownership for the first line of defence.
//
// Several write routes admit control and process owners next to admin and
// risk_manager, and then check nothing else: a control owner could edit any
// control (and take it over by changing its owner), re-score any risk, and
// edit or delete the treatments of risks they had nothing to do with. The
// first line acts on what it owns; oversight roles act on everything.
import { getRolesInOrg } from "@grc/auth";

import type { ApiContext } from "@/lib/api";

/** Roles that act on records regardless of ownership. */
const OVERSIGHT_ROLES = new Set(["admin", "risk_manager", "ciso"]);

/** True when the caller holds no oversight role in the organisation. */
function isFirstLineOnly(ctx: ApiContext): boolean {
  return !getRolesInOrg(ctx.session, ctx.orgId).some((r) =>
    OVERSIGHT_ROLES.has(r),
  );
}

/**
 * 403 when a first-line caller acts on a record none of `ownerIds` names
 * them in; null when the call may proceed.
 */
export function requireOwnershipForFirstLine(
  ctx: ApiContext,
  ownerIds: ReadonlyArray<string | null | undefined>,
): Response | null {
  if (!isFirstLineOnly(ctx)) return null;
  if (ownerIds.some((id) => id && id === ctx.userId)) return null;
  return Response.json(
    {
      error: "Only the owner or an oversight role may change this record",
      code: "not_owner",
      detailCode: "not_owner",
    },
    { status: 403 },
  );
}
