// job-run-retention.ts
//
// [ARCTOS-FULL-2026-08-31 / WP9 · S10-02] Housekeeping for `job_run`, the
// operational log the new scheduler writes (migration 0435).
//
// [Wave 5c] The header stated "129 jobs, some at minute cadence, produce
// roughly 40k rows a day". Both figures are wrong. Re-measured on
// 2026-09-05, counted from `JOB_REGISTRY` and the 131 cron expressions:
//
//   registered jobs                                      131  (not 129)
//   runs per day                                       4.053  (not 40.000)
//   jobs with a cadence under five minutes                 1  (webhook-dispatch)
//
// [OP-281] mail-queue-health added afterwards: registered jobs is now 132.
// [OP-283] mail-ledger-prune added afterwards: registered jobs is now 133.
// [OP-368] module-background-processes added afterwards: now 134.
// [OP-470] reminder-rules, review-cycle-escalation, data-quality-check and
// [OP-472] control-monitoring-evaluator added afterwards: 138.
// [OP-483] ccm-collector added afterwards: now 139.
// [OP-487] attestation-reminder added afterwards: now 140.
// [OP-521] sensitivity-analysis-runner added afterwards: now 141.
// [OP-522] plugin-execution-log-retention added afterwards: now 142.
// [OP-357] bi-report-executor added afterwards: now 143.
//
// "some at minute cadence" describes exactly one job. The extrapolation
// was evidently "many jobs at minute cadence" and is off by a factor of
// ten. The clean-up decision itself remains right — 4.053 rows a day come
// to roughly 365.000 rows over the 90-day window, and without a purge the
// table keeps growing beyond anything it is meant to make observable.
// But a justification with a figure ten times too high is no justification.
// `apps/worker/tests/lib/job-catchup.test.ts` recomputes both values on
// every run and holds this comment to them.
//
// `job_run` is NOT evidence — it records that a job ran, not what it found —
// so a 90-day window is a retention decision, not an audit-trail question.
// Runs that failed are kept twice as long, because a failure is what an
// operator goes looking for weeks later.

import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";

export const processJobRunRetention = withCronInstrumentation(
  "job-run-retention",
  async (): Promise<{ deleted: number }> => {
    // A negative value is truthy in JS and would make the cutoff a FUTURE
    // date, deleting every settled and failed row regardless of age — the
    // same weakness fixed in mail-ledger-prune.ts. Clamp it: a retention
    // job must never be able to delete more because it was misconfigured.
    const configured = Number(process.env.JOB_RUN_RETENTION_DAYS);
    const KEEP_DAYS_OK =
      Number.isFinite(configured) && configured > 0
        ? Math.max(1, configured)
        : 90;
    const KEEP_DAYS_FAILED = KEEP_DAYS_OK * 2;

    const deleted = await db.execute(sql`
      DELETE FROM job_run
       WHERE (status IN ('success', 'skipped_locked')
              AND started_at < now() - (${KEEP_DAYS_OK} || ' days')::interval)
          OR (status IN ('failed', 'partial')
              AND started_at < now() - (${KEEP_DAYS_FAILED} || ' days')::interval)
          -- A row still marked "running" long after the fact is a crashed
          -- run; keep it as long as a failure, then drop it.
          OR (status = 'running'
              AND started_at < now() - (${KEEP_DAYS_FAILED} || ' days')::interval)
      RETURNING id`);
    return { deleted: (deleted as unknown as unknown[]).length };
  },
);
