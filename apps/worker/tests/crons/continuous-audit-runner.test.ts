import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  return dbMockFactory();
});

import { resetMockDb } from "../helpers/db-proxy";
import { chainable } from "../helpers/mock-db";

describe("processContinuousAuditRunner", () => {
  beforeEach(() => {
    const m = resetMockDb();
    m.select.mockReturnValue(chainable([]));
    m.execute.mockResolvedValue([]);
  });

  it("smoke: import and run without throwing", async () => {
    const mod: Record<string, unknown> =
      await import("../../src/crons/continuous-audit-runner");
    const fn = mod["processContinuousAuditRunner"];
    expect(typeof fn).toBe("function");
    let threw = false;
    try {
      await Promise.resolve((fn as () => unknown)());
    } catch {
      threw = true;
    }
    expect(threw).toBe(false);
  });

  // [OP-362] The database test covers this against PostgreSQL; this one runs
  // without a database, where the coverage job measures the worker.
  it("stores new exceptions only for records not flagged before", async () => {
    const m = resetMockDb();
    const known = "11111111-1111-4111-8111-111111111111";
    const fresh = "22222222-2222-4222-8222-222222222222";
    m.select
      .mockReturnValueOnce(
        chainable([
          {
            id: "rule-1",
            orgId: "org-1",
            name: "Unowned risks",
            ruleType: "custom_sql",
            dataSource: { query: "SELECT id FROM risk", entityType: "risk" },
          },
        ]),
      )
      .mockReturnValueOnce(chainable([{ entityId: known }]));
    m.execute.mockResolvedValue([
      { id: known },
      { id: fresh },
      { title: "row without an id" },
    ]);
    const resultInsert = chainable([{ id: "result-1" }]);
    const exceptionInsert = chainable([]);
    m.insert
      .mockReturnValueOnce(resultInsert)
      .mockReturnValueOnce(exceptionInsert);

    const { processContinuousAuditRunner } =
      await import("../../src/crons/continuous-audit-runner");
    const out = await processContinuousAuditRunner();

    expect(out).toMatchObject({ processed: 1, exceptionsFound: 1, errors: 0 });
    const resultValues = (resultInsert.values as ReturnType<typeof vi.fn>).mock
      .calls[0]![0] as { exceptionCount: number };
    expect(resultValues.exceptionCount).toBe(3);
    const stored = (exceptionInsert.values as ReturnType<typeof vi.fn>).mock
      .calls[0]![0] as Array<{ entityId?: string; entityType?: string }>;
    expect(stored.map((e) => e.entityId)).toEqual([fresh, undefined]);
    expect(stored.every((e) => e.entityType === "risk")).toBe(true);
  });

  // [OP-403] Without a database: each built-in check maps its rows to
  // exceptions, and a malformed rule is an error result.
  it.each([
    [
      "segregation_of_duties",
      { conflicting_roles: ["risk_manager", "auditor"] },
      [{ id: "u-1", name: "Dana" }],
      "Dana holds both risk_manager and auditor",
    ],
    [
      "lines_of_defense_independence",
      {},
      [{ id: "u-2", name: "Eli", first_line: ["control_owner"] }],
      "Eli is auditor (third line) and control_owner (first line)",
    ],
    [
      "stale_control_tests",
      { max_age_days: 365 },
      [{ id: "c-1", title: "Backup restore", last_test: null }],
      "Backup restore: never tested",
    ],
  ])("runs the built-in check %s", async (checkType, condition, rows, text) => {
    const m = resetMockDb();
    m.select
      .mockReturnValueOnce(
        chainable([
          {
            id: "rule-b",
            orgId: "org-1",
            name: "Built-in",
            ruleType: "builtin",
            dataSource: { check_type: checkType },
            condition,
          },
        ]),
      )
      .mockReturnValueOnce(chainable([]));
    m.execute.mockResolvedValue(rows);
    const resultInsert = chainable([{ id: "result-b" }]);
    const exceptionInsert = chainable([]);
    m.insert
      .mockReturnValueOnce(resultInsert)
      .mockReturnValueOnce(exceptionInsert);

    const { processContinuousAuditRunner } =
      await import("../../src/crons/continuous-audit-runner");
    const out = await processContinuousAuditRunner();

    expect(out).toMatchObject({ processed: 1, exceptionsFound: 1, errors: 0 });
    const stored = (exceptionInsert.values as ReturnType<typeof vi.fn>).mock
      .calls[0]![0] as Array<{ description: string }>;
    expect(stored.map((e) => e.description)).toEqual([text]);
  });

  it("records a built-in rule with an unknown role as an error", async () => {
    const m = resetMockDb();
    m.select.mockReturnValueOnce(
      chainable([
        {
          id: "rule-x",
          orgId: "org-1",
          name: "Bad",
          ruleType: "builtin",
          dataSource: { check_type: "segregation_of_duties" },
          condition: { conflicting_roles: ["payment_creator", "auditor"] },
        },
      ]),
    );
    const errorInsert = chainable([]);
    m.insert.mockReturnValueOnce(errorInsert);
    const { processContinuousAuditRunner } =
      await import("../../src/crons/continuous-audit-runner");
    const out = await processContinuousAuditRunner();
    expect(out).toMatchObject({ processed: 1, errors: 1 });
    const values = (errorInsert.values as ReturnType<typeof vi.fn>).mock
      .calls[0]![0] as { resultStatus: string; errorMessage: string };
    expect(values.resultStatus).toBe("error");
    expect(values.errorMessage).toContain("payment_creator");
  });
});
