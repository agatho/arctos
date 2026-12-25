// [OP-470] data-quality-check: every active rule is evaluated and its run
// state stored; a rule that cannot be evaluated is stored as a failed run,
// and integrations hear about violations only when they went up.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { chainable, makeMockDb, type MockDb } from "../helpers/mock-db";

let mockDb: MockDb;
const evaluateDataQualityRule = vi.fn();
const postMessagingEvent = vi.fn();
const sets: unknown[] = [];
const tx = {
  execute: vi.fn(async () => []),
  update: vi.fn(() => {
    const c = chainable([]);
    (c.set as ReturnType<typeof vi.fn>).mockImplementation((v: unknown) => {
      sets.push(v);
      return c;
    });
    return c;
  }),
};

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
  dataValidationRule: {},
  evaluateDataQualityRule: (...args: unknown[]) =>
    evaluateDataQualityRule(...args),
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn(() => ({})),
  eq: vi.fn(() => ({})),
  sql: Object.assign(
    vi.fn(() => ({})),
    { raw: vi.fn(() => ({})) },
  ),
}));
vi.mock("../../src/lib/org-context", () => ({
  withOrgContext: async (_orgId: string, fn: (t: unknown) => unknown) => fn(tx),
}));
vi.mock("../../src/lib/messaging", () => ({
  postMessagingEvent: (...args: unknown[]) => postMessagingEvent(...args),
}));

const ORG = "11111111-1111-4111-8111-111111111111";

function rule(overrides: Record<string, unknown> = {}) {
  return {
    id: "q1",
    orgId: ORG,
    name: "Owner required",
    entityType: "risk",
    fieldName: "owner_id",
    ruleType: "required",
    configuration: {},
    severity: "high",
    isActive: true,
    lastViolationCount: 1,
    ...overrides,
  };
}

async function run() {
  const { processDataQualityCheck } =
    await import("../../src/crons/data-quality-check");
  return (await processDataQualityCheck()) as {
    processed: number;
    evaluated: number;
    failedRules: number;
    ok: boolean;
  };
}

describe("processDataQualityCheck", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    sets.length = 0;
    evaluateDataQualityRule.mockReset();
    postMessagingEvent.mockReset().mockResolvedValue({ sent: 1, failed: 0 });
    tx.execute.mockClear();
  });

  it("stores the outcome and reports an increase", async () => {
    mockDb.select.mockReturnValueOnce(chainable([rule()]));
    evaluateDataQualityRule.mockResolvedValue({
      checked: 20,
      violations: 3,
      sample: ["e1"],
    });
    const r = await run();
    expect(r).toMatchObject({
      processed: 1,
      evaluated: 1,
      failedRules: 0,
      ok: true,
    });
    expect(evaluateDataQualityRule).toHaveBeenCalledWith(tx, ORG, {
      entityType: "risk",
      fieldName: "owner_id",
      ruleType: "required",
      configuration: {},
    });
    expect(sets[0]).toMatchObject({
      lastRunStatus: "ok",
      lastCheckedCount: 20,
      lastViolationCount: 3,
      lastViolationSample: ["e1"],
    });
    expect(postMessagingEvent).toHaveBeenCalledWith(
      ORG,
      "data_quality.violations",
      expect.objectContaining({ text: "• Owner required: 3" }),
      { job: "data-quality-check" },
    );
  });

  it("stays quiet when the violations did not go up", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([rule({ lastViolationCount: 5 })]),
    );
    evaluateDataQualityRule.mockResolvedValue({
      checked: 20,
      violations: 5,
      sample: [],
    });
    await run();
    expect(postMessagingEvent).not.toHaveBeenCalled();
  });

  it("records a rule that cannot be evaluated as a failed run", async () => {
    mockDb.select.mockReturnValueOnce(chainable([rule()]));
    evaluateDataQualityRule.mockRejectedValue(
      new Error("canceling statement due to statement timeout"),
    );
    const r = await run();
    expect(r.failedRules).toBe(1);
    expect(sets[0]).toMatchObject({
      lastRunStatus: "error",
      lastRunError: "canceling statement due to statement timeout",
    });
    expect(sets[0]).not.toHaveProperty("lastViolationCount");
  });

  it("refuses a legacy entity type without evaluating it", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([rule({ entityType: "ledger" })]),
    );
    const r = await run();
    expect(r.failedRules).toBe(1);
    expect(evaluateDataQualityRule).not.toHaveBeenCalled();
    expect(sets[0]).toMatchObject({ lastRunStatus: "error" });
  });
});
