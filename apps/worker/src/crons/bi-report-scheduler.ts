// Sprint 77: BI Scheduled Report Runner
// Checks bi_scheduled_report.next_run_at and triggers report generation

import { db, biScheduledReport, biReportExecution } from "@grc/db";
import { eq, and, lte } from "drizzle-orm";
import { nextBiScheduleRun } from "@grc/shared";
import { withCronInstrumentation } from "../lib/cron-instrument";

import { log } from "../lib/logger";
interface BiReportSchedulerResult {
  checked: number;
  triggered: number;
  errors: number;
}

export const processBiReportScheduler = withCronInstrumentation(
  "bi-report-scheduler",
  async (): Promise<BiReportSchedulerResult> => {
    const now = new Date();
    const result: BiReportSchedulerResult = {
      checked: 0,
      triggered: 0,
      errors: 0,
    };

    const schedules = await db
      .select()
      .from(biScheduledReport)
      .where(
        and(
          eq(biScheduledReport.isActive, true),
          lte(biScheduledReport.nextRunAt, now),
        ),
      );

    result.checked = schedules.length;

    for (const schedule of schedules) {
      try {
        // Create execution record
        await db.insert(biReportExecution).values({
          orgId: schedule.orgId,
          reportId: schedule.reportId,
          scheduledReportId: schedule.id,
          outputFormat: schedule.outputFormat,
          parametersJson: schedule.parametersJson,
          status: "queued",
        });

        // Update schedule
        const nextRun = nextBiScheduleRun(schedule.frequency, now);
        await db
          .update(biScheduledReport)
          .set({ lastRunAt: now, nextRunAt: nextRun })
          .where(eq(biScheduledReport.id, schedule.id));

        result.triggered++;
      } catch (err) {
        log.error("[worker] bi-report-scheduler: Failed for schedule", {
          scheduleId: schedule.id,
          err,
        });
        result.errors++;
      }
    }

    return result;
  },
);
