// [OP-521] The runner computes a calculation over its stored risk selection
// by its stored method; it used to simulate every FAIR risk by Monte Carlo
// whatever the calculation said.
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  return dbMockFactory();
});

import { computeVar } from "@grc/shared";
import { resetMockDb } from "../helpers/db-proxy";
import { chainable, type MockDb } from "../helpers/mock-db";
import { processVarCalculationRunner } from "../../src/crons/var-calculation-runner";

const RISK_A = {
  riskId: "aaaaaaaa-0000-4000-8000-000000000001",
  title: "Ransomware",
  lefMin: "0.2000",
  lefMostLikely: "1.0000",
  lefMax: "3.0000",
  lmMin: "10000.00",
  lmMostLikely: "50000.00",
  lmMax: "400000.00",
};

const asInput = (r: typeof RISK_A) => ({
  riskId: r.riskId,
  title: r.title,
  lefMin: Number(r.lefMin),
  lefMostLikely: Number(r.lefMostLikely),
  lefMax: Number(r.lefMax),
  lmMin: Number(r.lmMin),
  lmMostLikely: Number(r.lmMostLikely),
  lmMax: Number(r.lmMax),
});

let m: MockDb;
let sets: Array<Record<string, unknown>>;

function queue(calc: Record<string, unknown>, risks: unknown[]) {
  m.select
    .mockReturnValueOnce(chainable([calc]))
    .mockReturnValueOnce(chainable(risks));
}

beforeEach(() => {
  m = resetMockDb();
  sets = [];
  m.select.mockReturnValue(chainable([]));
  // claimRow: the guarded UPDATE returns the claimed row.
  m.execute.mockResolvedValue([{ id: "claimed" }]);
  m.update.mockImplementation(() => {
    const chain = chainable([]);
    chain.set = vi.fn((values: Record<string, unknown>) => {
      sets.push(values);
      return chain;
    });
    return chain;
  });
});

describe("processVarCalculationRunner", () => {
  it("computes the analytical FAIR method when the calculation asks for it", async () => {
    queue(
      {
        id: "calc-fair",
        orgId: "org-1",
        methodology: "fair",
        iterations: 10000,
        riskIds: [RISK_A.riskId],
      },
      [RISK_A],
    );
    const result = await processVarCalculationRunner();
    expect(result).toMatchObject({ completed: 1, failed: 0 });
    const expected = computeVar([asInput(RISK_A)], {
      methodology: "fair",
      iterations: 10000,
      seed: "calc-fair",
    });
    expect(sets[0]).toMatchObject({
      status: "completed",
      riskCount: 1,
      varP95: expected.varP95.toFixed(2),
      expectedLoss: expected.expectedLoss.toFixed(2),
      standardDeviation: expected.standardDeviation.toFixed(2),
      riskContributions: expected.riskContributions,
      error: null,
    });
    expect(sets[0]!.computedAt).toBeInstanceOf(Date);
  });

  it("runs Monte Carlo with the stored iterations, seeded with the calculation id", async () => {
    queue(
      {
        id: "calc-mc",
        orgId: "org-1",
        methodology: "monte_carlo",
        iterations: 2000,
        riskIds: null,
      },
      [RISK_A],
    );
    await processVarCalculationRunner();
    const expected = computeVar([asInput(RISK_A)], {
      methodology: "monte_carlo",
      iterations: 2000,
      seed: "calc-mc",
    });
    expect(sets[0]).toMatchObject({
      status: "completed",
      varP50: expected.varP50.toFixed(2),
      varP99: expected.varP99.toFixed(2),
      histogram: expected.histogram,
    });
  });

  it("fails a selection of which a risk has lost its FAIR parameters", async () => {
    queue(
      {
        id: "calc-gone",
        orgId: "org-1",
        methodology: "fair",
        iterations: 10000,
        riskIds: [RISK_A.riskId, "aaaaaaaa-0000-4000-8000-000000000002"],
      },
      [RISK_A],
    );
    const result = await processVarCalculationRunner();
    expect(result).toMatchObject({ completed: 0, failed: 1 });
    expect(sets[0]).toMatchObject({ status: "failed" });
    expect(String(sets[0]!.error)).toContain("1 of the 2 selected risks");
  });

  it("leaves a calculation alone that another worker claimed", async () => {
    m.execute.mockResolvedValue([]);
    queue(
      {
        id: "calc-taken",
        orgId: "org-1",
        methodology: "fair",
        iterations: 10000,
        riskIds: null,
      },
      [RISK_A],
    );
    const result = await processVarCalculationRunner();
    expect(result).toMatchObject({ queued: 1, completed: 0, failed: 0 });
    expect(sets).toEqual([]);
  });
});
