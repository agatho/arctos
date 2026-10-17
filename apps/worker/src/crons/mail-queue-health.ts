// Cron: mail queue health (OP-281, spec §7.2).
//
// Before this existed, a growing backlog in `email_delivery` could only be
// inferred from silence — nobody watching the outbox noticed until a report
// or a statutory-deadline mail went out late. This cron turns two conditions
// into a red row in the job monitor that already exists (`job_run`,
// scheduler.ts), instead of standing up a second alerting path:
//
//   1. the oldest queued message has been waiting too long;
//   2. at least one message failed permanently in the last 24 hours.

import { readQueueGauges } from "@grc/mail";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { createRunReport } from "../lib/job-runtime";

const OLDEST_QUEUED_WARN_SECONDS = 1800; // 30 min

export const processMailQueueHealth = withCronInstrumentation(
  "mail-queue-health",
  async () => {
    const report = createRunReport("mail-queue-health");
    const gauges = await readQueueGauges();

    if (gauges.oldestQueuedAgeSeconds > OLDEST_QUEUED_WARN_SECONDS) {
      report.fail(
        "mail-queue",
        new Error(
          `oldest queued message is ${gauges.oldestQueuedAgeSeconds}s old`,
        ),
      );
    }
    if (gauges.failedLast24h > 0) {
      report.fail(
        "mail-dead-letters",
        new Error(`${gauges.failedLast24h} messages failed in the last 24 h`),
      );
    }

    return report.toResult({ ...gauges });
  },
);
