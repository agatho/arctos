// Cron: mail ledger retention (OP-283, spec §7.4).
//
// The ledger stores recipient addresses and template payloads — personal
// data. Keeping it forever is a storage-limitation problem under GDPR
// Art. 5(1)(e), not just a disk one. The retention rule is asymmetric on
// purpose and must stay that way:
//
//   * `sent` and `skipped` rows are pruned after `MAIL_RETENTION_DAYS`
//     (default 90).
//   * `failed` rows are kept TWICE as long — a dead letter is evidence and
//     should outlive the incident that caused it.
//   * `queued` and `sending` rows are NEVER pruned, at any age. Deleting an
//     undelivered message would silently lose mail; only the send path is
//     allowed to move a row out of those two states.

import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { createRunReport } from "../lib/job-runtime";

export const processMailLedgerPrune = withCronInstrumentation(
  "mail-ledger-prune",
  async () => {
    const report = createRunReport("mail-ledger-prune");
    // A negative value is truthy in JS and would make the cutoff a FUTURE
    // date, deleting every settled and failed row regardless of age. Clamp
    // it: a retention job must never be able to delete more because it was
    // misconfigured.
    const configured = Number(process.env.MAIL_RETENTION_DAYS);
    const days =
      Number.isFinite(configured) && configured > 0
        ? Math.max(1, configured)
        : 90;

    const settled = (await db.execute(sql`
      DELETE FROM email_delivery
       WHERE status IN ('sent', 'skipped')
         AND updated_at < now() - make_interval(days => ${days})
      RETURNING id
    `)) as unknown as unknown[];

    const failed = (await db.execute(sql`
      DELETE FROM email_delivery
       WHERE status = 'failed'
         AND updated_at < now() - make_interval(days => ${days * 2})
      RETURNING id
    `)) as unknown as unknown[];

    return report.toResult({
      retentionDays: days,
      prunedSettled: settled.length,
      prunedFailed: failed.length,
    });
  },
);
