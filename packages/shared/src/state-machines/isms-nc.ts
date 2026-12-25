// ISMS Nonconformity & Corrective Action State Machines
//
// Reference: ISO/IEC 27001:2022 clause 10.1 — nonconformity and corrective action
// CAP requirements from REQ-ISMS-031, REQ-ISMS-032, REQ-ISMS-034 (see
// docs/isms-bcms/05-requirements-catalog.md).
//
// DB columns:
//   isms_nonconformity.status: varchar(30)
//     allowed values (according to the schema comment):
//     open | analysis | action_planned | in_progress | verification | closed | reopened
//   isms_corrective_action.status: varchar(30)
//     allowed values:
//     planned | in_progress | completed | verified | closed | failed
//
// This state machine adds type-safe transition validation to the text-based
// columns. The API layer (PUT /api/v1/isms/nonconformities/[id]) uses
// `validateNcTransition()` and `assertCanCloseNc()` before the update.

// ──────────────────────────────────────────────────────────────
// Nonconformity (NC) — Status & Transitions
// ──────────────────────────────────────────────────────────────

export const NC_STATUSES = [
  "open",
  "analysis",
  "action_planned",
  "in_progress",
  "verification",
  "closed",
  "reopened",
] as const;
export type NcStatus = (typeof NC_STATUSES)[number];

/**
 * ISO 27001 §10.1 workflow sequence:
 *
 *   open → analysis → action_planned → in_progress → verification → closed
 *                                                                   ↓
 *                                                                  reopened → analysis
 *
 * Backward jumps allowed between analysis ↔ action_planned ↔ in_progress
 * (for iterative correction). Closure stays one-way.
 */
export const NC_ALLOWED_TRANSITIONS: Record<NcStatus, NcStatus[]> = {
  open: ["analysis"],
  analysis: ["action_planned", "open"],
  action_planned: ["in_progress", "analysis"],
  in_progress: ["verification", "action_planned"],
  verification: ["closed", "in_progress"],
  closed: ["reopened"],
  reopened: ["analysis"],
};

export interface NcTransitionInput {
  from: NcStatus;
  to: NcStatus;
}

export interface NcTransitionResult {
  ok: boolean;
  reason?: string;
}

export function isNcStatus(value: unknown): value is NcStatus {
  return (
    typeof value === "string" &&
    (NC_STATUSES as readonly string[]).includes(value)
  );
}

export function validateNcTransition(
  input: NcTransitionInput,
): NcTransitionResult {
  const { from, to } = input;
  if (from === to) {
    return { ok: true };
  }
  const allowed = NC_ALLOWED_TRANSITIONS[from];
  if (!allowed) {
    return { ok: false, reason: `Unknown source status: ${from}` };
  }
  if (!allowed.includes(to)) {
    return {
      ok: false,
      reason: `Transition ${from} → ${to} not allowed. Allowed targets: ${allowed.join(", ") || "(none)"}.`,
    };
  }
  return { ok: true };
}

// ──────────────────────────────────────────────────────────────
// Corrective Action (CA) — Status & Transitions
// ──────────────────────────────────────────────────────────────

export const CA_STATUSES = [
  "planned",
  "in_progress",
  "completed",
  "verified",
  "closed",
  "failed",
] as const;
export type CaStatus = (typeof CA_STATUSES)[number];

/**
 * ISO 27001 §10.1 e/f — verification + effectiveness review mandatory.
 *
 *   planned → in_progress → completed → verified → closed
 *                                          ↓
 *                                        failed → in_progress
 *
 * `failed` marks a failed effectiveness review (REQ-ISMS-032).
 * `closed` requires prior `verified` AND verificationResult=effective
 * (checked in `assertCanCloseNc()` together with the NC closure).
 */
export const CA_ALLOWED_TRANSITIONS: Record<CaStatus, CaStatus[]> = {
  planned: ["in_progress", "failed"],
  in_progress: ["completed", "failed", "planned"],
  completed: ["verified", "failed"],
  verified: ["closed", "failed"],
  closed: [],
  failed: ["in_progress"],
};

export function isCaStatus(value: unknown): value is CaStatus {
  return (
    typeof value === "string" &&
    (CA_STATUSES as readonly string[]).includes(value)
  );
}

export function validateCaTransition(input: {
  from: CaStatus;
  to: CaStatus;
}): NcTransitionResult {
  const { from, to } = input;
  if (from === to) return { ok: true };
  const allowed = CA_ALLOWED_TRANSITIONS[from];
  if (!allowed) {
    return { ok: false, reason: `Unknown source status: ${from}` };
  }
  if (!allowed.includes(to)) {
    return {
      ok: false,
      reason: `Transition ${from} → ${to} not allowed. Allowed targets: ${allowed.join(", ") || "(none)"}.`,
    };
  }
  return { ok: true };
}

// ──────────────────────────────────────────────────────────────
// Closure preconditions — REQ-ISMS-032
// ──────────────────────────────────────────────────────────────

/**
 * ISO 27001 §10.1 g — evaluating effectiveness is a mandatory step before
 * closing a nonconformity.
 *
 * An NC may only be moved to the status `closed` if at least one of the
 * associated corrective actions:
 *   1. has been verified (`status='verified'` OR `closed`), AND
 *   2. has passed the effectiveness review
 *      (`verification_result='effective'`).
 *
 * `assertCanCloseNc` processes a snapshot of the mapped CAs and returns a
 * result including a human-readable reason.
 */
export interface CorrectiveActionSnapshot {
  status: CaStatus;
  verificationResult: string | null;
  verifiedAt: string | null | Date;
  effectivenessReviewDate: string | null | Date;
  effectivenessRating: string | null;
}

export interface CloseAssertion {
  ok: boolean;
  reason?: string;
}

export function assertCanCloseNc(
  actions: CorrectiveActionSnapshot[],
): CloseAssertion {
  if (actions.length === 0) {
    return {
      ok: false,
      reason:
        "Cannot close NC: at least one corrective action is required (ISO 27001 §10.1 d).",
    };
  }
  const verifiedEffective = actions.find(
    (a) =>
      (a.status === "verified" || a.status === "closed") &&
      a.verificationResult === "effective",
  );
  if (!verifiedEffective) {
    return {
      ok: false,
      reason:
        "Cannot close NC: at least one corrective action must be verified with verification_result='effective' (ISO 27001 §10.1 g).",
    };
  }
  // An effectiveness review is recommended as a follow-up check — we make it
  // mandatory when the NC has severity=major (the input parameter is passed
  // optionally via the overload variant).
  return { ok: true };
}

/**
 * Strict variant for major NCs — additionally requires an effectiveness
 * review entry (date + rating).
 */
export function assertCanCloseMajorNc(
  actions: CorrectiveActionSnapshot[],
): CloseAssertion {
  const base = assertCanCloseNc(actions);
  if (!base.ok) return base;
  const withEffectiveness = actions.find(
    (a) =>
      a.effectivenessReviewDate &&
      a.effectivenessRating &&
      ["effective", "fully_effective"].includes(a.effectivenessRating),
  );
  if (!withEffectiveness) {
    return {
      ok: false,
      reason:
        "Cannot close major NC: effectiveness review with positive rating required (ISO 27001 §10.1 g, applied for major NCs).",
    };
  }
  return { ok: true };
}
