// [OP-281] The health cron itself does no querying — `readQueueGauges`
// (packages/mail) owns the SQL, tested against a real database in
// packages/mail/tests/db/gauges.test.ts. This suite only checks the cron's
// own logic: does it turn the two unhealthy conditions into a failed run via
// `report.fail`, and does a healthy queue come back `ok: true`.

import { describe, it, expect, vi, beforeEach } from "vitest";

const readQueueGauges = vi.fn();
vi.mock("@grc/mail", () => ({
  readQueueGauges,
}));

function healthyGauges() {
  return {
    queuedTotal: 0,
    oldestQueuedAgeSeconds: 0,
    byPriority: {},
    failedLast24h: 0,
    sendingTotal: 0,
  };
}

describe("mail-queue-health cron", () => {
  beforeEach(() => {
    readQueueGauges.mockReset();
  });

  it("is ok for a healthy queue", async () => {
    readQueueGauges.mockResolvedValue(healthyGauges());
    const { processMailQueueHealth } =
      await import("../../src/crons/mail-queue-health");
    const result = await processMailQueueHealth();
    expect(result.ok).toBe(true);
    expect(result.failed).toBe(0);
    expect(result.queuedTotal).toBe(0);
  });

  it("fails when the oldest queued message exceeds the threshold", async () => {
    readQueueGauges.mockResolvedValue({
      ...healthyGauges(),
      queuedTotal: 5,
      oldestQueuedAgeSeconds: 1801, // just over the 30 min warn threshold
    });
    const { processMailQueueHealth } =
      await import("../../src/crons/mail-queue-health");
    const result = await processMailQueueHealth();
    expect(result.ok).toBe(false);
    expect(result.failed).toBeGreaterThanOrEqual(1);
  });

  it("fails when a message failed permanently in the last 24h", async () => {
    readQueueGauges.mockResolvedValue({
      ...healthyGauges(),
      failedLast24h: 2,
    });
    const { processMailQueueHealth } =
      await import("../../src/crons/mail-queue-health");
    const result = await processMailQueueHealth();
    expect(result.ok).toBe(false);
    expect(result.failed).toBeGreaterThanOrEqual(1);
  });

  it("fails once per condition when both are unhealthy", async () => {
    readQueueGauges.mockResolvedValue({
      ...healthyGauges(),
      oldestQueuedAgeSeconds: 9999,
      failedLast24h: 1,
    });
    const { processMailQueueHealth } =
      await import("../../src/crons/mail-queue-health");
    const result = await processMailQueueHealth();
    expect(result.ok).toBe(false);
    expect(result.failed).toBe(2);
  });

  it("does not flag a message exactly at the threshold", async () => {
    readQueueGauges.mockResolvedValue({
      ...healthyGauges(),
      oldestQueuedAgeSeconds: 1800,
    });
    const { processMailQueueHealth } =
      await import("../../src/crons/mail-queue-health");
    const result = await processMailQueueHealth();
    expect(result.ok).toBe(true);
  });
});
