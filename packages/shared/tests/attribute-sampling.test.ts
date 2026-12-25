// [OP-472] Attribute sampling: sample size, evaluation, seeded selection.

import { describe, it, expect } from "vitest";
import {
  binomialCdf,
  hypergeometricCdf,
  calculateAttributeSampleSize,
  upperDeviationLimit,
  evaluateAttributeSample,
  seededRandom,
  drawSample,
  SampleSizeError,
  MAX_ATTRIBUTE_SAMPLE_SIZE,
  SAMPLE_SELECTION_ALGORITHM,
} from "../src/lib/attribute-sampling";

describe("probability helpers", () => {
  it("binomialCdf matches closed forms", () => {
    expect(binomialCdf(0, 10, 0.5)).toBeCloseTo(1 / 1024, 10);
    expect(binomialCdf(10, 10, 0.5)).toBe(1);
    expect(binomialCdf(-1, 10, 0.5)).toBe(0);
  });

  it("hypergeometricCdf sums to one and matches a small case", () => {
    // N=10, D=3, n=2: P(X=0) = C(7,2)/C(10,2) = 21/45
    expect(hypergeometricCdf(0, 10, 3, 2)).toBeCloseTo(21 / 45, 10);
    expect(hypergeometricCdf(2, 10, 3, 2)).toBeCloseTo(1, 10);
  });
});

describe("calculateAttributeSampleSize", () => {
  it("reproduces the published table value 59 (95 %, 5 %, 0 %)", () => {
    const r = calculateAttributeSampleSize({
      populationSize: 1_000_000,
      confidenceLevel: 95,
      tolerableDeviationRate: 5,
      expectedDeviationRate: 0,
    });
    expect(r.sampleSize).toBe(59);
    expect(r.allowableDeviations).toBe(0);
    expect(r.achievedRisk).toBeLessThanOrEqual(0.05);
  });

  it("needs a larger sample when deviations are expected (95 %, 5 %, 1 %)", () => {
    const r = calculateAttributeSampleSize({
      populationSize: 1_000_000,
      confidenceLevel: 95,
      tolerableDeviationRate: 5,
      expectedDeviationRate: 1,
    });
    // Published tables: 93 items with one allowable deviation.
    expect(r.sampleSize).toBeGreaterThanOrEqual(92);
    expect(r.sampleSize).toBeLessThanOrEqual(94);
    expect(r.allowableDeviations).toBe(1);
  });

  it("benefits from a small population", () => {
    const large = calculateAttributeSampleSize({
      populationSize: 100_000,
      confidenceLevel: 95,
      tolerableDeviationRate: 5,
      expectedDeviationRate: 0,
    });
    const small = calculateAttributeSampleSize({
      populationSize: 100,
      confidenceLevel: 95,
      tolerableDeviationRate: 5,
      expectedDeviationRate: 0,
    });
    expect(small.sampleSize).toBeLessThan(large.sampleSize);
    expect(small.sampleSize).toBeLessThanOrEqual(100);
  });

  it("rises with the confidence level", () => {
    const at = (confidenceLevel: number) =>
      calculateAttributeSampleSize({
        populationSize: 50_000,
        confidenceLevel,
        tolerableDeviationRate: 5,
        expectedDeviationRate: 0,
      }).sampleSize;
    expect(at(90)).toBeLessThan(at(95));
    expect(at(95)).toBeLessThan(at(99));
  });

  it("tests the whole of a tiny population", () => {
    const r = calculateAttributeSampleSize({
      populationSize: 3,
      confidenceLevel: 99,
      tolerableDeviationRate: 1,
      expectedDeviationRate: 0,
    });
    expect(r.sampleSize).toBeLessThanOrEqual(3);
  });

  it("refuses an expected rate at or above the tolerable rate", () => {
    expect(() =>
      calculateAttributeSampleSize({
        populationSize: 1000,
        confidenceLevel: 95,
        tolerableDeviationRate: 5,
        expectedDeviationRate: 5,
      }),
    ).toThrow(SampleSizeError);
  });

  it("gives up instead of proposing an impractical sample", () => {
    expect(() =>
      calculateAttributeSampleSize({
        populationSize: 10_000_000,
        confidenceLevel: 99,
        tolerableDeviationRate: 1,
        expectedDeviationRate: 0.95,
      }),
    ).toThrow(String(MAX_ATTRIBUTE_SAMPLE_SIZE));
  });
});

describe("evaluation", () => {
  it("computes the upper deviation limit for zero deviations", () => {
    // 59 items, none deviating, 95 %: 1 - 0.05^(1/59) = 4.95 %.
    expect(upperDeviationLimit(0, 59, 95)).toBeCloseTo(4.95, 1);
  });

  it("supports reliance only below the tolerable rate", () => {
    const ok = evaluateAttributeSample({
      deviations: 0,
      sampleSize: 59,
      confidenceLevel: 95,
      tolerableDeviationRate: 5,
    });
    expect(ok.supportsReliance).toBe(true);
    const bad = evaluateAttributeSample({
      deviations: 3,
      sampleSize: 59,
      confidenceLevel: 95,
      tolerableDeviationRate: 5,
    });
    expect(bad.supportsReliance).toBe(false);
    expect(bad.sampleDeviationRate).toBeCloseTo(5.08, 2);
  });
});

describe("seeded selection", () => {
  it("is deterministic for a seed and differs between seeds", () => {
    const a = seededRandom("abc");
    const b = seededRandom("abc");
    const c = seededRandom("abd");
    const seqA = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(seqA);
    expect([c(), c(), c()]).not.toEqual(seqA);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("draws n distinct, sorted positions for random sampling", () => {
    const items = drawSample({
      method: "random",
      populationSize: 1000,
      sampleSize: 59,
      seed: "seed-1",
    });
    const positions = items.map((i) => i.position);
    expect(new Set(positions).size).toBe(59);
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
    expect(Math.min(...positions)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...positions)).toBeLessThanOrEqual(1000);
    // Reproducible from the stored seed.
    expect(
      drawSample({
        method: "random",
        populationSize: 1000,
        sampleSize: 59,
        seed: "seed-1",
      }),
    ).toEqual(items);
    expect(SAMPLE_SELECTION_ALGORITHM).toMatch(/v\d+$/);
  });

  it("uses the population refs when a listing is given", () => {
    const population = Array.from({ length: 20 }, (_, i) => ({
      ref: `INV-${i + 1}`,
    }));
    const items = drawSample({
      method: "systematic",
      populationSize: 20,
      sampleSize: 4,
      seed: "s",
      population,
    });
    expect(items).toHaveLength(4);
    for (const item of items) expect(item.ref).toBe(`INV-${item.position}`);
    // Systematic: one item per interval of 5.
    items.forEach((item, idx) => {
      expect(item.position).toBeGreaterThan(idx * 5);
      expect(item.position).toBeLessThanOrEqual((idx + 1) * 5);
    });
  });

  it("allocates a stratified sample proportionally", () => {
    const population = [
      ...Array.from({ length: 80 }, (_, i) => ({ ref: `a${i}`, stratum: "A" })),
      ...Array.from({ length: 20 }, (_, i) => ({ ref: `b${i}`, stratum: "B" })),
    ];
    const items = drawSample({
      method: "stratified",
      populationSize: 100,
      sampleSize: 10,
      seed: "x",
      population,
    });
    expect(items.filter((i) => i.stratum === "A")).toHaveLength(8);
    expect(items.filter((i) => i.stratum === "B")).toHaveLength(2);
  });

  it("selects large amounts with certainty in monetary-unit sampling", () => {
    const population = [
      { ref: "big", amount: 1_000_000 },
      ...Array.from({ length: 99 }, (_, i) => ({ ref: `s${i}`, amount: 10 })),
    ];
    const items = drawSample({
      method: "monetary_unit",
      populationSize: 100,
      sampleSize: 10,
      seed: "m",
      population,
    });
    const big = items.find((i) => i.ref === "big");
    expect(big).toBeDefined();
    expect(big!.hits).toBeGreaterThanOrEqual(9);
  });

  it("refuses stratified sampling without a listing", () => {
    expect(() =>
      drawSample({
        method: "stratified",
        populationSize: 10,
        sampleSize: 2,
        seed: "x",
      }),
    ).toThrow(SampleSizeError);
  });
});
