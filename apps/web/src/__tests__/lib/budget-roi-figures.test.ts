// [OP-471] The budget cut what-if shared by /roni/scenario and
// /budget/roi/scenario.

import { describe, it, expect, vi } from "vitest";

vi.mock("@grc/db", () => ({
  db: {},
  control: {},
  grcBudget: {},
  grcCostEntry: {},
  grcRoiCalculation: {},
  risk: {},
  riskTreatment: {},
}));

import {
  budgetCutScenario,
  roniPerRisk,
  titleOf,
} from "@/lib/budget/roi-figures";

const calc = (
  entityId: string,
  investmentCost: number | null,
  roiPercent: number | null,
  inherentAle: number,
  residualAle: number,
) => ({
  entityType: "risk_treatment",
  entityId,
  investmentCost,
  roiPercent,
  inherentAle,
  residualAle,
});

describe("budgetCutScenario", () => {
  const calcs = [
    calc("high", 1000, 300, 10000, 6000),
    calc("low", 1000, 10, 2000, 1500),
    calc("unknown", 1000, null, 800, 600),
    calc("unfunded", null, 50, 5000, 0),
  ];

  it("drops the lowest ROI first, unknown ROI before everything", () => {
    const s = budgetCutScenario(calcs, 50);
    expect(s.totalBudget).toBe(3000);
    expect(s.cutAmount).toBe(1500);
    expect(s.dropped.map((d) => d.entityId)).toEqual(["unknown", "low"]);
    expect(s.actualCutAmount).toBe(2000);
    // 200 + 500 risk reduction lost
    expect(s.lostAleReduction).toBe(700);
    expect(s.currentTotalAleReduction).toBe(4700);
  });

  it("ignores entities without an investment", () => {
    const s = budgetCutScenario(calcs, 100);
    expect(s.dropped.map((d) => d.entityId)).not.toContain("unfunded");
  });
});

describe("titleOf", () => {
  it("falls back to type and short id", () => {
    expect(
      titleOf(new Map(), {
        entityType: "control",
        entityId: "12345678-aaaa-bbbb-cccc-000000000000",
      }),
    ).toBe("control 12345678");
    expect(
      titleOf(new Map([["control:x", "Backup"]]), {
        entityType: "control",
        entityId: "x",
      }),
    ).toBe("Backup");
  });
});

describe("roniPerRisk", () => {
  const calc = (
    entityId: string,
    investmentCost: number | null,
    roniCiso: number | null,
    inherentAle: number,
    residualAle: number,
  ) => ({
    entityType: "risk_treatment",
    entityId,
    investmentCost,
    roniCiso,
    inherentAle,
    residualAle,
  });

  it("adds up the treatments of one risk against what they cost", () => {
    // [OP-481] Two treatments of r1 forgo 6 000 + 3 000 for 1 000 + 500.
    const rows = roniPerRisk(
      [
        calc("t1", 1000, 6000, 10000, 4000),
        calc("t2", 500, 3000, 10000, 7000),
        calc("t3", 2500, 1000, 2000, 1000),
      ],
      new Map([
        ["t1", "r1"],
        ["t2", "r1"],
        ["t3", "r2"],
      ]),
    );
    expect(rows).toEqual([
      {
        riskId: "r1",
        roniCfo: -7500,
        roniCiso: 9000,
        inherentAle: 10000,
        residualAle: 4000,
      },
      {
        riskId: "r2",
        roniCfo: 1500,
        roniCiso: 1000,
        inherentAle: 2000,
        residualAle: 1000,
      },
    ]);
  });

  it("never forgoes more than the whole exposure", () => {
    const rows = roniPerRisk(
      [calc("t1", 0, 8000, 10000, 2000), calc("t2", 0, 8000, 10000, 2000)],
      new Map([
        ["t1", "r1"],
        ["t2", "r1"],
      ]),
    );
    expect(rows[0].roniCiso).toBe(10000);
  });

  it("leaves out controls, unquantified treatments and unknown risks", () => {
    const rows = roniPerRisk(
      [
        { ...calc("c1", 900, 100, 0, 0), entityType: "control" },
        calc("t1", 400, null, 0, 0),
        calc("t9", 400, 500, 900, 400),
      ],
      new Map([["t1", "r1"]]),
    );
    expect(rows).toEqual([]);
  });
});
