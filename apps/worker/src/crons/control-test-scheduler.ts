// Sprint 70: Control Test Scheduler Worker
// Runs every 15 minutes — schedules automated control tests

import { db, controlTestScript, controlTestExecution } from "@grc/db";
import { eq, and, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { reportJobError } from "../lib/job-runtime";

export const processControlTestScheduler = withCronInstrumentation(
  "control-test-scheduler",
  async (): Promise<{ scriptsChecked: number; testsScheduled: number }> => {
    // Find active automated scripts that need execution based on frequency
    const dueScripts = await db
      .select()
      .from(controlTestScript)
      .where(
        and(
          eq(controlTestScript.isActive, true),
          sql`${controlTestScript.testType} IN ('automated', 'hybrid')`,
          sql`${controlTestScript.frequency} IS NOT NULL`,
        ),
      );

    let testsScheduled = 0;

    for (const script of dueScripts) {
      try {
        // "on_demand" means a person starts the run. It used to fall through
        // to the weekly default, as did every value the table below does not
        // know.
        const frequencyMs = scheduleIntervalMs(script.frequency);
        if (frequencyMs === null) continue;

        // Check last execution time
        const [lastExec] = await db
          .select({
            createdAt: controlTestExecution.createdAt,
            status: controlTestExecution.status,
          })
          .from(controlTestExecution)
          .where(eq(controlTestExecution.scriptId, script.id))
          .orderBy(sql`${controlTestExecution.createdAt} DESC`)
          .limit(1);

        // A run that has not finished is not followed by another one. Without
        // this a script whose runs nobody completes collects one more open
        // run every interval.
        if (lastExec && isOpenExecution(lastExec.status)) continue;

        const lastRunAt = lastExec?.createdAt?.getTime() ?? 0;

        if (Date.now() - lastRunAt >= frequencyMs) {
          await db.insert(controlTestExecution).values({
            scriptId: script.id,
            orgId: script.orgId,
            controlId: script.controlId,
            status: "pending",
            triggeredBy: "scheduled",
            startedAt: new Date(),
          });
          testsScheduled++;
        }
      } catch (err) {
        // [WP9 · S10-11] was a silent catch — see lib/job-runtime.ts
        reportJobError(
          { job: "control-test-scheduler", scope: "Check last execution time" },
          err,
        );
      }
    }

    return { scriptsChecked: dueScripts.length, testsScheduled };
  },
);

const DAY_MS = 24 * 60 * 60 * 1000;

const INTERVAL_MS: Record<string, number> = {
  daily: DAY_MS,
  weekly: 7 * DAY_MS,
  monthly: 30 * DAY_MS,
  quarterly: 90 * DAY_MS,
};

/**
 * Interval of a scheduled frequency, or null when the script is not to be
 * scheduled: "on_demand", no frequency, or a value this job does not know.
 */
function scheduleIntervalMs(
  frequency: string | null | undefined,
): number | null {
  if (!frequency) return null;
  return INTERVAL_MS[frequency] ?? null;
}

/** True while a run is waiting for or in its execution. */
function isOpenExecution(status: string | null | undefined): boolean {
  return status === "pending" || status === "running";
}
