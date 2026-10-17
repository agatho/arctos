// [ARCTOS-FULL-2026-08-31 / OP-275, OP-282]
//
// This cron used to scan `notification` directly: no LIMIT, no row locking,
// sequential sends, and an inline 1 s + 5 s + 30 s sleep on every hard
// failure. That queue mechanics now lives in `@grc/mail`
// (`claimBatch`/`dispatchOnce`); this cron is only a scheduler handle on it,
// so the test surface shrinks to "does it report the dispatcher's numbers
// honestly".

import { describe, it, expect, vi, beforeEach } from "vitest";

const dispatchOnce = vi.fn();
vi.mock("@grc/mail", () => ({
  dispatchOnce,
  MAIL_PRIORITY: {
    statutory: 10,
    interactive: 20,
    operational: 30,
    digest: 40,
  },
}));

describe("scheduled-notifications cron", () => {
  beforeEach(() => {
    dispatchOnce.mockReset();
  });

  it("reports the dispatcher's numbers", async () => {
    dispatchOnce.mockResolvedValue({
      claimed: 7,
      sent: 6,
      skipped: 0,
      failedPermanent: 1,
      rescheduled: 0,
      rateLimitedWaits: 0,
      reclaimed: 2,
      durationMs: 120,
    });
    const { processScheduledNotifications } =
      await import("../../src/crons/scheduled-notifications");
    const result = await processScheduledNotifications();
    expect(result.sent).toBe(6);
    expect(result.reclaimed).toBe(2);
  });

  // A run that permanently failed a message is not a clean run. Reporting it as
  // success is the S10-12 shape: "partial failure reported as success".
  it("is not ok when a message failed permanently", async () => {
    dispatchOnce.mockResolvedValue({
      claimed: 1,
      sent: 0,
      skipped: 0,
      failedPermanent: 1,
      rescheduled: 0,
      rateLimitedWaits: 0,
      reclaimed: 0,
      durationMs: 5,
    });
    const { processScheduledNotifications } =
      await import("../../src/crons/scheduled-notifications");
    const result = await processScheduledNotifications();
    expect(result.ok).toBe(false);
  });
});
