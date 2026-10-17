// Task 17 (spec §7.4): retention for `email_delivery`, the mail delivery
// ledger. The ledger holds recipient addresses and template payloads —
// personal data — so this is a GDPR Art. 5(1)(e) storage-limitation control,
// not mere housekeeping. The rule is asymmetric on purpose:
//
//   * `sent` / `skipped` rows are pruned after MAIL_RETENTION_DAYS.
//   * `failed` rows are kept TWICE as long (a dead letter is evidence).
//   * `queued` / `sending` rows are NEVER pruned, at any age.
//
// No live database here (worktree DB is unusable) — `db.execute` is mocked
// and we assert on the SQL text/params the cron actually sends, the same
// pattern used by tests/crons/benchmark-aggregator.test.ts.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeMockDb, type MockDb } from "../helpers/mock-db";

let mockDb: MockDb;

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
}));

async function run() {
  const { processMailLedgerPrune } =
    await import("../../src/crons/mail-ledger-prune");
  return processMailLedgerPrune();
}

function queryText(callIndex: number): string {
  const arg = mockDb.execute.mock.calls[callIndex]![0];
  return JSON.stringify(arg);
}

describe("processMailLedgerPrune", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    delete process.env.MAIL_RETENTION_DAYS;
  });

  it("deletes sent/skipped rows older than MAIL_RETENTION_DAYS and failed rows older than twice that", async () => {
    process.env.MAIL_RETENTION_DAYS = "90";
    mockDb.execute
      .mockResolvedValueOnce([{ id: "a" }, { id: "b" }]) // settled: sent+skipped
      .mockResolvedValueOnce([{ id: "c" }]); // failed

    const result = (await run()) as {
      retentionDays: number;
      prunedSettled: number;
      prunedFailed: number;
      ok: boolean;
    };

    expect(mockDb.execute).toHaveBeenCalledTimes(2);
    expect(result.retentionDays).toBe(90);
    expect(result.prunedSettled).toBe(2);
    expect(result.prunedFailed).toBe(1);
    expect(result.ok).toBe(true);

    const settledQuery = queryText(0);
    expect(settledQuery).toContain("'sent'");
    expect(settledQuery).toContain("'skipped'");
    expect(settledQuery).toContain("90");
    expect(settledQuery).not.toContain("'failed'");

    const failedQuery = queryText(1);
    expect(failedQuery).toContain("'failed'");
    // Twice the retention window (90 * 2 = 180).
    expect(failedQuery).toContain("180");
  });

  it("never targets queued or sending rows in either delete, however old they are", async () => {
    process.env.MAIL_RETENTION_DAYS = "1"; // aggressively short — still must not matter
    mockDb.execute.mockResolvedValue([]);

    await run();

    expect(mockDb.execute).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 2; i++) {
      const text = queryText(i);
      expect(text).not.toContain("'queued'");
      expect(text).not.toContain("'sending'");
    }
  });

  it("keeps failed rows twice as long as sent/skipped, for a non-default retention window", async () => {
    process.env.MAIL_RETENTION_DAYS = "30";
    mockDb.execute.mockResolvedValue([]);

    const result = (await run()) as { retentionDays: number };
    expect(result.retentionDays).toBe(30);

    expect(queryText(0)).toContain("30");
    expect(queryText(1)).toContain("60");
  });

  it("falls back to 90 days when MAIL_RETENTION_DAYS is unset", async () => {
    mockDb.execute.mockResolvedValue([]);

    const result = (await run()) as { retentionDays: number };
    expect(result.retentionDays).toBe(90);
    expect(queryText(0)).toContain("90");
    expect(queryText(1)).toContain("180");
  });

  it("clamps a negative MAIL_RETENTION_DAYS instead of widening the deletion window into the future", async () => {
    // A negative value is truthy (`Number("-5") || 90` would keep -5), and
    // make_interval(days => -5) makes the cutoff a FUTURE date — matching
    // essentially every settled and failed row regardless of true age. This
    // must fall back to the same safe default as an unset value, not to a
    // wider window.
    process.env.MAIL_RETENTION_DAYS = "-5";
    mockDb.execute.mockResolvedValue([]);

    const result = (await run()) as { retentionDays: number };
    expect(result.retentionDays).toBe(90);
    expect(queryText(0)).toContain("90");
    expect(queryText(1)).toContain("180");
    // Never a negative interval, at either query.
    expect(queryText(0)).not.toContain("-5");
    expect(queryText(1)).not.toContain("-10");
  });

  it("clamps a zero MAIL_RETENTION_DAYS to the safe default rather than treating it as 'delete everything now'", async () => {
    process.env.MAIL_RETENTION_DAYS = "0";
    mockDb.execute.mockResolvedValue([]);

    const result = (await run()) as { retentionDays: number };
    expect(result.retentionDays).toBe(90);
  });

  it("lets a database error propagate instead of swallowing it", async () => {
    process.env.MAIL_RETENTION_DAYS = "90";
    mockDb.execute.mockRejectedValueOnce(new Error("connection reset"));

    await expect(run()).rejects.toThrow("connection reset");
  });
});
