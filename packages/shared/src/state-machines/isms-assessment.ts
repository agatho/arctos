// ISMS Assessment State-Machine
//
// Reference: docs/assessment-plans/01-isms-assessment-plan.md Section 8
// workflow gates G1-G8.
//
// The DB enum (`assessment_status`) has 5 values: planning | in_progress |
// review | completed | cancelled. The assessment plan spec fans that out
// into 8 logical phases (setup, framework select, risk assessment, control
// eval, gap analysis, treatment, reporting, follow-up), which are mapped
// WITHIN the 5 enum values via `completionPercentage` + gate validators.
//
// This state machine:
//   - Enumerates allowed transitions
//   - Checks gate conditions before transitions
//   - Returns structured blockers (for UI feedback)

import type { AssessmentStatus } from "../types/isms";
export type { AssessmentStatus };

export type AssessmentPhase =
  | "setup"
  | "framework_select"
  | "risk_assessment"
  | "control_evaluation"
  | "gap_analysis"
  | "treatment"
  | "reporting"
  | "follow_up";

// Phase-to-status mapping: which phase is active at which enum status
export function phaseForStatus(
  status: AssessmentStatus,
  completionPercentage: number,
): AssessmentPhase {
  if (status === "cancelled") return "setup";
  if (status === "completed") return "follow_up";
  if (status === "review") return "reporting";

  // Within "planning" + "in_progress", split by completion %:
  if (status === "planning") {
    return completionPercentage < 50 ? "setup" : "framework_select";
  }
  // status === "in_progress"
  if (completionPercentage < 20) return "framework_select";
  if (completionPercentage < 50) return "risk_assessment";
  if (completionPercentage < 80) return "control_evaluation";
  if (completionPercentage < 95) return "gap_analysis";
  return "treatment";
}

// Allowed status transitions. Every transition needs a gate validation (see
// validateTransition). In addition, it is possible to return to the same
// status "in_progress" (status-idempotent).
export const ALLOWED_TRANSITIONS: Record<AssessmentStatus, AssessmentStatus[]> =
  {
    planning: ["in_progress", "cancelled"],
    in_progress: ["review", "cancelled"],
    review: ["in_progress", "completed", "cancelled"],
    completed: [],
    cancelled: [],
  };

export interface AssessmentSnapshot {
  status: AssessmentStatus;
  completionPercentage: number;
  name: string | null;
  description: string | null;
  scopeType: string | null;
  scopeFilter: Record<string, unknown> | null;
  framework: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  leadAssessorId: string | null;
  totalEvaluations: number;
  completedEvaluations: number;
}

export interface Blocker {
  code: string;
  /** English explanation; pages translate by `code` (with `params`). */
  message: string;
  /** Values the message interpolates, for translating by code. */
  params?: Record<string, string | number>;
  gate: string;
  severity: "error" | "warning";
}

// ─── Gate Validators ───────────────────────────────────────────

/** G1: Setup → framework select (planning → in_progress part 1) */
export function validateGate1Setup(run: AssessmentSnapshot): Blocker[] {
  const blockers: Blocker[] = [];

  if (!run.name || run.name.trim().length === 0) {
    blockers.push({
      code: "missing_name",
      message: "The assessment run needs a name.",
      gate: "G1",
      severity: "error",
    });
  }

  if (!run.description || run.description.trim().length < 200) {
    blockers.push({
      code: "scope_description_too_short",
      message:
        "The scope statement (description) must be at least 200 characters long.",
      gate: "G1",
      severity: "error",
    });
  }

  if (!run.leadAssessorId) {
    blockers.push({
      code: "missing_lead_assessor",
      message: "A lead assessor must be assigned.",
      gate: "G1",
      severity: "error",
    });
  }

  if (!run.periodStart || !run.periodEnd) {
    blockers.push({
      code: "missing_period",
      message: "periodStart and periodEnd must be set.",
      gate: "G1",
      severity: "error",
    });
  } else {
    // Window of at least 14 days
    const start = new Date(run.periodStart);
    const end = new Date(run.periodEnd);
    const diffDays = (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24);
    if (diffDays < 14) {
      blockers.push({
        code: "period_too_short",
        message: "The assessment period must cover at least 14 days.",
        gate: "G1",
        severity: "error",
      });
    }
  }

  if (!run.framework) {
    blockers.push({
      code: "missing_framework",
      message: "At least one framework must be selected.",
      gate: "G1",
      severity: "error",
    });
  }

  return blockers;
}

/**
 * G2: Framework select → execution
 * SoA coverage needs a separate context (numbers from the database, not
 * from AssessmentSnapshot). Hence a validator with SoA stats.
 */
export interface SoaStats {
  /** Total number of `catalog_entry` rows in the activated catalogues */
  totalCatalogEntries: number;
  /** Number of these with a `soa_entry` */
  entriesWithSoa: number;
  /** Number of soa_entry rows with applicability='not_applicable' without justification (>= 50 chars) */
  notApplicableWithoutJustification: number;
}

export function validateGate2SoaCoverage(stats: SoaStats): Blocker[] {
  const blockers: Blocker[] = [];

  if (stats.totalCatalogEntries === 0) {
    blockers.push({
      code: "no_active_catalogs",
      message:
        "No active catalogues for this organisation. Activate at least one framework first (e.g. ISO 27001 Annex A).",
      gate: "G2",
      severity: "error",
    });
    return blockers;
  }

  const coverage = stats.entriesWithSoa / stats.totalCatalogEntries;
  if (coverage < 0.8) {
    blockers.push({
      code: "soa_coverage_below_threshold",
      message: `SoA coverage is ${(coverage * 100).toFixed(1)}%. At least 80% of all catalog_entries need a soa_entry. Run initialize-soa.`,
      params: { coverage: Number((coverage * 100).toFixed(1)) },
      gate: "G2",
      severity: "error",
    });
  }

  if (stats.notApplicableWithoutJustification > 0) {
    blockers.push({
      code: "not_applicable_without_justification",
      message: `${stats.notApplicableWithoutJustification} soa_entry(s) are "not_applicable" but have no justification (>= 50 characters).`,
      params: { count: stats.notApplicableWithoutJustification },
      gate: "G2",
      severity: "error",
    });
  }

  return blockers;
}

/**
 * G3: Risk assessment → control evaluation
 * All risk scenarios in the run have a decision (!= 'pending').
 */
export interface RiskEvalStats {
  /** Total number of assessment_risk_eval rows in the run */
  totalRiskEvals: number;
  /** Number with decision != 'pending' */
  decided: number;
  /** Number with residualLikelihood AND residualImpact set */
  scored: number;
}

export function validateGate3RiskAssessment(stats: RiskEvalStats): Blocker[] {
  const blockers: Blocker[] = [];

  if (stats.totalRiskEvals === 0) {
    blockers.push({
      code: "no_risk_evals",
      message:
        "No risk scenarios for this run. Run risk-assessment/generate-scenarios.",
      gate: "G3",
      severity: "error",
    });
    return blockers;
  }

  const pending = stats.totalRiskEvals - stats.decided;
  if (pending > 0) {
    blockers.push({
      code: "pending_decisions",
      message: `${pending} of ${stats.totalRiskEvals} risk scenarios have decision='pending'. Every scenario needs a decision (accept|mitigate|transfer|avoid).`,
      params: { pending, total: stats.totalRiskEvals },
      gate: "G3",
      severity: "error",
    });
  }

  const unscored = stats.totalRiskEvals - stats.scored;
  if (unscored > 0) {
    blockers.push({
      code: "unscored_scenarios",
      message: `${unscored} scenarios have no residualLikelihood/residualImpact score. The assessment is incomplete.`,
      params: { count: unscored },
      gate: "G3",
      severity: "warning",
    });
  }

  return blockers;
}

/** G4: Control eval → gap analysis */
export function validateGate4Coverage(run: AssessmentSnapshot): Blocker[] {
  const blockers: Blocker[] = [];

  if (run.totalEvaluations === 0) {
    blockers.push({
      code: "no_evaluations",
      message:
        "No evaluations generated. Run initialize-soa + generate-evaluations first.",
      gate: "G4",
      severity: "error",
    });
    return blockers;
  }

  const coverage = run.completedEvaluations / run.totalEvaluations;
  if (coverage < 0.8) {
    blockers.push({
      code: "coverage_below_threshold",
      message: `Only ${(coverage * 100).toFixed(1)}% of the evaluations are completed. The gap analysis needs at least 80%.`,
      params: { coverage: Number((coverage * 100).toFixed(1)) },
      gate: "G4",
      severity: "error",
    });
  }

  return blockers;
}

// ─── Transition validator ──────────────────────────────────────

export interface TransitionRequest {
  currentStatus: AssessmentStatus;
  targetStatus: AssessmentStatus;
  snapshot: AssessmentSnapshot;
}

export interface TransitionResult {
  allowed: boolean;
  blockers: Blocker[];
  /** New status values to be applied (if allowed=true) */
  updates?: Partial<AssessmentSnapshot>;
}

export function validateTransition(req: TransitionRequest): TransitionResult {
  const { currentStatus, targetStatus, snapshot } = req;

  // 1. Is the transition allowed in principle?
  const allowedFrom = ALLOWED_TRANSITIONS[currentStatus] ?? [];
  if (!allowedFrom.includes(targetStatus)) {
    return {
      allowed: false,
      blockers: [
        {
          code: "invalid_transition",
          message: `Transition from ${currentStatus} to ${targetStatus} not allowed. Allowed: ${allowedFrom.join(", ") || "(none)"}.`,
          params: { from: currentStatus, to: targetStatus },
          gate: "state_machine",
          severity: "error",
        },
      ],
    };
  }

  // 2. Gate-specific checks per transition
  let gateBlockers: Blocker[] = [];

  if (currentStatus === "planning" && targetStatus === "in_progress") {
    // Gate G1: setup must be complete
    gateBlockers = validateGate1Setup(snapshot);
  }

  if (currentStatus === "in_progress" && targetStatus === "review") {
    // Gate G4: coverage must be >= 80%
    gateBlockers = validateGate4Coverage(snapshot);
  }

  if (gateBlockers.some((b) => b.severity === "error")) {
    return { allowed: false, blockers: gateBlockers };
  }

  return {
    allowed: true,
    blockers: gateBlockers, // warnings may still be present
    updates: { status: targetStatus },
  };
}

// ─── Phase checklist helper (for UI) ───────────────────────────

export interface PhaseChecklist {
  phase: AssessmentPhase;
  progressPercentage: number;
  requiredSteps: Array<{
    key: string;
    label: string;
    done: boolean;
  }>;
}

export function buildSetupChecklist(
  snapshot: AssessmentSnapshot,
): PhaseChecklist {
  const steps = [
    {
      key: "name",
      label: "Assessment name set",
      done: !!(snapshot.name && snapshot.name.trim().length > 0),
    },
    {
      key: "scope_statement",
      label: "Scope statement >= 200 characters",
      done: !!(snapshot.description && snapshot.description.length >= 200),
    },
    {
      key: "framework",
      label: "Framework selected",
      done: !!snapshot.framework,
    },
    {
      key: "period",
      label: "Assessment period (min. 14 days) set",
      done:
        !!snapshot.periodStart &&
        !!snapshot.periodEnd &&
        (new Date(snapshot.periodEnd).getTime() -
          new Date(snapshot.periodStart).getTime()) /
          (1000 * 60 * 60 * 24) >=
          14,
    },
    {
      key: "lead_assessor",
      label: "Lead assessor assigned",
      done: !!snapshot.leadAssessorId,
    },
  ];

  const doneCount = steps.filter((s) => s.done).length;
  return {
    phase: "setup",
    progressPercentage: Math.round((doneCount / steps.length) * 100),
    requiredSteps: steps,
  };
}
