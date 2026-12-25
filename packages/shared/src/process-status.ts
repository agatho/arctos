// Sprint 3: Process Status Transition Map
// Defines allowed transitions, role requirements, and comment requirements

import type { ProcessStatus } from "./types";

// ──────────────────────────────────────────────────────────────
// Status Transition Map
// ──────────────────────────────────────────────────────────────

export const PROCESS_STATUS_TRANSITIONS: Record<
  ProcessStatus,
  ProcessStatus[]
> = {
  draft: ["in_review"],
  in_review: ["approved", "draft"], // draft = rejection
  approved: ["published", "in_review"], // in_review = send back
  // B2.4 Release-Cycle: in_review = start re-approval of the working copy
  // (the last released version stays the current released version until
  // the working copy is approved again).
  published: ["archived", "in_review"],
  archived: [], // terminal state
};

// ──────────────────────────────────────────────────────────────
// Role-based Transition Permissions
// ──────────────────────────────────────────────────────────────

// [OP-523] Approving, rejecting and sending back belong to the second line
// (and admin). The auditor is the third line: it gives independent assurance
// on the process later and must not have approved it itself, so it holds
// none of these transitions.
const PROCESS_TRANSITION_ROLES: Record<string, string[]> = {
  "draft->in_review": ["process_owner", "admin"],
  "in_review->approved": ["admin", "risk_manager", "compliance_officer"],
  "in_review->draft": ["admin", "risk_manager", "compliance_officer"], // rejection
  "approved->published": ["admin"],
  "approved->in_review": ["admin", "risk_manager", "compliance_officer"], // send back
  "published->archived": ["admin"],
  "published->in_review": ["process_owner", "admin"], // B2.4: re-approval of working copy
};

// ──────────────────────────────────────────────────────────────
// Transitions Requiring Mandatory Comment
// ──────────────────────────────────────────────────────────────

export const TRANSITIONS_REQUIRING_COMMENT = [
  "in_review->approved",
  "in_review->draft",
  "approved->in_review",
];

// ──────────────────────────────────────────────────────────────
// Validation Function
// ──────────────────────────────────────────────────────────────

export function validateStatusTransition(
  currentStatus: ProcessStatus,
  targetStatus: ProcessStatus,
  userRole: string,
  isReviewer: boolean,
): { valid: boolean; error?: string } {
  const allowedTargets = PROCESS_STATUS_TRANSITIONS[currentStatus];
  if (!allowedTargets || !allowedTargets.includes(targetStatus)) {
    return {
      valid: false,
      error: `Cannot transition from ${currentStatus} to ${targetStatus}`,
    };
  }

  const transitionKey = `${currentStatus}->${targetStatus}`;
  const allowedRoles = PROCESS_TRANSITION_ROLES[transitionKey];
  if (!allowedRoles) {
    return {
      valid: false,
      error: `No roles defined for transition ${transitionKey}`,
    };
  }

  // Special case: reviewer can approve/reject even without explicit role.
  // [OP-523] Not in the auditor role: naming an auditor as reviewer does not
  // make the third line an approver.
  if (
    isReviewer &&
    userRole !== "auditor" &&
    (transitionKey === "in_review->approved" ||
      transitionKey === "in_review->draft")
  ) {
    return { valid: true };
  }

  if (!allowedRoles.includes(userRole)) {
    return {
      valid: false,
      error: `Role ${userRole} cannot perform transition ${transitionKey}`,
    };
  }

  return { valid: true };
}
