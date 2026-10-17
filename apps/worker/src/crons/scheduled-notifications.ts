// Cron: drain the mail outbox.
//
// This job used to scan `notification` directly, without a LIMIT, without row
// locking, sending sequentially and sleeping 1 s + 5 s + 30 s inline on each
// hard failure (OP-275). The queue mechanics now live in @grc/mail; this file
// is the scheduler's handle on them.

import { dispatchOnce } from "@grc/mail";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { createRunReport } from "../lib/job-runtime";

export const processScheduledNotifications = withCronInstrumentation(
  "scheduled-notifications",
  async () => {
    const report = createRunReport("scheduled-notifications");
    const result = await dispatchOnce();

    // A permanently failed message is a dead letter. It must redden the run,
    // not hide inside a success (S10-12).
    for (let i = 0; i < result.failedPermanent; i++) {
      report.fail("email_delivery", new Error("message failed permanently"));
    }

    return report.toResult({
      claimed: result.claimed,
      sent: result.sent,
      skipped: result.skipped,
      failedPermanent: result.failedPermanent,
      rescheduled: result.rescheduled,
      rateLimitedWaits: result.rateLimitedWaits,
      abandoned: result.abandoned,
      reclaimed: result.reclaimed,
      durationMs: result.durationMs,
    });
  },
);
