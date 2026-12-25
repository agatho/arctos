// [OP-483] The CCM collector cron: which connectors are due, and that each
// due one is collected and recorded in its organisation's context.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { chainable, makeMockDb, type MockDb } from "../helpers/mock-db";

let mockDb: MockDb;
const collectMock = vi.fn();
const recordMock = vi.fn();
const orgContextMock = vi.fn();

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
  ccmConnector: { isActive: "is_active" },
  get collectForConnector() {
    return collectMock;
  },
  get recordCcmRun() {
    return recordMock;
  },
}));

vi.mock("../../src/lib/org-context", () => ({
  get withOrgContext() {
    return orgContextMock;
  },
}));

describe("processCcmCollector", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    collectMock.mockReset();
    recordMock.mockReset();
    orgContextMock.mockReset();
    orgContextMock.mockImplementation(
      async (_orgId: string, fn: (tx: unknown) => unknown) => fn("tx"),
    );
  });

  it("collects the due connectors and records them per organisation", async () => {
    const due = {
      id: "c1",
      orgId: "o1",
      schedule: "hourly",
      lastRunAt: null,
    };
    const notDue = {
      id: "c2",
      orgId: "o2",
      schedule: "weekly",
      lastRunAt: new Date(),
    };
    mockDb.select.mockReturnValue(chainable([due, notDue]));
    collectMock.mockResolvedValue({ evaluationResult: "pass", score: 100 });
    recordMock.mockResolvedValue(2);

    const { processCcmCollector } =
      await import("../../src/crons/ccm-collector");
    const result = (await processCcmCollector()) as unknown as {
      collected: number;
      evidence: number;
      ok: boolean;
    };

    expect(collectMock).toHaveBeenCalledTimes(1);
    expect(collectMock).toHaveBeenCalledWith(due);
    expect(orgContextMock).toHaveBeenCalledWith("o1", expect.any(Function));
    expect(recordMock).toHaveBeenCalledWith(
      "tx",
      due,
      { evaluationResult: "pass", score: 100 },
      expect.any(Date),
    );
    expect(result).toMatchObject({ collected: 1, evidence: 2, ok: true });
  });

  it("reports a failing connector and goes on with the next", async () => {
    mockDb.select.mockReturnValue(
      chainable([
        { id: "c1", orgId: "o1", schedule: "daily", lastRunAt: null },
        { id: "c2", orgId: "o1", schedule: "daily", lastRunAt: null },
      ]),
    );
    collectMock.mockResolvedValue({ evaluationResult: "error", score: null });
    recordMock
      .mockRejectedValueOnce(new Error("db down"))
      .mockResolvedValueOnce(1);

    const { processCcmCollector } =
      await import("../../src/crons/ccm-collector");
    const result = (await processCcmCollector()) as unknown as {
      collected: number;
      ok: boolean;
      failed: number;
    };
    expect(result).toMatchObject({ collected: 1, ok: false, failed: 1 });
  });
});
