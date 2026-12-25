// DPMS DSR state machine + GDPR Art. 12(3) 30-Day-Timer
//
// Reference: docs/assessment-plans/03-dpms-assessment-plan.md §3.4 + §8 G6-G8
// DB enum `dsr_status`: received | verified | processing | response_sent | closed | rejected

import type { DsrStatus } from "../types/dpms";
export type { DsrStatus };

export const DSR_ALLOWED_TRANSITIONS: Record<DsrStatus, DsrStatus[]> = {
  received: ["verified", "rejected"],
  verified: ["processing", "rejected"],
  processing: ["response_sent", "rejected"],
  response_sent: ["closed"],
  closed: [],
  // [OP-523] Reopen (e.g. identity proven later) or close.
  rejected: ["received", "closed"],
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

export interface DsrSnapshot {
  status: DsrStatus;
  requestType: string | null;
  subjectName: string | null;
  subjectEmail: string | null;
  receivedAt: Date | string | null;
  deadline: Date | string | null;
  verifiedAt: Date | string | null;
  respondedAt: Date | string | null;
  closedAt: Date | string | null;
  handlerId: string | null;
  responseArtifactsCount: number;
  identityVerificationDocumented: boolean;
  article19NotificationsSent: boolean;
  extensionApplied: boolean;
}

/** G6: Received -> Verified -- identity verification Art. 12(6) */
export function validateDsrGate6Verify(snapshot: DsrSnapshot): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.subjectEmail && !snapshot.subjectName) {
    blockers.push({
      code: "missing_subject_identity",
      message: "The subject's name or email is required.",
      gate: "G6",
      severity: "error",
    });
  }

  if (!snapshot.identityVerificationDocumented) {
    blockers.push({
      code: "identity_not_verified",
      message:
        "The identity verification must be documented (Art. 12(6)) before any data is shared.",
      gate: "G6",
      severity: "error",
    });
  }

  return blockers;
}

/** G7: Processing -> Response-Sent -- handler + artifacts */
export function validateDsrGate7Response(snapshot: DsrSnapshot): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.handlerId) {
    blockers.push({
      code: "missing_handler",
      message: "A handler (user) must be assigned.",
      gate: "G7",
      severity: "error",
    });
  }

  // Certain request types need response artifacts
  const needsArtifacts =
    snapshot.requestType === "access" || snapshot.requestType === "portability";
  if (needsArtifacts && snapshot.responseArtifactsCount === 0) {
    blockers.push({
      code: "missing_response_artifacts",
      message: `Request type '${snapshot.requestType}' needs at least 1 response artifact (a dsr_activity with an artifact reference).`,
      params: { requestType: snapshot.requestType ?? "" },
      gate: "G7",
      severity: "error",
    });
  }

  return blockers;
}

/** G8: Response-Sent -> Closed -- 30-day deadline met */
export function validateDsrGate8Close(snapshot: DsrSnapshot): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.respondedAt) {
    blockers.push({
      code: "no_response_sent",
      message:
        "The response has not been marked as sent (respondedAt is missing).",
      gate: "G8",
      severity: "error",
    });
  }

  // Art. 19 notification check for rectification/erasure/restriction
  const needsArticle19 =
    snapshot.requestType === "erasure" ||
    snapshot.requestType === "restriction";
  if (needsArticle19 && !snapshot.article19NotificationsSent) {
    blockers.push({
      code: "article_19_missing",
      message:
        "The Art. 19 notification of recipients (for erasure/restriction) is not documented.",
      gate: "G8",
      severity: "warning",
    });
  }

  // 30-day deadline check
  if (snapshot.receivedAt && snapshot.respondedAt) {
    const received = new Date(snapshot.receivedAt);
    const responded = new Date(snapshot.respondedAt);
    const diffDays =
      (responded.getTime() - received.getTime()) / (1000 * 60 * 60 * 24);
    if (diffDays > 30 && !snapshot.extensionApplied) {
      blockers.push({
        code: "deadline_exceeded_without_extension",
        message: `Response after ${Math.ceil(diffDays)} days -- the Art. 12(3) deadline is 30 days. An extension must be documented.`,
        params: { days: Math.ceil(diffDays) },
        gate: "G8",
        severity: "error",
      });
    }
    if (diffDays > 90) {
      blockers.push({
        code: "deadline_hard_exceeded",
        message: `Response after ${Math.ceil(diffDays)} days -- even with an extension the maximum is 90 days (3 months). Art. 12(3) violated.`,
        params: { days: Math.ceil(diffDays) },
        gate: "G8",
        severity: "error",
      });
    }
  }

  return blockers;
}

// ─── DSR deadline helpers ─────────────────────────────────────

export interface DsrDeadline {
  receivedAt: Date;
  standardDeadline: Date; // +30 days
  extendedDeadline: Date; // +90 days
  now: Date;
  daysRemaining: number;
  daysExtendedRemaining: number;
  standardOverdue: boolean;
  extendedOverdue: boolean;
  urgency: "green" | "yellow" | "orange" | "red";
}

export function computeDsrDeadline(
  receivedAt: Date,
  now: Date = new Date(),
): DsrDeadline {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const standard = new Date(receivedAt.getTime() + 30 * DAY_MS);
  const extended = new Date(receivedAt.getTime() + 90 * DAY_MS);

  const daysRemaining = Math.ceil(
    (standard.getTime() - now.getTime()) / DAY_MS,
  );
  const daysExtendedRemaining = Math.ceil(
    (extended.getTime() - now.getTime()) / DAY_MS,
  );

  const standardOverdue = now.getTime() > standard.getTime();
  const extendedOverdue = now.getTime() > extended.getTime();

  let urgency: "green" | "yellow" | "orange" | "red" = "green";
  if (extendedOverdue) urgency = "red";
  else if (standardOverdue) urgency = "orange";
  else if (daysRemaining <= 3) urgency = "red";
  else if (daysRemaining <= 7) urgency = "orange";
  else if (daysRemaining <= 14) urgency = "yellow";

  return {
    receivedAt,
    standardDeadline: standard,
    extendedDeadline: extended,
    now,
    daysRemaining,
    daysExtendedRemaining,
    standardOverdue,
    extendedOverdue,
    urgency,
  };
}

export interface DsrTransitionRequest {
  currentStatus: DsrStatus;
  targetStatus: DsrStatus;
  snapshot: DsrSnapshot;
}

export interface DsrTransitionResult {
  allowed: boolean;
  blockers: Blocker[];
  updates?: Partial<DsrSnapshot>;
}

export function validateDsrTransition(
  req: DsrTransitionRequest,
): DsrTransitionResult {
  const { currentStatus, targetStatus, snapshot } = req;

  const allowed = DSR_ALLOWED_TRANSITIONS[currentStatus] ?? [];
  if (!allowed.includes(targetStatus)) {
    return {
      allowed: false,
      blockers: [
        {
          code: "invalid_transition",
          message: `Transition ${currentStatus} → ${targetStatus} not allowed.`,
          params: { from: currentStatus, to: targetStatus },
          gate: "state_machine",
          severity: "error",
        },
      ],
    };
  }

  let gateBlockers: Blocker[] = [];
  if (currentStatus === "received" && targetStatus === "verified") {
    gateBlockers = validateDsrGate6Verify(snapshot);
  }
  if (currentStatus === "processing" && targetStatus === "response_sent") {
    gateBlockers = validateDsrGate7Response(snapshot);
  }
  if (currentStatus === "response_sent" && targetStatus === "closed") {
    gateBlockers = validateDsrGate8Close(snapshot);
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
