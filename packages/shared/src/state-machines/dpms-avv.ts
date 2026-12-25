// DPMS AVV / Processor-Agreement Helpers (GDPR Art. 28)
//
// processorAgreement has no dedicated pgEnum for its status -- we work with
// varchar + a type of our own for consistent validation.

export type AvvAgreementStatus =
  "pending" | "negotiated" | "signed" | "active" | "expired" | "terminated";

export const AVV_ALLOWED_TRANSITIONS: Record<
  AvvAgreementStatus,
  AvvAgreementStatus[]
> = {
  pending: ["negotiated", "terminated"],
  negotiated: ["signed", "pending", "terminated"],
  signed: ["active", "terminated"],
  active: ["expired", "terminated"],
  expired: ["active", "terminated"], // reactivation after renewal
  terminated: [],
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

export interface AvvSnapshot {
  agreementStatus: AvvAgreementStatus;
  processorName: string | null;
  processorDpoContact: string | null;
  processingActivities: unknown;
  agreementDocumentId: string | null;
  effectiveDate: string | null;
  expiryDate: string | null;
  reviewDate: string | null;
  overallComplianceStatus: string | null;
}

/** AVV activation gate: Art. 28(3) mandatory contents */
export function validateAvvGateActivate(snapshot: AvvSnapshot): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.processorName) {
    blockers.push({
      code: "missing_processor",
      message: "The processor name must be set.",
      gate: "AVV-1",
      severity: "error",
    });
  }

  if (!snapshot.processorDpoContact) {
    blockers.push({
      code: "missing_dpo_contact",
      message: "Art. 28(3)(h): the processor's DPO contact must be documented.",
      gate: "AVV-1",
      severity: "error",
    });
  }

  if (
    !Array.isArray(snapshot.processingActivities) ||
    (snapshot.processingActivities as unknown[]).length === 0
  ) {
    blockers.push({
      code: "missing_processing_activities",
      message: "Art. 28(3)(a): the processing activities must be named.",
      gate: "AVV-1",
      severity: "error",
    });
  }

  if (!snapshot.agreementDocumentId) {
    blockers.push({
      code: "missing_agreement_document",
      message: "The signed agreement document must be linked.",
      gate: "AVV-1",
      severity: "error",
    });
  }

  if (!snapshot.effectiveDate) {
    blockers.push({
      code: "missing_effective_date",
      message: "effectiveDate must be set.",
      gate: "AVV-1",
      severity: "error",
    });
  }

  if (!snapshot.expiryDate) {
    blockers.push({
      code: "missing_expiry_date",
      message: "expiryDate recommended -- it triggers the automatic review.",
      gate: "AVV-1",
      severity: "warning",
    });
  }

  return blockers;
}

export interface AvvTransitionRequest {
  currentStatus: AvvAgreementStatus;
  targetStatus: AvvAgreementStatus;
  snapshot: AvvSnapshot;
}

export interface AvvTransitionResult {
  allowed: boolean;
  blockers: Blocker[];
  updates?: Partial<AvvSnapshot>;
}

export function validateAvvTransition(
  req: AvvTransitionRequest,
): AvvTransitionResult {
  const { currentStatus, targetStatus, snapshot } = req;

  const allowed = AVV_ALLOWED_TRANSITIONS[currentStatus] ?? [];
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
  if (currentStatus === "signed" && targetStatus === "active") {
    gateBlockers = validateAvvGateActivate(snapshot);
  }

  if (gateBlockers.some((b) => b.severity === "error")) {
    return { allowed: false, blockers: gateBlockers };
  }

  return {
    allowed: true,
    blockers: gateBlockers,
    updates: { agreementStatus: targetStatus },
  };
}

// ─── AVV review helper ──────────────────────────────────────────

export interface AvvReviewStatus {
  daysSinceLastReview: number | null;
  overdueForReview: boolean;
  daysUntilExpiry: number | null;
  expiringSoon: boolean; // < 90 days
}

export function checkAvvReviewStatus(
  reviewDate: Date | null,
  expiryDate: Date | null,
  now: Date = new Date(),
): AvvReviewStatus {
  const DAY_MS = 24 * 60 * 60 * 1000;

  const daysSinceLastReview = reviewDate
    ? Math.floor((now.getTime() - reviewDate.getTime()) / DAY_MS)
    : null;

  const overdueForReview =
    daysSinceLastReview !== null && daysSinceLastReview > 365;

  const daysUntilExpiry = expiryDate
    ? Math.floor((expiryDate.getTime() - now.getTime()) / DAY_MS)
    : null;

  const expiringSoon =
    daysUntilExpiry !== null && daysUntilExpiry >= 0 && daysUntilExpiry < 90;

  return {
    daysSinceLastReview,
    overdueForReview,
    daysUntilExpiry,
    expiringSoon,
  };
}
