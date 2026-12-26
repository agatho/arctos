// What the playbook tab of an incident shows about progress.
//
// Two things were wrong. A cancelled task counted as completed, so a
// playbook aborted after four of ten tasks read "10 / 10". And the phase an
// aborted or completed playbook stopped in was reported as "overdue" once
// its deadline had passed, although nobody is working on it any more.
//
// The engine (playbook-engine.ts) treats a cancelled task as settled when it
// decides whether a phase may advance. That stays; this is about the count a
// reader sees.

type PlaybookPhaseStatus = "completed" | "active" | "future" | "overdue";

interface PhaseInput {
  id: string;
  sortOrder: number;
  deadlineHoursRelative: number;
}

interface ActivationInput {
  status: string;
  currentPhaseId: string | null;
  activatedAt: Date;
}

/** Tasks that were carried out; a cancelled task was not. */
export function countCompletedTasks(tasks: Array<{ status: string }>): number {
  return tasks.filter((t) => t.status === "done").length;
}

export function playbookPhaseStatus(
  phase: PhaseInput,
  phases: PhaseInput[],
  activation: ActivationInput,
  now: Date,
): PlaybookPhaseStatus {
  if (activation.status === "completed") return "completed";

  const current = phases.find((p) => p.id === activation.currentPhaseId);
  if (current && phase.sortOrder < current.sortOrder) return "completed";
  if (phase.id !== activation.currentPhaseId) return "future";

  // The phase the playbook is in, or was in when it was aborted.
  if (activation.status !== "active") return "future";
  const deadline = new Date(
    activation.activatedAt.getTime() +
      phase.deadlineHoursRelative * 60 * 60 * 1000,
  );
  return now > deadline ? "overdue" : "active";
}
