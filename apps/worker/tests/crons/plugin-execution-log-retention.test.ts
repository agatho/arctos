// [OP-522] plugin-execution-log-retention: every organisation's plugin
// execution log is purged with that organisation's own cutoff, the default
// (365 days) applies when the setting is unset, and a damaged setting never
// widens the deletion. `db` is mocked; the test reads the SQL parameters the
// cron sends.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  return dbMockFactory();
});

import { resetMockDb } from "../helpers/db-proxy";
import { chainable, type MockDb } from "../helpers/mock-db";

const NOW = new Date("2026-10-31T02:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const cutoff = (days: number) =>
  new Date(NOW.getTime() - days * DAY).toISOString();

let m: MockDb;

async function run() {
  const { processPluginExecutionLogRetention } =
    await import("../../src/crons/plugin-execution-log-retention");
  return (await processPluginExecutionLogRetention()) as {
    organisations: number;
    deleted: number;
    perOrg: { orgId: string; retentionDays: number; deleted: number }[];
  };
}

const sent = (i: number) => JSON.stringify(m.execute.mock.calls[i]![0]);

describe("processPluginExecutionLogRetention", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    m = resetMockDb();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("deletes each organisation's log with its own cutoff", async () => {
    m.select.mockReturnValue(
      chainable([
        { id: "org-a", settings: { pluginExecutionLogRetentionDays: 30 } },
        { id: "org-b", settings: { pluginExecutionLogRetentionDays: 730 } },
      ]),
    );
    m.execute
      .mockResolvedValueOnce([{ id: "1" }, { id: "2" }])
      .mockResolvedValueOnce([{ id: "3" }]);

    const result = await run();

    expect(m.execute).toHaveBeenCalledTimes(2);
    expect(sent(0)).toContain("plugin_execution_log");
    expect(sent(0)).toContain("org-a");
    expect(sent(0)).toContain(cutoff(30));
    expect(sent(1)).toContain("org-b");
    expect(sent(1)).toContain(cutoff(730));
    expect(result.deleted).toBe(3);
    expect(result.perOrg).toEqual([
      { orgId: "org-a", retentionDays: 30, deleted: 2 },
      { orgId: "org-b", retentionDays: 730, deleted: 1 },
    ]);
  });

  it("uses 365 days when the organisation has not set a period", async () => {
    m.select.mockReturnValue(
      chainable([
        { id: "org-a", settings: {} },
        { id: "org-b", settings: null },
      ]),
    );
    m.execute.mockResolvedValue([]);

    const result = await run();

    expect(sent(0)).toContain(cutoff(365));
    expect(sent(1)).toContain(cutoff(365));
    expect(result.perOrg.map((p) => p.retentionDays)).toEqual([365, 365]);
  });

  it("falls back to the default for a damaged setting instead of deleting more", async () => {
    m.select.mockReturnValue(
      chainable([
        { id: "org-a", settings: { pluginExecutionLogRetentionDays: -5 } },
        { id: "org-b", settings: { pluginExecutionLogRetentionDays: "7" } },
        { id: "org-c", settings: { pluginExecutionLogRetentionDays: 1 } },
      ]),
    );
    m.execute.mockResolvedValue([]);

    const result = await run();

    expect(result.perOrg.map((p) => p.retentionDays)).toEqual([365, 365, 365]);
    for (let i = 0; i < 3; i++) expect(sent(i)).toContain(cutoff(365));
  });

  it("handles the other organisations when one fails, then fails the run", async () => {
    m.select.mockReturnValue(
      chainable([
        { id: "org-a", settings: {} },
        { id: "org-b", settings: {} },
      ]),
    );
    m.execute
      .mockRejectedValueOnce(new Error("lock timeout"))
      .mockResolvedValueOnce([{ id: "1" }]);

    await expect(run()).rejects.toThrow(/1 organisation\(s\) failed/);
    expect(m.execute).toHaveBeenCalledTimes(2);
  });
});
