"use client";

// [OP-517] Does the signed-in user hold one of `roles` in the current
// organisation? The create dialogs show their button only to the roles the
// route's `withAuth(...)` admits, so a click never ends in a 403.

import { useSession } from "next-auth/react";

export function useHasOrgRole(roles: readonly string[]): boolean {
  const { data: auth } = useSession();
  const currentOrgId =
    auth?.user?.currentOrgId ?? auth?.user?.roles?.[0]?.orgId;
  return (
    auth?.user?.roles?.some(
      (r) => r.orgId === currentOrgId && roles.includes(r.role),
    ) ?? false
  );
}
