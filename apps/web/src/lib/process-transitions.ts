// [OP-523] Which status transitions the process page offers.
//
// Exactly those PUT /api/v1/processes/:id/status would accept: the route
// admits STATUS_ROUTE_ROLES (its withAuth list) and then allows the move when
// any role held in the organisation passes validateStatusTransition. The
// auditor (third line) is not among them and approves nothing.

import {
  PROCESS_STATUS_TRANSITIONS,
  validateStatusTransition,
  type ProcessStatus,
} from "@grc/shared";

/** Mirrors withAuth(...) of PUT /api/v1/processes/:id/status. */
const STATUS_ROUTE_ROLES: readonly string[] = [
  "admin",
  "process_owner",
  "risk_manager",
  "compliance_officer",
];

export function offeredProcessTransitions(
  status: ProcessStatus,
  orgRoles: readonly string[],
  isReviewer: boolean,
): ProcessStatus[] {
  if (!orgRoles.some((r) => STATUS_ROUTE_ROLES.includes(r))) return [];
  const targets = PROCESS_STATUS_TRANSITIONS[status] ?? [];
  return targets.filter((target) =>
    orgRoles.some(
      (role) =>
        validateStatusTransition(status, target, role, isReviewer).valid,
    ),
  );
}
