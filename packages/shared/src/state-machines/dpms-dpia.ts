// DPMS DPIA state machine (GDPR Art. 35)
//
// Reference: docs/assessment-plans/03-dpms-assessment-plan.md §3.3
// DB enum `dpia_status`: draft | in_progress | completed | pending_dpo_review | approved | rejected

import type { DpiaStatus } from "../types/dpms";
export type { DpiaStatus };

export const DPIA_ALLOWED_TRANSITIONS: Record<DpiaStatus, DpiaStatus[]> = {
  draft: ["in_progress"],
  // [OP-523] The only way out of an assessment in progress is the DPO's
  // review; `completed` is a legacy status nothing reaches any more
  // (migration 0530 moved its rows to pending_dpo_review).
  in_progress: ["pending_dpo_review"],
  completed: [],
  pending_dpo_review: ["approved", "rejected", "in_progress"],
  approved: ["in_progress"], // re-assessment after a process change
  rejected: ["in_progress"],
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

export interface DpiaSnapshot {
  status: DpiaStatus;
  title: string | null;
  processingDescription: string | null;
  necessityAssessment: string | null;
  systematicDescription: string | null;
  dataCategories: string[] | null;
  dataSubjectCategories: string[] | null;
  riskCount: number;
  measureCount: number;
  mitigatedRiskCount: number;
  dpoOpinion: string | null;
  consultationDate: string | null;
  residualRiskSignOffId: string | null;
  priorConsultationRequired: boolean;
}

/** G3a: Draft -> In-Progress -- basics set */
export function validateDpiaGate3Start(snapshot: DpiaSnapshot): Blocker[] {
  const blockers: Blocker[] = [];
  if (!snapshot.title || snapshot.title.trim().length === 0) {
    blockers.push({
      code: "missing_title",
      message: "The DPIA needs a title.",
      gate: "G3a",
      severity: "error",
    });
  }
  if (
    !snapshot.processingDescription ||
    snapshot.processingDescription.trim().length < 50
  ) {
    blockers.push({
      code: "processing_description_too_short",
      message:
        "The processing description must be at least 50 characters long.",
      gate: "G3a",
      severity: "error",
    });
  }
  return blockers;
}

/** G3b: In-Progress -> Completed -- Art. 35(7)(a-d) contents + risks + measures */
export function validateDpiaGate3Complete(snapshot: DpiaSnapshot): Blocker[] {
  const blockers: Blocker[] = [];

  if (
    !snapshot.systematicDescription ||
    snapshot.systematicDescription.trim().length < 100
  ) {
    blockers.push({
      code: "missing_systematic_description",
      message:
        "Art. 35(7)(a): the systematic description must be at least 100 characters long.",
      gate: "G3b",
      severity: "error",
    });
  }
  if (
    !snapshot.necessityAssessment ||
    snapshot.necessityAssessment.trim().length < 50
  ) {
    blockers.push({
      code: "missing_necessity_assessment",
      message:
        "Art. 35(7)(b): a necessity and proportionality assessment is required.",
      gate: "G3b",
      severity: "error",
    });
  }
  if (!snapshot.dataCategories || snapshot.dataCategories.length === 0) {
    blockers.push({
      code: "missing_data_categories",
      message: "At least 1 dataCategory must be documented.",
      gate: "G3b",
      severity: "error",
    });
  }
  if (
    !snapshot.dataSubjectCategories ||
    snapshot.dataSubjectCategories.length === 0
  ) {
    blockers.push({
      code: "missing_subject_categories",
      message: "At least 1 dataSubjectCategory must be documented.",
      gate: "G3b",
      severity: "error",
    });
  }
  if (snapshot.riskCount === 0) {
    blockers.push({
      code: "no_risks",
      message: "Art. 35(7)(c): at least 1 dpia_risk must be identified.",
      gate: "G3b",
      severity: "error",
    });
  }
  if (snapshot.measureCount === 0) {
    blockers.push({
      code: "no_measures",
      message: "Art. 35(7)(d): at least 1 dpia_measure must be designed.",
      gate: "G3b",
      severity: "error",
    });
  }
  if (
    snapshot.riskCount > 0 &&
    snapshot.mitigatedRiskCount / snapshot.riskCount < 0.8
  ) {
    blockers.push({
      code: "insufficient_mitigation",
      message: `Only ${snapshot.mitigatedRiskCount}/${snapshot.riskCount} risks have measures. At least 80% coverage is required before completion.`,
      params: {
        mitigated: snapshot.mitigatedRiskCount,
        total: snapshot.riskCount,
      },
      gate: "G3b",
      severity: "warning",
    });
  }
  return blockers;
}

/** G3c: Pending_Dpo_Review -> Approved -- DPO opinion + sign-off */
export function validateDpiaGate3Approve(snapshot: DpiaSnapshot): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.dpoOpinion || snapshot.dpoOpinion.trim().length < 50) {
    blockers.push({
      code: "missing_dpo_opinion",
      message: "The DPO opinion must be documented (Art. 35(2)).",
      gate: "G3c",
      severity: "error",
    });
  }

  if (!snapshot.residualRiskSignOffId) {
    blockers.push({
      code: "missing_sign_off",
      message: "A residual-risk sign-off (approver) is required.",
      gate: "G3c",
      severity: "error",
    });
  }

  if (snapshot.priorConsultationRequired && !snapshot.consultationDate) {
    blockers.push({
      code: "prior_consultation_overdue",
      message: "Prior consultation (Art. 36) required but not yet made.",
      gate: "G3c",
      severity: "error",
    });
  }

  return blockers;
}

export interface DpiaTransitionRequest {
  currentStatus: DpiaStatus;
  targetStatus: DpiaStatus;
  snapshot: DpiaSnapshot;
}

export interface DpiaTransitionResult {
  allowed: boolean;
  blockers: Blocker[];
  updates?: Partial<DpiaSnapshot>;
}

export function validateDpiaTransition(
  req: DpiaTransitionRequest,
): DpiaTransitionResult {
  const { currentStatus, targetStatus, snapshot } = req;

  const allowed = DPIA_ALLOWED_TRANSITIONS[currentStatus] ?? [];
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
  if (currentStatus === "draft" && targetStatus === "in_progress") {
    gateBlockers = validateDpiaGate3Start(snapshot);
  }
  if (
    currentStatus === "in_progress" &&
    targetStatus === "pending_dpo_review"
  ) {
    gateBlockers = validateDpiaGate3Complete(snapshot);
  }
  if (currentStatus === "pending_dpo_review" && targetStatus === "approved") {
    gateBlockers = validateDpiaGate3Approve(snapshot);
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
