import { describe, it, expect } from "vitest";

import {
  countCompletedTasks,
  playbookPhaseStatus,
} from "@/lib/playbook-progress";

const phases = [
  { id: "p1", sortOrder: 1, deadlineHoursRelative: 4 },
  { id: "p2", sortOrder: 2, deadlineHoursRelative: 24 },
  { id: "p3", sortOrder: 3, deadlineHoursRelative: 72 },
];
const activatedAt = new Date("2026-03-10T07:00:00Z");
const hoursLater = (h: number) =>
  new Date(activatedAt.getTime() + h * 60 * 60 * 1000);
const statuses = (
  activation: { status: string; currentPhaseId: string | null },
  now: Date,
) =>
  phases.map((p) =>
    playbookPhaseStatus(p, phases, { ...activation, activatedAt }, now),
  );

describe("playbook progress", () => {
  it("does not count a cancelled task as completed", () => {
    expect(
      countCompletedTasks([
        { status: "done" },
        { status: "done" },
        { status: "cancelled" },
        { status: "open" },
        { status: "in_progress" },
      ]),
    ).toBe(2);
  });

  it("marks the running phase active, and overdue after its deadline", () => {
    const activation = { status: "active", currentPhaseId: "p2" };
    expect(statuses(activation, hoursLater(10))).toEqual([
      "completed",
      "active",
      "future",
    ]);
    expect(statuses(activation, hoursLater(30))).toEqual([
      "completed",
      "overdue",
      "future",
    ]);
  });

  it("does not call the last phase of an aborted playbook overdue", () => {
    expect(
      statuses({ status: "aborted", currentPhaseId: "p2" }, hoursLater(500)),
    ).toEqual(["completed", "future", "future"]);
  });

  it("shows every phase of a completed playbook as completed", () => {
    expect(
      statuses({ status: "completed", currentPhaseId: "p3" }, hoursLater(500)),
    ).toEqual(["completed", "completed", "completed"]);
  });
});
