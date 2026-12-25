import { db } from "@grc/db";
import { sql } from "drizzle-orm";

import { log } from "@/lib/logger";
/**
 * [ARCTOS-FULL-2026-08-31 · OP-085] End a user's sessions.
 *
 * Finding (WP2/S01-22, handed over to WP3): after a membership was revoked,
 * the JWT kept the role until the next refresh, and RLS only knows the
 * GUC, not the membership.
 *
 * What has happened since: S12-17 introduced `fetchFreshRoles` — the
 * `session` callback reads the roles afresh on every `auth()` call, so the
 * API path already decides on the current state.
 *
 * What had NOT happened, and what this function adds:
 *
 *   1. The JWT copy of the roles — what the edge middleware bases its
 *      HinSchG gate and its module view on — was only refreshed on an
 *      explicit `session.update()`.
 *   2. An issued session could not be ended at all. A revoked access
 *      remained a valid login until the ACCOUNT was deactivated — which is
 *      something different and has different consequences.
 *
 * `auth_invalidate_user_sessions` (migration 0457) sets
 * `user.sessions_valid_from = now()`. Every token with an older `iat` drops
 * out at the next `session` callback (apps/web/src/auth.ts), with the same
 * effect as a deactivated account: no roles, no org context,
 * `withAuth` refuses from the next request onwards.
 *
 * Why a SECURITY DEFINER capsule and not an UPDATE at this point: the
 * administrator is a different user from the person affected, and
 * `user_tenant_update` only allows them the other user's row as long as the
 * person affected is a member of their organisation. When the LAST role is
 * revoked, they no longer are — so the UPDATE would hit zero rows in exactly
 * the case it was built for. The capsule checks the shared organisation
 * itself and also takes already ended memberships into account.
 *
 * Deliberately NOT fatal: when we get here, the role change is booked
 * and audited. If the invalidation fails, access is revoked nonetheless
 * (the `session` callback reads the roles afresh) — only the
 * middleware copy lives up to one minute longer. Letting an already
 * completed, correct change fail on a follow-up step would be the
 * worse failure direction.
 */
export async function invalidateUserSessions(
  userId: string,
  actorId: string,
): Promise<void> {
  try {
    await db.execute(
      sql`SELECT public.auth_invalidate_user_sessions(${userId}::uuid, ${actorId}::uuid)`,
    );
  } catch (err) {
    log.error("[OP-085] Session invalidation failed", { err });
  }
}
