import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  return dbMockFactory();
});

import { resetMockDb } from "../helpers/db-proxy";
import { chainable } from "../helpers/mock-db";

describe("processSimulationRunner", () => {
  beforeEach(() => {
    const m = resetMockDb();
    m.select.mockReturnValue(chainable([]));
    m.execute.mockResolvedValue([]);
  });

  it("smoke: import and run without throwing", async () => {
    const mod: Record<string, unknown> =
      await import("../../src/crons/simulation-runner");
    const fn = mod["processSimulationRunner"];
    expect(typeof fn).toBe("function");
    let threw = false;
    try {
      await Promise.resolve((fn as () => unknown)());
    } catch {
      threw = true;
    }
    expect(threw).toBe(false);
  });

  // [OP-405] Without a database: a locked monte_carlo run is computed and
  // its three results are written.
  it("computes a monte_carlo run and writes its results", async () => {
    const m = resetMockDb();
    m.select.mockReturnValueOnce(chainable([{ id: "run-1" }]));
    m.execute
      .mockResolvedValueOnce([
        {
          id: "run-1",
          org_id: "org-1",
          scenario_id: "sc-1",
          iterations: 1000,
          confidence_level: "95",
          simulation_type: "monte_carlo",
        },
      ])
      .mockResolvedValueOnce([]) // set_config
      .mockResolvedValueOnce([
        {
          parameterKey: "frequency",
          minValue: null,
          maxValue: null,
          defaultValue: "1",
          distribution: "fixed",
          unit: null,
        },
        {
          parameterKey: "impact",
          minValue: "100",
          maxValue: "300",
          defaultValue: "200",
          distribution: "triangular",
          unit: "EUR",
        },
      ])
      .mockResolvedValue([]);
    const resultInsert = chainable([]);
    m.insert.mockReturnValueOnce(resultInsert);
    const { processSimulationRunner } =
      await import("../../src/crons/simulation-runner");
    const out = await processSimulationRunner();
    expect(out).toMatchObject({ runsCompleted: 1, runsFailed: 0 });
    const rows = (resultInsert.values as ReturnType<typeof vi.fn>).mock
      .calls[0]![0] as Array<{ metricKey: string; unit: string | null }>;
    expect(rows.map((r) => r.metricKey)).toEqual([
      "annual_loss",
      "event_count",
      "value_at_risk",
    ]);
  });
});
