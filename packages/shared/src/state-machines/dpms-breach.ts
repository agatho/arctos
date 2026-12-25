// DPMS breach state machine + GDPR Art. 33/34 72h timer
//
// Reference: docs/assessment-plans/03-dpms-assessment-plan.md §3.5
// DB enum `breach_status`: detected | assessing | notifying_dpa | notifying_individuals | remediation | closed

import type { BreachStatus } from "../types/dpms";
export type { BreachStatus };

export const BREACH_ALLOWED_TRANSITIONS: Record<BreachStatus, BreachStatus[]> =
  {
    detected: ["assessing"],
    assessing: ["notifying_dpa", "remediation", "closed"],
    notifying_dpa: ["notifying_individuals", "remediation"],
    notifying_individuals: ["remediation"],
    remediation: ["closed"],
    closed: [],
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

export interface BreachSnapshot {
  status: BreachStatus;
  title: string | null;
  description: string | null;
  severity: string | null;
  detectedAt: Date | string | null;
  dpaNotifiedAt: Date | string | null;
  individualsNotifiedAt: Date | string | null;
  isDpaNotificationRequired: boolean;
  isIndividualNotificationRequired: boolean;
  dataCategoriesAffected: string[] | null;
  estimatedRecordsAffected: number | null;
  containmentMeasures: string | null;
  remediationMeasures: string | null;
  /** [OP-523] Written reason for closing straight from the assessment. */
  closureReason?: string | null;
}

/** G9: Detected -> Assessing -- basic info recorded */
export function validateBreachGate9Assess(snapshot: BreachSnapshot): Blocker[] {
  const blockers: Blocker[] = [];
  if (!snapshot.title || snapshot.title.trim().length === 0) {
    blockers.push({
      code: "missing_title",
      message: "A breach title is required.",
      gate: "G9",
      severity: "error",
    });
  }
  if (!snapshot.detectedAt) {
    blockers.push({
      code: "missing_detected_at",
      message: "detectedAt must be set -- it starts the 72h timer.",
      gate: "G9",
      severity: "error",
    });
  }
  if (!snapshot.description || snapshot.description.trim().length < 50) {
    blockers.push({
      code: "description_too_short",
      message: "The description must be at least 50 characters long.",
      gate: "G9",
      severity: "error",
    });
  }
  return blockers;
}

/** G10: Assessing -> Notifying-DPA -- information required by Art. 33 */
export function validateBreachGate10NotifyDpa(
  snapshot: BreachSnapshot,
): Blocker[] {
  const blockers: Blocker[] = [];

  if (
    !snapshot.dataCategoriesAffected ||
    snapshot.dataCategoriesAffected.length === 0
  ) {
    blockers.push({
      code: "missing_data_categories",
      message: "Art. 33(3)(a): the data categories must be named.",
      gate: "G10",
      severity: "error",
    });
  }
  if (
    snapshot.estimatedRecordsAffected === null ||
    snapshot.estimatedRecordsAffected === undefined
  ) {
    blockers.push({
      code: "missing_records_count",
      message:
        "Art. 33(3)(a): the (estimated) number of affected records is required.",
      gate: "G10",
      severity: "error",
    });
  }
  if (
    !snapshot.containmentMeasures ||
    snapshot.containmentMeasures.trim().length < 30
  ) {
    blockers.push({
      code: "missing_containment",
      message: "Art. 33(3)(d): containment measures must be documented.",
      gate: "G10",
      severity: "error",
    });
  }

  // 72h check: if detected > 72h ago and not notified -> hard warning
  if (snapshot.detectedAt) {
    const detectedMs = new Date(snapshot.detectedAt).getTime();
    const hoursSince = (Date.now() - detectedMs) / (1000 * 60 * 60);
    if (hoursSince > 72) {
      blockers.push({
        code: "72h_deadline_exceeded",
        message: `Breach detected ${Math.floor(hoursSince)}h ago. The Art. 33(1) 72h deadline is exceeded -- the notification must give the reasons for the delay.`,
        params: { hours: Math.floor(hoursSince) },
        gate: "G10",
        severity: "warning",
      });
    }
  }

  return blockers;
}

/** G11: Notifying-DPA -> Notifying-Individuals -- Art. 34 threshold check */
export function validateBreachGate11NotifyIndividuals(
  snapshot: BreachSnapshot,
): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.dpaNotifiedAt) {
    blockers.push({
      code: "dpa_not_notified",
      message:
        "The DPA should be notified before the data subjects (good practice).",
      gate: "G11",
      severity: "warning",
    });
  }

  // Art. 34(1): "high risk" -> required. Threshold via severity proxy.
  if (snapshot.severity === "high" || snapshot.severity === "critical") {
    if (!snapshot.isIndividualNotificationRequired) {
      blockers.push({
        code: "high_severity_requires_individual_notification",
        message:
          "High/critical severity implies a high risk -- Art. 34(1) notification of the data subjects is required unless an Art. 34(3) exemption applies.",
        gate: "G11",
        severity: "warning",
      });
    }
  }

  return blockers;
}

/** G12: Remediation -> Closed -- RCA + Lessons */
export function validateBreachGate12Close(snapshot: BreachSnapshot): Blocker[] {
  const blockers: Blocker[] = [];
  if (
    !snapshot.remediationMeasures ||
    snapshot.remediationMeasures.trim().length < 50
  ) {
    blockers.push({
      code: "missing_remediation",
      message: "Remediation measures must be documented before closing.",
      gate: "G12",
      severity: "error",
    });
  }
  if (snapshot.isDpaNotificationRequired && !snapshot.dpaNotifiedAt) {
    blockers.push({
      code: "dpa_notification_required_but_missing",
      message:
        "DPA notification required but not made -- the breach cannot be closed.",
      gate: "G12",
      severity: "error",
    });
  }
  return blockers;
}

// ─── 72h timer helpers (Art. 33(1)) ───────────────────────────

export interface BreachDeadline {
  detectedAt: Date;
  deadlineAt: Date;
  now: Date;
  hoursRemaining: number;
  overdue: boolean;
  urgency: "green" | "yellow" | "orange" | "red";
}

export function computeBreachDeadline(
  detectedAt: Date,
  now: Date = new Date(),
): BreachDeadline {
  const HOUR_MS = 60 * 60 * 1000;
  const deadline = new Date(detectedAt.getTime() + 72 * HOUR_MS);
  const hoursRemaining = (deadline.getTime() - now.getTime()) / HOUR_MS;
  const overdue = hoursRemaining < 0;

  let urgency: "green" | "yellow" | "orange" | "red" = "green";
  if (overdue) urgency = "red";
  else if (hoursRemaining < 6) urgency = "red";
  else if (hoursRemaining < 24) urgency = "orange";
  else if (hoursRemaining < 48) urgency = "yellow";

  return {
    detectedAt,
    deadlineAt: deadline,
    now,
    hoursRemaining,
    overdue,
    urgency,
  };
}

export interface BreachTransitionRequest {
  currentStatus: BreachStatus;
  targetStatus: BreachStatus;
  snapshot: BreachSnapshot;
}

export interface BreachTransitionResult {
  allowed: boolean;
  blockers: Blocker[];
  updates?: Partial<BreachSnapshot>;
}

export function validateBreachTransition(
  req: BreachTransitionRequest,
): BreachTransitionResult {
  const { currentStatus, targetStatus, snapshot } = req;

  const allowed = BREACH_ALLOWED_TRANSITIONS[currentStatus] ?? [];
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
  if (currentStatus === "detected" && targetStatus === "assessing") {
    gateBlockers = validateBreachGate9Assess(snapshot);
  }
  if (currentStatus === "assessing" && targetStatus === "notifying_dpa") {
    gateBlockers = validateBreachGate10NotifyDpa(snapshot);
  }
  if (
    currentStatus === "notifying_dpa" &&
    targetStatus === "notifying_individuals"
  ) {
    gateBlockers = validateBreachGate11NotifyIndividuals(snapshot);
  }
  if (currentStatus === "remediation" && targetStatus === "closed") {
    gateBlockers = validateBreachGate12Close(snapshot);
  }
  // [OP-523] Closing without notification and remediation is documented
  // (Art. 33(5) GDPR): the reason is mandatory.
  if (
    currentStatus === "assessing" &&
    targetStatus === "closed" &&
    !snapshot.closureReason?.trim()
  ) {
    gateBlockers = [
      {
        code: "missing_closure_reason",
        message:
          "Art. 33(5) GDPR: closing a breach from the assessment needs a written reason.",
        gate: "G13",
        severity: "error",
      },
    ];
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
