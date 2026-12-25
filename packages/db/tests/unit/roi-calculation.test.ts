// [OP-479] The ROI figures the cron and POST /roi/recompute store.

import { describe, it, expect } from "vitest";
import {
  controlRoiFigures,
  roiInvestment,
  treatmentRoiFigures,
} from "../../src/roi-calculation";

describe("roiInvestment", () => {
  it("takes the actual costs, else the planned ones, else none", () => {
    expect(roiInvestment(480, 2520)).toBe(480);
    expect(roiInvestment(0, 2520)).toBe(2520);
    expect(roiInvestment(0, 0)).toBeNull();
  });
});

describe("treatmentRoiFigures", () => {
  it("prices the ALE reduction of the risk against the investment", () => {
    // 50 000 expected loss, likelihood 4 -> 2 of 5: ALE 40 000 -> 20 000.
    const f = treatmentRoiFigures({
      actualCost: 0,
      plannedCost: 4000,
      financialImpact: 50000,
      inherentLikelihood: 4,
      residualLikelihood: 2,
    });
    expect(f).toEqual({
      investmentCost: 4000,
      riskReductionValue: 20000,
      roiPercent: 400,
      // [OP-481] Not investing saves 4 000 and forgoes a 20 000 reduction.
      roniCfo: -16000,
      roniCiso: 20000,
      inherentAle: 40000,
      residualAle: 20000,
      calculationMethod: "ale_reduction",
    });
  });

  it("uses the planned cost when nothing is booked yet", () => {
    // The cron read the cost sum '0' as present and priced every unbooked
    // treatment at 0, i.e. ROI 0 %.
    const f = treatmentRoiFigures({
      actualCost: 0,
      plannedCost: 1000,
      financialImpact: 10000,
      inherentLikelihood: 3,
      residualLikelihood: 1,
    });
    expect(f.investmentCost).toBe(1000);
    expect(f.roiPercent).toBe(300);
    expect(f.roniCfo).toBe(-3000);
    expect(f.roniCiso).toBe(4000);
  });

  it("reports skipping a treatment that costs more than it reduces as a saving", () => {
    // ALE 2 000 -> 1 000 for an investment of 2 500: skipping saves 1 500.
    const f = treatmentRoiFigures({
      actualCost: 2500,
      plannedCost: 0,
      financialImpact: 5000,
      inherentLikelihood: 2,
      residualLikelihood: 1,
    });
    expect(f.roniCfo).toBe(1500);
    expect(f.roniCiso).toBe(1000);
  });

  it("claims nothing for a risk without a quantified impact", () => {
    const f = treatmentRoiFigures({
      actualCost: 500,
      plannedCost: 0,
      financialImpact: null,
      inherentLikelihood: 4,
      residualLikelihood: 2,
    });
    expect(f.investmentCost).toBe(500);
    expect(f.riskReductionValue).toBeNull();
    expect(f.roiPercent).toBeNull();
    expect(f.roniCfo).toBeNull();
    expect(f.calculationMethod).toBeNull();
  });

  it("claims no reduction without an assessed residual likelihood", () => {
    const f = treatmentRoiFigures({
      actualCost: 0,
      plannedCost: 0,
      financialImpact: 10000,
      inherentLikelihood: 3,
      residualLikelihood: null,
    });
    expect(f.riskReductionValue).toBe(0);
    expect(f.investmentCost).toBeNull();
    expect(f.roiPercent).toBeNull();
    expect(f.inherentAle).toBe(6000);
  });
});

describe("controlRoiFigures", () => {
  it("records the investment and leaves the reduction unquantified", () => {
    // The cron stated "investment x 2" as avoided penalties: +100 % for
    // every control.
    expect(controlRoiFigures({ actualCost: 1080, plannedCost: 5000 })).toEqual({
      investmentCost: 1080,
      riskReductionValue: null,
      roiPercent: null,
      roniCfo: null,
      roniCiso: null,
      inherentAle: null,
      residualAle: null,
      calculationMethod: null,
    });
  });
});
