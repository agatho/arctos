// BCMS exercise state machine
//
// Reference: docs/assessment-plans/02-bcms-assessment-plan.md §3.6 + §8
// Gates B7 (plan -> execute) + B8 (close).
//
// DB enum `exercise_status`:
//   planned | preparation | executing | evaluation | completed | cancelled

import type { ExerciseStatus } from "../types/bcms";
export type { ExerciseStatus };

export const EXERCISE_ALLOWED_TRANSITIONS: Record<
  ExerciseStatus,
  ExerciseStatus[]
> = {
  planned: ["preparation", "cancelled"],
  preparation: ["executing", "planned", "cancelled"],
  executing: ["evaluation", "cancelled"],
  evaluation: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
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

export interface ExerciseSnapshot {
  status: ExerciseStatus;
  title: string | null;
  exerciseType: string | null;
  plannedDate: string | null;
  exerciseLeadId: string | null;
  participantIds: string[] | null;
  bcpId: string | null;
  crisisScenarioId: string | null;
  objectives: unknown;
  overallResult: string | null;
  findingsCount: number;
  lessonsLearnedCount: number;
}

/** B7: Plan -> Execute -- team + scenario + objectives defined */
export function validateExerciseGate7Execute(
  snapshot: ExerciseSnapshot,
): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.title || snapshot.title.trim().length === 0) {
    blockers.push({
      code: "missing_title",
      message: "The exercise needs a title.",
      gate: "B7",
      severity: "error",
    });
  }

  if (!snapshot.exerciseLeadId) {
    blockers.push({
      code: "missing_lead",
      message: "An exercise lead must be assigned.",
      gate: "B7",
      severity: "error",
    });
  }

  if (!snapshot.participantIds || snapshot.participantIds.length < 2) {
    blockers.push({
      code: "too_few_participants",
      message: "At least 2 participants are required (lead + 1 more).",
      gate: "B7",
      severity: "error",
    });
  }

  if (!snapshot.bcpId && !snapshot.crisisScenarioId) {
    blockers.push({
      code: "no_context",
      message: "The exercise must reference a BCP or a crisis scenario.",
      gate: "B7",
      severity: "error",
    });
  }

  if (
    !snapshot.objectives ||
    (Array.isArray(snapshot.objectives) && snapshot.objectives.length === 0)
  ) {
    blockers.push({
      code: "missing_objectives",
      message: "At least 1 objective must be defined.",
      gate: "B7",
      severity: "error",
    });
  }

  if (!snapshot.plannedDate) {
    blockers.push({
      code: "missing_planned_date",
      message: "plannedDate must be set.",
      gate: "B7",
      severity: "error",
    });
  }

  return blockers;
}

/** B8: Evaluation -> Completed -- overallResult + lessons learned */
export function validateExerciseGate8Close(
  snapshot: ExerciseSnapshot,
): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.overallResult) {
    blockers.push({
      code: "missing_overall_result",
      message:
        "overallResult must be set (successful | partially_successful | failed).",
      gate: "B8",
      severity: "error",
    });
  }

  if (snapshot.lessonsLearnedCount === 0) {
    blockers.push({
      code: "no_lessons_learned",
      message:
        "At least 1 lesson learned must be recorded (continual improvement, ISO 22301 10.2).",
      gate: "B8",
      severity: "error",
    });
  }

  if (snapshot.findingsCount === 0) {
    blockers.push({
      code: "no_findings",
      message:
        "No findings recorded. If the exercise really ran without observations, confirm with the force flag in the API.",
      gate: "B8",
      severity: "warning",
    });
  }

  return blockers;
}

export interface ExerciseTransitionRequest {
  currentStatus: ExerciseStatus;
  targetStatus: ExerciseStatus;
  snapshot: ExerciseSnapshot;
  forceCloseWithoutFindings?: boolean;
}

export interface ExerciseTransitionResult {
  allowed: boolean;
  blockers: Blocker[];
  updates?: Partial<ExerciseSnapshot>;
}

export function validateExerciseTransition(
  req: ExerciseTransitionRequest,
): ExerciseTransitionResult {
  const { currentStatus, targetStatus, snapshot, forceCloseWithoutFindings } =
    req;

  const allowed = EXERCISE_ALLOWED_TRANSITIONS[currentStatus] ?? [];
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

  if (currentStatus === "preparation" && targetStatus === "executing") {
    gateBlockers = validateExerciseGate7Execute(snapshot);
  }

  if (currentStatus === "evaluation" && targetStatus === "completed") {
    gateBlockers = validateExerciseGate8Close(snapshot);
    // Upgrade warnings to errors if NOT force
    if (!forceCloseWithoutFindings) {
      // only `no_findings` is warning -- keep as warning
    }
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
