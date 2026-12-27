import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  return dbMockFactory();
});

import { resetMockDb } from "../helpers/db-proxy";
import { chainable } from "../helpers/mock-db";

describe("processEamRuleEvaluator", () => {
  beforeEach(() => {
    const m = resetMockDb();
    m.select.mockReturnValue(chainable([]));
    m.execute.mockResolvedValue([]);
  });

  it("smoke: import and run without throwing", async () => {
    const mod: Record<string, unknown> =
      await import("../../src/crons/eam-rule-evaluator");
    const fn = mod["processEamRuleEvaluator"];
    expect(typeof fn).toBe("function");
    let threw = false;
    try {
      await Promise.resolve((fn as () => unknown)());
    } catch {
      threw = true;
    }
    expect(threw).toBe(false);
  });

  it("resolves every open violation of a rule nothing violates any more", async () => {
    const m = resetMockDb();
    m.select.mockReturnValueOnce(
      chainable([
        { id: "rule-1", orgId: "org-1", name: "EOL", ruleType: "lifecycle" },
      ]),
    );
    m.execute
      .mockResolvedValueOnce([]) // no violating element
      .mockResolvedValueOnce([{ id: "v-1" }, { id: "v-2" }]); // resolved
    const { processEamRuleEvaluator } =
      await import("../../src/crons/eam-rule-evaluator");
    const r = await processEamRuleEvaluator();
    expect(r).toEqual({
      rulesEvaluated: 1,
      newViolations: 0,
      resolvedViolations: 2,
    });

    // The statement must not compare against NULL: `NOT IN (NULL)` matches
    // no row, which left such violations open for good.
    const statement = JSON.stringify(m.execute.mock.calls[1]![0]);
    expect(statement).toContain("status = 'open'");
    expect(statement).not.toContain("NOT IN");
  });
});
