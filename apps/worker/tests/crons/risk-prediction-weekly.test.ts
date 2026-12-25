// [N-2 · Wave 6a] This file REPLACES a smoke test that cemented the defect.
// In its entire substance it read:
//
//     it("smoke: import and run without throwing", …)
//       let threw = false; try { await fn(); } catch { threw = true; }
//       expect(threw).toBe(false);
//
// So: "the job does not throw" — for a job whose body was `return
// {processed:0,alerts:0,skipped:0}`. The assertion could not tell the stub
// from a working implementation, and it would have forbidden the stub any
// refusal. Measured: with the old database double (`select` returns `[]`)
// the new code also runs through without throwing — the old test was green
// against both states and never checked anything. Its concern ("the job
// runs through when there is nothing to do") is the first assertion below,
// now with a statement.
//
// Two things are pinned down here:
//
//   1. `processRiskPredictionWeekly` no longer reports success without
//      having done anything. Before, the body was `const processed = 0; …;
//      return` with the comment "simplified stub for now" — and
//      `withCronInstrumentation` wrote a `job_run` row with
//      `status: "success"` for it every Monday.
//   2. `predictEscalation` computes what it claims to compute. The
//      function was complete but had no caller and no test.

import { describe, it, expect, vi, beforeEach } from "vitest";

const { modelRows } = vi.hoisted(() => ({
  modelRows: { current: [] as unknown[] },
}));

vi.mock("@grc/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => Promise.resolve(modelRows.current),
      }),
    }),
  },
  riskPredictionModel: { id: "id", status: "status" },
  // [OP-415] The job applies only the KRI trend model.
  isKriTrendModel: (m: { algorithm: string; targetMetric: string }) =>
    m.algorithm === "linear_trend" && m.targetMetric === "kri_value",
  predictKriTrend: vi.fn(),
  auditRiskPrediction: {},
  riskPredictionAlert: {},
}));

vi.mock("../../src/lib/cron-instrument", () => ({
  withCronInstrumentation: (_name: string, fn: unknown) => fn,
}));

// Static import, not `await import(...)`: vitest hoists `vi.mock` above the
// imports anyway, and `scripts/audit-dead-exports.mjs` builds its import
// index exclusively from static `import {…} from` forms (line 196 there) —
// to it, a dynamically imported symbol counts as dead.
import {
  processRiskPredictionWeekly,
  predictEscalation,
} from "../../src/crons/risk-prediction-weekly";

describe("risk-prediction-weekly — no success without a measurement", () => {
  beforeEach(() => {
    modelRows.current = [];
  });

  it("reports an honest zero when there is no active model", async () => {
    await expect(processRiskPredictionWeekly()).resolves.toEqual({
      processed: 0,
      alerts: 0,
      skipped: 0,
    });
  });

  // [OP-415] Models of an algorithm this build cannot apply are counted as
  // skipped, not processed; the KRI trend path runs against PostgreSQL in
  // risk-prediction-weekly.db.test.ts.
  it("counts models of other algorithms as skipped, not as processed", async () => {
    modelRows.current = [
      { id: "m1", orgId: "o1", algorithm: "arima", targetMetric: "kri_value" },
      {
        id: "m2",
        orgId: "o2",
        algorithm: "prophet",
        targetMetric: "risk_score",
      },
    ];
    await expect(processRiskPredictionWeekly()).resolves.toEqual({
      processed: 0,
      alerts: 0,
      skipped: 2,
    });
  });
});

describe("predictEscalation — the computation that was never called", () => {
  const zeroFeatures = {
    scoreTrend: 0,
    kriMomentum: 0,
    incidentFrequency: 0,
    findingBacklog: 0,
    controlEffectiveness: 0,
    daysSinceReview: 0,
  };

  it("returns exactly 50 % for bias 0 and zero features", () => {
    const r = predictEscalation(zeroFeatures, {}, 0);
    expect(r.probability).toBeCloseTo(50, 10);
  });

  it("stays within 0..100 for every input", () => {
    for (const bias of [-1e6, -10, 0, 10, 1e6]) {
      const r = predictEscalation(zeroFeatures, { scoreTrend: 3 }, bias);
      expect(r.probability).toBeGreaterThanOrEqual(0);
      expect(r.probability).toBeLessThanOrEqual(100);
    }
  });

  it("names the three strongest factors, sorted by contribution", () => {
    const r = predictEscalation(
      { ...zeroFeatures, scoreTrend: 1, kriMomentum: 2, findingBacklog: 5 },
      { scoreTrend: 1, kriMomentum: 1, findingBacklog: 1 },
      0,
    );
    expect(r.topFactors.map((f) => f.factor)).toEqual([
      "findingBacklog",
      "kriMomentum",
      "scoreTrend",
    ]);
    expect(r.topFactors).toHaveLength(3);
  });

  it("ranks a negative weight by its contribution, not as a deduction", () => {
    const r = predictEscalation(
      { ...zeroFeatures, scoreTrend: 1, kriMomentum: 10 },
      { scoreTrend: 1, kriMomentum: -1 },
      0,
    );
    expect(r.topFactors[0]?.factor).toBe("kriMomentum");
    expect(r.topFactors[0]?.contribution).toBe(10);
  });
});
