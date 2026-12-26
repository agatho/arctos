import { describe, expect, it } from "vitest";

import { monteCarloInput, simulateAnnualLoss } from "../src/monte-carlo";
import { createSimulationParameterSchema } from "../src/schemas/simulation";

const param = (
  parameterKey: string,
  minValue: number | null,
  defaultValue: number | null,
  maxValue: number | null,
  distribution = "triangular",
) => ({ parameterKey, minValue, defaultValue, maxValue, distribution });

describe("monteCarloInput", () => {
  it("reads frequency and impact", () => {
    const input = monteCarloInput([
      param("frequency", 0.5, 1, 3),
      param("impact", 1000, 5000, 50000),
    ]);
    expect(typeof input).toBe("object");
  });

  it("names what is missing or malformed", () => {
    expect(monteCarloInput([param("impact", 1, 2, 3)])).toMatch(
      /parameter "frequency"/,
    );
    expect(
      monteCarloInput([param("frequency", 3, 1, 2), param("impact", 1, 2, 3)]),
    ).toMatch(/min <= max/);
    expect(
      monteCarloInput([param("frequency", 1, 5, 3), param("impact", 1, 2, 3)]),
    ).toMatch(/min <= default <= max/);
    expect(
      monteCarloInput([
        param("frequency", 1, 2, 3, "weibull"),
        param("impact", 1, 2, 3),
      ]),
    ).toMatch(/not supported/);
    expect(
      monteCarloInput([
        param("frequency", 1, 2, 3),
        param("impact", 0, 2, 3, "lognormal"),
      ]),
    ).toMatch(/lognormal distribution needs min > 0/);
  });

  it("accepts every distribution the parameter API accepts", () => {
    for (const d of createSimulationParameterSchema.shape.distribution.unwrap()
      .options) {
      expect(
        typeof monteCarloInput([
          param("frequency", 1, 2, 3, d),
          param("impact", 100, 200, 900, d),
        ]),
        d,
      ).toBe("object");
    }
  });
});

describe("pert and lognormal impact", () => {
  const run = (distribution: string) => {
    const input = monteCarloInput([
      param("frequency", null, 1, null, "fixed"),
      param("impact", 1000, 2000, 9000, distribution),
    ]);
    if (typeof input === "string") throw new Error(input);
    return simulateAnnualLoss(input, 40000, 0.9, "seed-" + distribution);
  };

  it("pert has the mean (min + 4 x mode + max) / 6", () => {
    // One event per year on average, so E[loss] = E[impact] = 3000.
    const r = run("pert");
    expect(r.annualLoss.mean).toBeGreaterThan(2850);
    expect(r.annualLoss.mean).toBeLessThan(3150);
  });

  it("lognormal is centred on the default and is reproducible", () => {
    // Median 2000, sigma = ln(9) / 6: mean = 2000 x exp(sigma^2 / 2) = 2139.
    const r = run("lognormal");
    expect(r.annualLoss.mean).toBeGreaterThan(2000);
    expect(r.annualLoss.mean).toBeLessThan(2280);
    expect(run("lognormal").annualLoss.mean).toBe(r.annualLoss.mean);
  });
});

describe("simulateAnnualLoss", () => {
  const fixed = monteCarloInput([
    param("frequency", null, 2, null, "fixed"),
    param("impact", null, 1000, null, "fixed"),
  ]);
  if (typeof fixed === "string") throw new Error(fixed);

  it("matches the expectation of a Poisson count of fixed losses", () => {
    const r = simulateAnnualLoss(fixed, 20000, 0.9, "seed-a");
    // E[loss] = rate x impact = 2000; E[events] = 2.
    expect(r.annualLoss.mean).toBeGreaterThan(1900);
    expect(r.annualLoss.mean).toBeLessThan(2100);
    expect(r.eventCount.mean).toBeGreaterThan(1.9);
    expect(r.eventCount.mean).toBeLessThan(2.1);
    // For Poisson(2), P(N <= 3) = 0.857 and P(N <= 4) = 0.947: the 90 %
    // quantile is 4 events, far from both edges (a level next to one of
    // them, like 95 %, would flip with the sampling noise).
    expect(r.valueAtRisk).toBe(4000);
    expect(r.annualLoss.histogram.reduce((s, b) => s + b.count, 0)).toBe(20000);
  });

  it("gives the same figures for the same seed, other ones for another", () => {
    const input = monteCarloInput([
      param("frequency", 0.5, 1, 3),
      param("impact", 1000, 5000, 50000),
    ]);
    if (typeof input === "string") throw new Error(input);
    const a = simulateAnnualLoss(input, 2000, 0.95, "run-1");
    const b = simulateAnnualLoss(input, 2000, 0.95, "run-1");
    const c = simulateAnnualLoss(input, 2000, 0.95, "run-2");
    expect(a).toEqual(b);
    expect(a.annualLoss.mean).not.toBe(c.annualLoss.mean);
  });

  it("keeps a normal draw inside its bounds", () => {
    const input = monteCarloInput([
      param("frequency", null, 1, null, "fixed"),
      param("impact", 1000, 2000, 3000, "normal"),
    ]);
    if (typeof input === "string") throw new Error(input);
    const r = simulateAnnualLoss(input, 5000, 0.9, "normal");
    expect(r.annualLoss.mean).toBeGreaterThan(0);
    // One fixed-rate event a year draws one impact: never above 3000 per
    // event, and the count rarely exceeds 6.
    expect(r.annualLoss.max).toBeLessThanOrEqual(3000 * r.eventCount.max);
  });
});
