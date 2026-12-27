import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  return dbMockFactory();
});

import { resetMockDb } from "../helpers/db-proxy";
import { chainable } from "../helpers/mock-db";

describe("processEamSuggestionCompute", () => {
  beforeEach(() => {
    const m = resetMockDb();
    m.select.mockReturnValue(chainable([]));
    m.execute.mockResolvedValue([]);
  });

  it("smoke: import and run without throwing", async () => {
    const mod: Record<string, unknown> =
      await import("../../src/crons/eam-suggestion-compute");
    const fn = mod["processEamSuggestionCompute"];
    expect(typeof fn).toBe("function");
    let threw = false;
    try {
      await Promise.resolve((fn as () => unknown)());
    } catch {
      threw = true;
    }
    expect(threw).toBe(false);
  });

  const row = { entity_id: "el-1", user_id: "user-1", org_id: "org-1" };

  it("inserts a hint that is not there yet", async () => {
    const m = resetMockDb();
    m.execute
      .mockResolvedValueOnce([row]) // rule 1 matches
      .mockResolvedValueOnce([]) // no existing row to refresh
      .mockResolvedValue([]);
    const { processEamSuggestionCompute } =
      await import("../../src/crons/eam-suggestion-compute");
    const r = await processEamSuggestionCompute();
    expect(r).toEqual({ suggestionsCreated: 1 });
    expect(m.insert).toHaveBeenCalledTimes(1);
  });

  it("refreshes an existing hint instead of adding a second row", async () => {
    const m = resetMockDb();
    m.execute
      .mockResolvedValueOnce([row]) // rule 1 matches
      .mockResolvedValueOnce([{ id: "suggestion-1" }]) // refreshed
      .mockResolvedValue([]);
    const { processEamSuggestionCompute } =
      await import("../../src/crons/eam-suggestion-compute");
    const r = await processEamSuggestionCompute();
    expect(r).toEqual({ suggestionsCreated: 0 });
    expect(m.insert).not.toHaveBeenCalled();
  });
});
