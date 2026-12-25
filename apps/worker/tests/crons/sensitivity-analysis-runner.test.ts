// [OP-521] Sensitivity analyses were stored and never computed. The runner
// fills the baseline VaR, the tornado and the waterfall from the scope and
// method of the linked VaR calculation, or of the organisation.
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  return dbMockFactory();
});

import { computeSensitivity } from "@grc/shared";
import { resetMockDb } from "../helpers/db-proxy";
import { chainable, type MockDb } from "../helpers/mock-db";
import { processSensitivityAnalysisRunner } from "../../src/crons/sensitivity-analysis-runner";

const RISK = {
  riskId: "bbbbbbbb-0000-4000-8000-000000000001",
  title: "Supplier outage",
  lefMin: "0.5000",
  lefMostLikely: "1.0000",
  lefMax: "2.0000",
  lmMin: "20000.00",
  lmMostLikely: "60000.00",
  lmMax: "300000.00",
};
const INPUT = {
  riskId: RISK.riskId,
  title: RISK.title,
  lefMin: 0.5,
  lefMostLikely: 1,
  lefMax: 2,
  lmMin: 20000,
  lmMostLikely: 60000,
  lmMax: 300000,
};
const PARAMS = [
  { parameter: "lef", label: "Frequency", lowValue: 0.5, highValue: 2 },
  { parameter: "lm_range", label: "Spread", lowValue: 0, highValue: 1.5 },
] as const;

let m: MockDb;
let sets: Array<Record<string, unknown>>;

beforeEach(() => {
  m = resetMockDb();
  sets = [];
  m.select.mockReturnValue(chainable([]));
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

describe("processSensitivityAnalysisRunner", () => {
  it("computes an unlinked analysis by the organisation's method and confidence", async () => {
    m.select
      .mockReturnValueOnce(
        chainable([
          {
            id: "analysis-1",
            orgId: "org-1",
            varCalculationId: null,
            scenariosJson: PARAMS,
          },
        ]),
      )
      .mockReturnValueOnce(
        chainable([
          {
            methodology: "fair",
            defaultIterations: 5000,
            confidenceLevel: "0.90",
          },
        ]),
      )
      .mockReturnValueOnce(chainable([RISK]));
    const result = await processSensitivityAnalysisRunner();
    expect(result).toMatchObject({ completed: 1, failed: 0 });
    const expected = computeSensitivity([INPUT], [...PARAMS], {
      methodology: "fair",
      iterations: 5000,
      seed: "analysis-1",
      confidenceLevel: 0.9,
    });
    expect(sets[0]).toMatchObject({
      status: "completed",
      baselineVar: expected.baselineVar.toFixed(2),
      tornadoData: expected.tornado,
      waterfallData: expected.waterfall,
      error: null,
    });
    expect(sets[0]!.computedAt).toBeInstanceOf(Date);
  });

  it("takes method, iterations and scope from the linked VaR calculation", async () => {
    m.select
      .mockReturnValueOnce(
        chainable([
          {
            id: "analysis-2",
            orgId: "org-1",
            varCalculationId: "calc-1",
            scenariosJson: PARAMS,
          },
        ]),
      )
      .mockReturnValueOnce(chainable([]))
      .mockReturnValueOnce(
        chainable([
          {
            methodology: "monte_carlo",
            iterations: 2000,
            riskIds: [RISK.riskId],
          },
        ]),
      )
      .mockReturnValueOnce(chainable([RISK]));
    await processSensitivityAnalysisRunner();
    const expected = computeSensitivity([INPUT], [...PARAMS], {
      methodology: "monte_carlo",
      iterations: 2000,
      seed: "analysis-2",
      confidenceLevel: 0.95,
    });
    expect(sets[0]).toMatchObject({
      status: "completed",
      baselineVar: expected.baselineVar.toFixed(2),
    });
    expect(sets[0]!.tornadoData).toMatchObject({
      methodology: "monte_carlo",
      iterations: 2000,
      confidenceLevel: 0.95,
    });
  });

  it("fails an analysis whose parameters the engine does not know", async () => {
    m.select.mockReturnValueOnce(
      chainable([
        {
          id: "analysis-3",
          orgId: "org-1",
          varCalculationId: null,
          scenariosJson: [
            { parameter: "headcount", label: "H", lowValue: 1, highValue: 2 },
          ],
        },
      ]),
    );
    const result = await processSensitivityAnalysisRunner();
    expect(result).toMatchObject({ completed: 0, failed: 1 });
    expect(sets[0]).toMatchObject({ status: "failed" });
  });

  it("fails an analysis when no risk in scope has FAIR parameters", async () => {
    m.select
      .mockReturnValueOnce(
        chainable([
          {
            id: "analysis-4",
            orgId: "org-1",
            varCalculationId: null,
            scenariosJson: PARAMS,
          },
        ]),
      )
      .mockReturnValueOnce(chainable([]))
      .mockReturnValueOnce(chainable([]));
    await processSensitivityAnalysisRunner();
    expect(sets[0]).toMatchObject({ status: "failed" });
    expect(String(sets[0]!.error)).toContain("no risk in scope");
  });
});
