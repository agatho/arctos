import { describe, expect, it } from "vitest";
import {
  backtestMae,
  breachProbability,
  fitTrend,
  forecastTrend,
} from "../src/kri-trend";

// value = 10 + 0.5 t with small alternating noise
const points = [0, 30, 60, 90, 120, 150].map((t, i) => ({
  t,
  value: 10 + 0.5 * t + (i % 2 === 0 ? 0.5 : -0.5),
}));

describe("OP-409 KRI linear trend", () => {
  it("fits slope and intercept by least squares", () => {
    const fit = fitTrend(points)!;
    expect(fit.slope).toBeCloseTo(0.5, 2);
    expect(fit.intercept).toBeCloseTo(10, 0);
    expect(fit.n).toBe(6);
    expect(fit.r2).toBeGreaterThan(0.99);
  });

  it("refuses too few or simultaneous points", () => {
    expect(fitTrend(points.slice(0, 3))).toBeNull();
    expect(fitTrend([1, 2, 3, 4].map((v) => ({ t: 5, value: v })))).toBeNull();
  });

  it("forecasts with a widening 95 % interval", () => {
    const fit = fitTrend(points)!;
    const near = forecastTrend(fit, 160);
    const far = forecastTrend(fit, 400);
    expect(near.value).toBeCloseTo(90, 0);
    expect(far.upper - far.lower).toBeGreaterThan(near.upper - near.lower);
  });

  it("gives the probability of reaching the red threshold", () => {
    const fit = fitTrend(points)!;
    // Forecast at t=240 is about 130.
    expect(breachProbability(fit, 240, 100, "asc")).toBeGreaterThan(99);
    expect(breachProbability(fit, 240, 200, "asc")).toBeLessThan(1);
    // Lower is worse: reaching 100 from above is the complement.
    expect(breachProbability(fit, 240, 100, "desc")).toBeLessThan(1);
    const mid = breachProbability(
      fit,
      240,
      forecastTrend(fit, 240).value,
      "asc",
    );
    expect(mid).toBeCloseTo(50, 0);
  });

  it("backtests the last points from the ones before", () => {
    const mae = backtestMae(points)!;
    expect(mae).toBeGreaterThan(0);
    expect(mae).toBeLessThan(2);
    expect(backtestMae(points.slice(0, 4))).toBeNull();
  });
});
