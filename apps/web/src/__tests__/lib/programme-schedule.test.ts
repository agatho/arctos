// [OP-509] A step is due after its prerequisites, not only after the step
// before it in the same phase. On the demo the ISO 27001 risk treatment plan
// (DO) was due on 28.12. and the risk analysis it requires (PLAN) on 02.02.
import { describe, expect, it } from "vitest";

import { scheduleProgramme } from "@/lib/programme/schedule";

const PHASES = [
  { code: "plan", durationDays: 60 },
  { code: "do", durationDays: 90 },
];

// The shape of the ISO 27001 template: PLAN steps add up past the PLAN
// window, the first DO step requires the last PLAN step.
const STEPS = [
  { code: "P1", phaseCode: "plan", durationDays: 30, prerequisiteCodes: [] },
  {
    code: "P2",
    phaseCode: "plan",
    durationDays: 30,
    prerequisiteCodes: ["P1"],
  },
  {
    code: "P3",
    phaseCode: "plan",
    durationDays: 30,
    prerequisiteCodes: ["P2"],
  },
  { code: "D1", phaseCode: "do", durationDays: 14, prerequisiteCodes: ["P3"] },
  { code: "D2", phaseCode: "do", durationDays: 7, prerequisiteCodes: ["D1"] },
];

describe("scheduleProgramme", () => {
  const plan = scheduleProgramme("2026-09-01", PHASES, STEPS);

  it("never puts a step before one of its prerequisites", () => {
    for (const s of STEPS) {
      for (const pre of s.prerequisiteCodes) {
        expect(
          plan.stepDue[s.code]! > plan.stepDue[pre]!,
          `${s.code} > ${pre}`,
        ).toBe(true);
      }
    }
    // Before: D1 was due 14 days after the DO window opened (2026-10-31),
    // a month before P3.
    expect(plan.stepDue.P3).toBe("2026-11-30");
    expect(plan.stepDue.D1).toBe("2026-12-14");
  });

  it("widens a phase window to its last step and keeps the next phase's start", () => {
    expect(plan.phaseWindow.plan).toEqual({
      start: "2026-09-01",
      end: "2026-11-30",
    });
    expect(plan.phaseWindow.do!.start).toBe("2026-10-31");
  });

  it("schedules a prerequisite listed later and survives a cycle", () => {
    const out = scheduleProgramme(
      "2026-01-01",
      [{ code: "p", durationDays: 10 }],
      [
        {
          code: "B",
          phaseCode: "p",
          durationDays: 5,
          prerequisiteCodes: ["A"],
        },
        {
          code: "A",
          phaseCode: "p",
          durationDays: 5,
          prerequisiteCodes: ["B"],
        },
      ],
    );
    expect(Object.keys(out.stepDue).sort()).toEqual(["A", "B"]);
  });
});
