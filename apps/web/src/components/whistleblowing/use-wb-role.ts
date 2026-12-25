"use client";

// [OP-399] Whether the signed-in user is a whistleblowing officer or an
// ombudsperson in the current organisation. Display only: every route
// checks the role itself.

import { useSession } from "next-auth/react";

export function useWbRole(): { officer: boolean; ombudsperson: boolean } {
  const { data: session } = useSession();
  const orgId = (session?.user?.currentOrgId ??
    session?.user?.roles?.[0]?.orgId) as string | undefined;
  const roles = (session?.user?.roles ?? [])
    .filter((r) => r.orgId === orgId)
    .map((r) => r.role as string);
  return {
    officer: roles.includes("whistleblowing_officer"),
    ombudsperson: roles.includes("ombudsperson"),
  };
}
