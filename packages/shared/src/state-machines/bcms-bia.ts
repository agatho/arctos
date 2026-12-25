// BCMS BIA state machine
//
// Reference: docs/assessment-plans/02-bcms-assessment-plan.md §3.2 + §8
// Workflow gates B1 (setup) + B2 (coverage).
//
// DB enum `bia_status`: draft | in_progress | review | approved | archived

import type { BiaStatus } from "../types/bcms";
export type { BiaStatus };

export const BIA_ALLOWED_TRANSITIONS: Record<BiaStatus, BiaStatus[]> = {
  draft: ["in_progress"],
  in_progress: ["review", "draft"],
  review: ["approved", "in_progress"],
  approved: ["archived"],
  archived: [],
};

export interface BiaSnapshot {
  status: BiaStatus;
  name: string | null;
  description: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  leadAssessorId: string | null;
  totalProcessImpacts: number;
  /** Number of process_impacts with MTPD+RTO+RPO set */
  scoredImpacts: number;
  /** Number marked as essential */
  essentialCount: number;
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

/** B1: Draft → In_progress -- setup completeness */
export function validateBcmsGate1Setup(snapshot: BiaSnapshot): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.name || snapshot.name.trim().length === 0) {
    blockers.push({
      code: "missing_name",
      message: "The BIA assessment needs a name.",
      gate: "B1",
      severity: "error",
    });
  }

  if (!snapshot.leadAssessorId) {
    blockers.push({
      code: "missing_lead_assessor",
      message:
        "A lead assessor must be assigned (typically a risk_manager or process owner).",
      gate: "B1",
      severity: "error",
    });
  }

  if (!snapshot.periodStart || !snapshot.periodEnd) {
    blockers.push({
      code: "missing_period",
      message: "periodStart and periodEnd must be set.",
      gate: "B1",
      severity: "error",
    });
  } else {
    const diffDays =
      (new Date(snapshot.periodEnd).getTime() -
        new Date(snapshot.periodStart).getTime()) /
      (1000 * 60 * 60 * 24);
    if (diffDays < 7) {
      blockers.push({
        code: "period_too_short",
        message: "The BIA period must cover at least 7 days.",
        gate: "B1",
        severity: "error",
      });
    }
  }

  return blockers;
}

/** B2: In_progress → Review -- at least N impacts scored */
export interface BiaCoverageStats {
  totalProcessImpacts: number;
  scoredImpacts: number;
  essentialCount: number;
  minimumEssentialCount: number;
}

export function validateBcmsGate2Coverage(stats: BiaCoverageStats): Blocker[] {
  const blockers: Blocker[] = [];

  if (stats.totalProcessImpacts === 0) {
    blockers.push({
      code: "no_process_impacts",
      message:
        "No bia_process_impact entries. Create them from the process list via generate-process-impacts.",
      gate: "B2",
      severity: "error",
    });
    return blockers;
  }

  const scoreCoverage = stats.scoredImpacts / stats.totalProcessImpacts;
  if (scoreCoverage < 0.8) {
    blockers.push({
      code: "score_coverage_below_threshold",
      message: `Only ${(scoreCoverage * 100).toFixed(1)}% of the impacts have MTPD+RTO+RPO set. At least 80% is required.`,
      params: { coverage: Number((scoreCoverage * 100).toFixed(1)) },
      gate: "B2",
      severity: "error",
    });
  }

  if (stats.essentialCount < stats.minimumEssentialCount) {
    blockers.push({
      code: "not_enough_essentials",
      message: `Only ${stats.essentialCount} processes are marked as essential. At least ${stats.minimumEssentialCount} recommended.`,
      params: {
        count: stats.essentialCount,
        minimum: stats.minimumEssentialCount,
      },
      gate: "B2",
      severity: "warning",
    });
  }

  return blockers;
}

export interface BiaTransitionRequest {
  currentStatus: BiaStatus;
  targetStatus: BiaStatus;
  snapshot: BiaSnapshot;
  coverageStats?: BiaCoverageStats;
}

export interface BiaTransitionResult {
  allowed: boolean;
  blockers: Blocker[];
  updates?: Partial<BiaSnapshot>;
}

export function validateBiaTransition(
  req: BiaTransitionRequest,
): BiaTransitionResult {
  const { currentStatus, targetStatus, snapshot, coverageStats } = req;

  const allowed = BIA_ALLOWED_TRANSITIONS[currentStatus] ?? [];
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

  if (currentStatus === "draft" && targetStatus === "in_progress") {
    gateBlockers = validateBcmsGate1Setup(snapshot);
  }

  if (currentStatus === "in_progress" && targetStatus === "review") {
    if (!coverageStats) {
      return {
        allowed: false,
        blockers: [
          {
            code: "missing_coverage_stats",
            message:
              "Coverage stats are required for the transition to 'review'.",
            gate: "B2",
            severity: "error",
          },
        ],
      };
    }
    gateBlockers = validateBcmsGate2Coverage(coverageStats);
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
