"use client";

// [OP-515] The roles of the signed-in user in the current organisation, and
// the first-line ownership rule of OP-513 (lib/first-line.ts on the server),
// so a page offers an action only to those the route admits instead of
// letting the click end in a 403.

import { useSession } from "next-auth/react";

/** Roles that act on records regardless of ownership (OP-513). */
const OVERSIGHT_ROLES: readonly string[] = ["admin", "risk_manager", "ciso"];

/** Roles that may set a finding to verified, accepted or closed (OP-513). */
export const INDEPENDENT_FINDING_ROLES: readonly string[] = [
  "admin",
  "risk_manager",
  "auditor",
  "ciso",
];

/** Finding statuses only an independent role may set (OP-513). */
export const INDEPENDENT_FINDING_TARGETS: readonly string[] = [
  "verified",
  "accepted",
  "closed",
];

interface OrgRoles {
  userId: string | undefined;
  roles: string[];
}

/** True when `roles` contains at least one of `allowed`. */
export function hasAnyRole(
  roles: readonly string[],
  allowed: readonly string[],
): boolean {
  return roles.some((r) => allowed.includes(r));
}

/** True when the user holds no oversight role (mirrors `isFirstLineOnly`). */
function isFirstLineOnly(roles: readonly string[]): boolean {
  return !hasAnyRole(roles, OVERSIGHT_ROLES);
}

/**
 * True when the user holds one of `routeRoles` and, if first-line only, is
 * named in one of `ownerIds` (mirrors `requireOwnershipForFirstLine`).
 */
export function mayChangeOwned(
  me: OrgRoles,
  routeRoles: readonly string[],
  ownerIds: ReadonlyArray<string | null | undefined>,
): boolean {
  if (!hasAnyRole(me.roles, routeRoles)) return false;
  if (!isFirstLineOnly(me.roles)) return true;
  return ownerIds.some((id) => !!id && id === me.userId);
}

/** The user's id and roles in the organisation currently selected. */
export function useOrgRoles(): OrgRoles {
  const { data: auth } = useSession();
  const user = auth?.user;
  const orgId = user?.currentOrgId ?? user?.roles?.[0]?.orgId;
  const roles = (user?.roles ?? [])
    .filter((r) => r.orgId === orgId)
    .map((r) => String(r.role));
  return { userId: user?.id, roles };
}
