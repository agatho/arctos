// Platform core types (Sprint 1)
export type OrgType = "subsidiary" | "holding" | "joint_venture" | "branch";
/**
 * #WP3-S02-14 — THE single source of truth for the role model.
 *
 * Finding: the role model was inconsistent three ways —
 *   * DB enum `user_role`       9 values
 *   * TypeScript union         20 values
 *   * `withAuth(...)` guards   17 values, 8 of them not in the enum
 * 113 guard slots across 79 route files were therefore not assignable
 * (`POST /users/{id}/roles` with `{"role":"ciso"}` → 22P02). Least privilege
 * could not be implemented: whoever needed e.g. ISMS approvals had to be
 * given `admin` — which amplified the effect of S02-02 and S02-03.
 *
 * From now on: this array is the only declaration. The TS type is derived
 * from it, the migration `0410_user_role_enum_single_source.sql` mirrors it
 * idempotently into the DB enum, and
 * `packages/shared/tests/role-model-consistency.test.ts` compares the TS
 * list, the DB enum and the actual guard usage in the route tree. Drift turns
 * the test red — exactly the state that went unnoticed here.
 *
 * Order = `enumsortorder` of the DB enum.
 */
export const USER_ROLES = [
  "admin",
  "risk_manager",
  "control_owner",
  "auditor",
  "dpo",
  "process_owner",
  "viewer",
  "whistleblowing_officer",
  "compliance_officer",
  "ciso",
  "bcm_manager",
  "contract_manager",
  // S06-12: dead code until 0410, because the enum value was missing.
  "quality_manager",
  "security_analyst",
  "department_head",
  "external_auditor",
  "esg_manager",
  "esg_contributor",
  // S07-22: was missing from the enum, although the middleware's HinSchG
  // isolation explicitly checks for it.
  "ombudsperson",
  // #WAVE19-MAR-P0-02: vendor_manager is the procurement-side counterpart to
  // contract_manager.
  "vendor_manager",
] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** Runtime check (requests, SCIM, SSO group mapping, invitations). */
export function isUserRole(value: unknown): value is UserRole {
  return (
    typeof value === "string" &&
    (USER_ROLES as readonly string[]).includes(value)
  );
}

export const LINES_OF_DEFENSE = ["first", "second", "third"] as const;
export type LineOfDefense = (typeof LINES_OF_DEFENSE)[number];

export interface Organization {
  id: string;
  name: string;
  shortName?: string;
  type: OrgType;
  country: string;
  isEu: boolean;
  parentOrgId?: string;
  hierarchyLevel?: number;
  hierarchyPath?: string;
}

export interface UserWithRoles {
  id: string;
  email: string;
  name: string;
  roles: { orgId: string; role: UserRole; lineOfDefense?: LineOfDefense }[];
}

export type TaskStatus =
  "open" | "in_progress" | "done" | "overdue" | "cancelled";
export type TaskPriority = "low" | "medium" | "high" | "critical";

export interface Task {
  id: string;
  orgId: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId?: string;
  dueDate?: string;
  sourceEntityType?: string;
  sourceEntityId?: string;
  createdAt: string;
}

export type InvitationStatus = "pending" | "accepted" | "expired" | "revoked";

export interface Invitation {
  id: string;
  orgId: string;
  email: string;
  role: UserRole;
  lineOfDefense?: LineOfDefense;
  token: string;
  status: InvitationStatus;
  invitedBy?: string;
  expiresAt: string;
  acceptedAt?: string;
  createdAt: string;
  updatedAt: string;
}
