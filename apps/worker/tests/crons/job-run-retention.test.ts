// job-run-retention.ts: retention for `job_run`, the operational log the
// scheduler writes for every cron execution. Not evidence (it records that a
// job ran, not what it found), so a plain age-based purge is correct — but
// the retention window itself must be clamped the same way
// mail-ledger-prune.ts is, and for the same reason:
//
//   `Number(process.env.JOB_RUN_RETENTION_DAYS ?? 90)` on a negative value
//   is truthy/finite and passes straight through, making
//   `make_interval(days => -5)` a FUTURE cutoff — deleting essentially every
//   row regardless of true age.
//
// No live database here (worktree DB is unusable) — `db.execute` is mocked
// and we assert on the SQL text/params the cron actually sends, the same
// pattern used by tests/crons/mail-ledger-prune.test.ts.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeMockDb, type MockDb } from "../helpers/mock-db";

let mockDb: MockDb;

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
}));

async function run() {
  const { processJobRunRetention } =
    await import("../../src/crons/job-run-retention");
  return processJobRunRetention();
}

function queryText(callIndex: number): string {
  const arg = mockDb.execute.mock.calls[callIndex]![0];
  return JSON.stringify(arg);
}

describe("processJobRunRetention", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    delete process.env.JOB_RUN_RETENTION_DAYS;
  });

  it("deletes success/skipped_locked rows older than JOB_RUN_RETENTION_DAYS and failed/partial/running rows older than twice that", async () => {
    process.env.JOB_RUN_RETENTION_DAYS = "90";
    mockDb.execute.mockResolvedValueOnce([{ id: "a" }, { id: "b" }]);

    const result = (await run()) as { deleted: number };

    expect(mockDb.execute).toHaveBeenCalledTimes(1);
    expect(result.deleted).toBe(2);

    const query = queryText(0);
    expect(query).toContain("'success'");
    expect(query).toContain("'skipped_locked'");
    expect(query).toContain("'failed'");
    expect(query).toContain("'partial'");
    expect(query).toContain("'running'");
    expect(query).toContain("90");
    expect(query).toContain("180");
  });

  it("falls back to 90 days when JOB_RUN_RETENTION_DAYS is unset", async () => {
    mockDb.execute.mockResolvedValue([]);

    await run();

    const query = queryText(0);
    expect(query).toContain("90");
    expect(query).toContain("180");
  });

  it("clamps a negative JOB_RUN_RETENTION_DAYS instead of widening the deletion window into the future", async () => {
    // A negative value is truthy (`Number("-5") || 90` would keep -5), and
    // make_interval(days => -5) makes the cutoff a FUTURE date — matching
    // essentially every row regardless of true age. This must fall back to
    // the same safe default as an unset value, not to a wider window.
    process.env.JOB_RUN_RETENTION_DAYS = "-5";
    mockDb.execute.mockResolvedValue([]);

    await run();

    const query = queryText(0);
    expect(query).toContain("90");
    expect(query).toContain("180");
    expect(query).not.toContain("-5");
    expect(query).not.toContain("-10");
  });

  it("clamps a zero JOB_RUN_RETENTION_DAYS to the safe default rather than treating it as 'delete everything now'", async () => {
    process.env.JOB_RUN_RETENTION_DAYS = "0";
    mockDb.execute.mockResolvedValue([]);

    await run();

    const query = queryText(0);
    expect(query).toContain("90");
    expect(query).toContain("180");
  });

  it("keeps failed/partial/running rows twice as long as success/skipped_locked, for a non-default retention window", async () => {
    process.env.JOB_RUN_RETENTION_DAYS = "30";
    mockDb.execute.mockResolvedValue([]);

    await run();

    const query = queryText(0);
    expect(query).toContain("30");
    expect(query).toContain("60");
  });

  it("lets a database error propagate instead of swallowing it", async () => {
    process.env.JOB_RUN_RETENTION_DAYS = "90";
    mockDb.execute.mockRejectedValueOnce(new Error("connection reset"));

    await expect(run()).rejects.toThrow("connection reset");
  });
});
