// [OP-401] Confinement of external auditors.
//
// `withAuth()` without role arguments checks no role on reads. A member
// whose only role in the organisation is `external_auditor` (a third party,
// e.g. the statutory auditor) therefore read every module through every
// such GET route: risks, contracts, processing activities, incidents. The
// sharing table built for them (external_auditor_share: one record, access
// level, expiry) had no route.
//
// Now such a member reaches only routes that name `external_auditor`
// explicitly (the external-audit portal under /api/v1/external-audit, the
// audit sign-off, the RoPA export) and the audit management module, whose
// mutation registry admits the role on purpose. Everything else is 403, the
// same way the HinSchG isolation confines the whistleblowing roles.

interface SessionRole {
  orgId: string;
  role: string;
}

/** True when the caller holds external_auditor and no other role in the org. */
export function isExternalAuditorOnly(
  sessionRoles: readonly SessionRole[],
  orgId: string,
): boolean {
  const roles = sessionRoles
    .filter((r) => r.orgId === orgId)
    .map((r) => r.role);
  return roles.length > 0 && roles.every((r) => r === "external_auditor");
}

/**
 * Whether an external-auditor-only caller may reach the route. A route
 * without a known path is refused unless it names the role (fail closed).
 */
export function externalAuditorMayReach(
  path: string | null,
  explicitRoles: readonly string[],
): boolean {
  if (explicitRoles.includes("external_auditor")) return true;
  if (!path) return false;
  const under = (prefix: string) =>
    path === prefix || path.startsWith(prefix + "/");
  return (
    under("/api/v1/audit-mgmt") ||
    under("/api/v1/external-audit") ||
    // The application shell, as for the HinSchG isolation (rbac.ts).
    path === "/api/v1/users/me" ||
    under("/api/v1/notifications") ||
    path === "/api/v1/auth/change-password" ||
    under("/api/v1/health")
  );
}
