// BCMS BCP state machine
//
// Reference: docs/assessment-plans/02-bcms-assessment-plan.md §3.5 + §8
// Gates B3 (strategy selected) - B6 (publish).
//
// DB enum `bcp_status`: draft | in_review | approved | published | archived | superseded

import type { BcpStatus } from "../types/bcms";
export type { BcpStatus };

export const BCP_ALLOWED_TRANSITIONS: Record<BcpStatus, BcpStatus[]> = {
  draft: ["in_review", "archived"],
  in_review: ["approved", "draft"],
  approved: ["published", "in_review", "archived"],
  published: ["superseded", "archived"],
  superseded: ["archived"],
  archived: [],
};

export interface Blocker {
  code: string;
  /** English explanation; pages translate by `code` (with `params`). */
  message: string;
  /** Values the message interpolates, for translating by code. */
  params?: Record<string, string | number>;
  gate: string;
  severity: "error" | "warning";
}

export interface BcpSnapshot {
  status: BcpStatus;
  title: string | null;
  scope: string | null;
  activationCriteria: string | null;
  bcManagerId: string | null;
  processIds: string[] | null;
  procedureCount: number;
  resourceCount: number;
  approvedBy: string | null;
  approvedAt: Date | string | null;
  publishedAt: Date | string | null;
}

/** B3: Draft -> In-Review -- at least 3 procedures + resources + manager */
export function validateBcpGate3Review(snapshot: BcpSnapshot): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.title || snapshot.title.trim().length === 0) {
    blockers.push({
      code: "missing_title",
      message: "The BCP needs a title.",
      gate: "B3",
      severity: "error",
    });
  }

  if (!snapshot.scope || snapshot.scope.trim().length < 50) {
    blockers.push({
      code: "scope_too_short",
      message: "The scope statement must be at least 50 characters long.",
      gate: "B3",
      severity: "error",
    });
  }

  if (
    !snapshot.activationCriteria ||
    snapshot.activationCriteria.trim().length < 30
  ) {
    blockers.push({
      code: "missing_activation_criteria",
      message: "Activation criteria must be defined (at least 30 characters).",
      gate: "B3",
      severity: "error",
    });
  }

  if (!snapshot.bcManagerId) {
    blockers.push({
      code: "missing_bc_manager",
      message: "A BC manager must be assigned.",
      gate: "B3",
      severity: "error",
    });
  }

  if (snapshot.procedureCount < 3) {
    blockers.push({
      code: "too_few_procedures",
      message: `At least 3 bcp_procedure entries are required (currently: ${snapshot.procedureCount}).`,
      params: { count: snapshot.procedureCount },
      gate: "B3",
      severity: "error",
    });
  }

  if (snapshot.resourceCount === 0) {
    blockers.push({
      code: "no_resources",
      message: "At least 1 bcp_resource should be documented.",
      gate: "B3",
      severity: "warning",
    });
  }

  if (!snapshot.processIds || snapshot.processIds.length === 0) {
    blockers.push({
      code: "no_processes_linked",
      message: "The BCP should reference at least one process.",
      gate: "B3",
      severity: "warning",
    });
  }

  return blockers;
}

/** B5: Review -> Approved -- approver (role='risk_manager' or 'admin') */
export function validateBcpGate5Approval(
  snapshot: BcpSnapshot,
  approverUserId: string | null,
): Blocker[] {
  const blockers: Blocker[] = [];

  if (!approverUserId) {
    blockers.push({
      code: "missing_approver",
      message: "An approver must be given.",
      gate: "B5",
      severity: "error",
    });
  }

  // Repeat the B3 checks as hard gates (nobody approves a BCP with missing procedures)
  const b3 = validateBcpGate3Review(snapshot);
  for (const b of b3) {
    if (b.severity === "error") {
      blockers.push({ ...b, gate: "B5" });
    }
  }

  return blockers;
}

/** B6: Approved -> Published -- additionally PDF export + physical storage documentation */
export interface PublishContext {
  reportDocumentId: string | null;
  physicalStorageLocation: string | null;
}

export function validateBcpGate6Publish(
  snapshot: BcpSnapshot,
  ctx: PublishContext,
): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.approvedBy || !snapshot.approvedAt) {
    blockers.push({
      code: "not_approved",
      message:
        "The BCP must be approved (status='approved') before it can be published.",
      gate: "B6",
      severity: "error",
    });
  }

  if (!ctx.reportDocumentId) {
    blockers.push({
      code: "missing_pdf_export",
      message:
        "The PDF export (report_document_id) is missing -- an offline copy is mandatory before publishing.",
      gate: "B6",
      severity: "error",
    });
  }

  if (
    !ctx.physicalStorageLocation ||
    ctx.physicalStorageLocation.trim().length < 10
  ) {
    blockers.push({
      code: "missing_physical_storage",
      message:
        "Document the physical storage location (where the printed BCP copy is kept for offline cases).",
      gate: "B6",
      severity: "warning",
    });
  }

  return blockers;
}

export interface BcpTransitionRequest {
  currentStatus: BcpStatus;
  targetStatus: BcpStatus;
  snapshot: BcpSnapshot;
  approverUserId?: string | null;
  publishCtx?: PublishContext;
}

export interface BcpTransitionResult {
  allowed: boolean;
  blockers: Blocker[];
  updates?: Partial<BcpSnapshot>;
}

export function validateBcpTransition(
  req: BcpTransitionRequest,
): BcpTransitionResult {
  const { currentStatus, targetStatus, snapshot, approverUserId, publishCtx } =
    req;

  const allowed = BCP_ALLOWED_TRANSITIONS[currentStatus] ?? [];
  if (!allowed.includes(targetStatus)) {
    return {
      allowed: false,
      blockers: [
        {
          code: "invalid_transition",
          message: `Transition ${currentStatus} → ${targetStatus} not allowed. Allowed: ${allowed.join(", ") || "(none)"}.`,
          params: { from: currentStatus, to: targetStatus },
          gate: "state_machine",
          severity: "error",
        },
      ],
    };
  }

  let gateBlockers: Blocker[] = [];

  if (currentStatus === "draft" && targetStatus === "in_review") {
    gateBlockers = validateBcpGate3Review(snapshot);
  }

  if (currentStatus === "in_review" && targetStatus === "approved") {
    gateBlockers = validateBcpGate5Approval(snapshot, approverUserId ?? null);
  }

  if (currentStatus === "approved" && targetStatus === "published") {
    gateBlockers = validateBcpGate6Publish(
      snapshot,
      publishCtx ?? { reportDocumentId: null, physicalStorageLocation: null },
    );
  }

  if (gateBlockers.some((b) => b.severity === "error")) {
    return { allowed: false, blockers: gateBlockers };
  }

  return {
    allowed: true,
    blockers: gateBlockers,
    updates: { status: targetStatus },
  };
}
