// [OP-521] The VaR engine computes from its inputs: the method decides the
// figures, the risk selection decides the scope, and the sensitivity
// analysis re-runs the computation per parameter.
import { describe, expect, it } from "vitest";

import {
  computeSensitivity,
  computeVar,
  type FairRiskInput,
} from "../src/lib/risk-quant-engine";
import {
  createSensitivityAnalysisSchema,
  rqSummaryNextStatuses,
  triggerVarCalculationSchema,
  updateRiskExecutiveSummarySchema,
} from "../src/schemas/risk-quantification";

const risk = (
  riskId: string,
  lef: [number, number, number],
  lm: [number, number, number],
): FairRiskInput => ({
  riskId,
  title: `Risk ${riskId}`,
  lefMin: lef[0],
  lefMostLikely: lef[1],
  lefMax: lef[2],
  lmMin: lm[0],
  lmMostLikely: lm[1],
  lmMax: lm[2],
});

const A = risk("a", [0, 1, 2], [0, 1000, 2000]);
const B = risk("b", [0.5, 2, 6], [5000, 20000, 90000]);

describe("computeVar", () => {
  it("returns the exact loss for point estimates, with both methods", () => {
    const fixed = [
      risk("x", [2, 2, 2], [1000, 1000, 1000]),
      risk("y", [0.5, 0.5, 0.5], [4000, 4000, 4000]),
    ];
    for (const methodology of ["monte_carlo", "fair"] as const) {
      const r = computeVar(fixed, { methodology, iterations: 1000, seed: "s" });
      expect(r.riskCount).toBe(2);
      expect(r.expectedLoss).toBe(4000);
      expect(r.standardDeviation).toBe(0);
      expect([r.varP50, r.varP95, r.varP99]).toEqual([4000, 4000, 4000]);
    }
  });

  it("computes the analytical FAIR moments exactly and the percentiles from a lognormal", () => {
    const r = computeVar([A], {
      methodology: "fair",
      iterations: 0,
      seed: "ignored",
    });
    // E[LEF] = 1, Var = 1/7; E[LM] = 1000, Var = 1e6/7.
    // Var(LEF x LM) = (8/7)(8e6/7) - 1e6 = 15e6/49.
    const variance = 15e6 / 49;
    expect(r.expectedLoss).toBe(1000);
    expect(r.standardDeviation).toBeCloseTo(Math.sqrt(variance), 2);
    const sigma2 = Math.log(1 + variance / 1e6);
    const mu = Math.log(1000) - sigma2 / 2;
    // z(0.95) = 1.6448536...
    expect(r.varP95).toBeCloseTo(
      Math.exp(mu + Math.sqrt(sigma2) * 1.6448536269514722),
      1,
    );
    expect(r.varP50).toBeCloseTo(Math.exp(mu), 1);
    expect(r.varP50).toBeLessThan(r.varP75);
    expect(r.varP95).toBeLessThan(r.varP99);
    const mass = r.histogram.reduce((s, b) => s + b.share, 0);
    expect(mass).toBeCloseTo(1, 3);
    expect(r.lossExceedance[0]!.probability).toBe(1);
  });

  it("gives the same Monte Carlo figures for the same seed and others for another", () => {
    const opts = {
      methodology: "monte_carlo" as const,
      iterations: 5000,
      seed: "calc-1",
    };
    const first = computeVar([A, B], opts);
    expect(computeVar([A, B], opts)).toEqual(first);
    expect(computeVar([A, B], { ...opts, seed: "calc-2" }).varP95).not.toBe(
      first.varP95,
    );
  });

  it("lets Monte Carlo converge on the exact expected loss", () => {
    const exact = computeVar([A, B], {
      methodology: "fair",
      iterations: 0,
      seed: "",
    });
    const mc = computeVar([A, B], {
      methodology: "monte_carlo",
      iterations: 40000,
      seed: "convergence",
    });
    expect(Math.abs(mc.expectedLoss / exact.expectedLoss - 1)).toBeLessThan(
      0.02,
    );
    expect(
      Math.abs(mc.standardDeviation / exact.standardDeviation - 1),
    ).toBeLessThan(0.05);
    const mass = mc.histogram.reduce((s, b) => s + b.share, 0);
    expect(mass).toBeCloseTo(1, 3);
  });

  it("computes over exactly the risks it is given", () => {
    const both = computeVar([A, B], {
      methodology: "fair",
      iterations: 0,
      seed: "",
    });
    const onlyA = computeVar([A], {
      methodology: "fair",
      iterations: 0,
      seed: "",
    });
    expect(onlyA.riskCount).toBe(1);
    expect(both.riskCount).toBe(2);
    expect(both.expectedLoss).toBeGreaterThan(onlyA.expectedLoss);
    expect(both.riskContributions.map((c) => c.riskId)).toEqual(["b", "a"]);
    const shares = both.riskContributions.reduce((s, c) => s + c.share, 0);
    expect(shares).toBeCloseTo(1, 3);
  });

  it("returns zeros for an empty scope and refuses inconsistent inputs", () => {
    expect(
      computeVar([], { methodology: "monte_carlo", iterations: 10, seed: "" }),
    ).toMatchObject({ riskCount: 0, varP95: 0, expectedLoss: 0 });
    expect(() =>
      computeVar([risk("bad", [3, 1, 2], [0, 1, 2])], {
        methodology: "fair",
        iterations: 0,
        seed: "",
      }),
    ).toThrow(/min <= most likely <= max/);
  });
});

describe("computeSensitivity", () => {
  const options = {
    methodology: "monte_carlo" as const,
    iterations: 4000,
    seed: "analysis-1",
    confidenceLevel: 0.95,
  };

  it("re-runs the computation per parameter, one at a time", () => {
    const result = computeSensitivity(
      [A, B],
      [
        { parameter: "lef", label: "Frequency", lowValue: 0.5, highValue: 2 },
        {
          parameter: "lm",
          label: "Magnitude of A",
          riskId: "a",
          lowValue: 0.5,
          highValue: 1.5,
        },
      ],
      options,
    );
    const baseline = computeVar([A, B], options).varP95;
    expect(result.baselineVar).toBe(baseline);
    // Scaling every frequency scales every draw (common random numbers),
    // so the VaR scales exactly.
    const lef = result.tornado.entries.find((e) => e.parameter === "lef")!;
    expect(lef.varAtLow).toBeCloseTo(baseline * 0.5, 1);
    expect(lef.varAtHigh).toBeCloseTo(baseline * 2, 1);
    // The larger swing comes first; the per-risk parameter names its risk.
    expect(result.tornado.entries.map((e) => e.parameter)).toEqual([
      "lef",
      "lm",
    ]);
    expect(result.tornado.entries[1]).toMatchObject({
      riskId: "a",
      riskTitle: "Risk a",
    });
    expect(result.tornado).toMatchObject({
      methodology: "monte_carlo",
      iterations: 4000,
      confidenceLevel: 0.95,
      riskCount: 2,
    });
  });

  it("walks the waterfall from the baseline to all parameters at their high value", () => {
    const params = [
      {
        parameter: "lef" as const,
        label: "Frequency",
        lowValue: 1,
        highValue: 2,
      },
      {
        parameter: "lm_range" as const,
        label: "Magnitude spread",
        lowValue: 0,
        highValue: 1.5,
      },
    ];
    const fair = { ...options, methodology: "fair" as const };
    const result = computeSensitivity([A, B], params, fair);
    const { steps, baselineVar, finalVar } = result.waterfall;
    expect(steps).toHaveLength(2);
    expect(steps[0]!.varBefore).toBe(baselineVar);
    expect(steps[1]!.varBefore).toBe(steps[0]!.varAfter);
    expect(finalVar).toBe(steps[1]!.varAfter);
    const total = steps.reduce((s, x) => s + x.delta, 0);
    expect(total).toBeCloseTo(finalVar - baselineVar, 1);
    // Without spread in the magnitude the analytical VaR falls.
    const spread = result.tornado.entries.find(
      (e) => e.parameter === "lm_range",
    )!;
    expect(spread.varAtLow).toBeLessThan(result.baselineVar);
    expect(spread.varAtHigh).toBeGreaterThan(result.baselineVar);
    expect(result.tornado.iterations).toBeNull();
  });

  it("refuses a parameter whose risk is outside the scope", () => {
    expect(() =>
      computeSensitivity(
        [A],
        [
          {
            parameter: "lm",
            label: "Elsewhere",
            riskId: "b",
            lowValue: 1,
            highValue: 2,
          },
        ],
        options,
      ),
    ).toThrow(/outside the analysed scope/);
  });
});

describe("risk quantification schemas", () => {
  it("only accepts the parameters the engine knows, as ordered factors", () => {
    const base = { name: "Drivers" };
    const ok = createSensitivityAnalysisSchema.safeParse({
      ...base,
      scenariosJson: [
        { parameter: "lef", label: "F", lowValue: 0.5, highValue: 2 },
      ],
    });
    expect(ok.success).toBe(true);
    for (const scenario of [
      { parameter: "headcount", label: "H", lowValue: 1, highValue: 2 },
      { parameter: "lef", label: "F", lowValue: 2, highValue: 1 },
      { parameter: "lm", label: "M", lowValue: -1, highValue: 1 },
    ]) {
      expect(
        createSensitivityAnalysisSchema.safeParse({
          ...base,
          scenariosJson: [scenario],
        }).success,
      ).toBe(false);
    }
  });

  it("refuses a risk selected twice", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(
      triggerVarCalculationSchema.safeParse({ riskIds: [id, id] }).success,
    ).toBe(false);
    expect(
      triggerVarCalculationSchema.safeParse({ methodology: "hybrid" }).success,
    ).toBe(false);
  });

  it("moves a summary from draft to final to archived and never back", () => {
    expect(rqSummaryNextStatuses("draft")).toEqual(["final"]);
    expect(rqSummaryNextStatuses("final")).toEqual(["archived"]);
    expect(rqSummaryNextStatuses("archived")).toEqual([]);
    expect(rqSummaryNextStatuses("unknown")).toEqual([]);
  });
});

describe("executive summary update schema", () => {
  it("leaves out what the request does not send", () => {
    expect(updateRiskExecutiveSummarySchema.parse({ status: "final" })).toEqual(
      { status: "final" },
    );
  });
});
