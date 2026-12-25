// Cron Job: Policy Reminder
// DAILY at 08:00 — Send reminders for pending acknowledgments approaching deadline
// Checks: configurable days before deadline (default 7d, 3d, 1d)

import { db, policyDistribution, policyAcknowledgment } from "@grc/db";
import { eq, and, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { catalogueNotification, insertNotification } from "../lib/notify";

import { log } from "../lib/logger";
interface PolicyReminderResult {
  processed: number;
  remindersSent: number;
  errors: string[];
}

export const processPolicyReminder = withCronInstrumentation(
  "policy-reminder",
  async (): Promise<PolicyReminderResult> => {
    const errors: string[] = [];
    let remindersSent = 0;
    const now = new Date();

    // Find all active distributions
    const activeDistributions = await db
      .select()
      .from(policyDistribution)
      .where(eq(policyDistribution.status, "active"));

    if (activeDistributions.length === 0) {
      log.info("[cron:policy-reminder] No active distributions found");
      return { processed: 0, remindersSent: 0, errors: [] };
    }

    for (const dist of activeDistributions) {
      try {
        const reminderDays = (dist.reminderDaysBefore as number[]) ?? [7, 3, 1];
        const deadlineDate = new Date(dist.deadline);
        const daysUntilDeadline = Math.ceil(
          (deadlineDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
        );

        // Only send reminders at configured day marks
        if (!reminderDays.includes(daysUntilDeadline)) {
          continue;
        }

        // Find pending acknowledgments
        const pendingAcks = await db
          .select()
          .from(policyAcknowledgment)
          .where(
            and(
              eq(policyAcknowledgment.distributionId, dist.id),
              sql`${policyAcknowledgment.status} IN ('pending', 'failed_quiz')`,
            ),
          );

        // [OP-497] Title and message come from the catalogue entry the
        // reader sees; they were an English sentence with a German date.
        const text = catalogueNotification("policy_reminder_acknowledgement", {
          policyTitle: dist.title,
          days: daysUntilDeadline,
          deadline: deadlineDate.toISOString().slice(0, 10),
        });

        for (const ack of pendingAcks) {
          try {
            await insertNotification(
              {
                userId: ack.userId,
                orgId: dist.orgId,
                type: "deadline_approaching",
                entityType: "policy_distribution",
                entityId: dist.id,
                title: text.title,
                message: text.message,
                channel: "both",
                templateKey: "policy_reminder",
                templateData: {
                  bodyKey: text.bodyKey,
                  bodyParams: text.bodyParams,
                  policyTitle: dist.title,
                  deadline: dist.deadline,
                  daysRemaining: daysUntilDeadline,
                  distributionId: dist.id,
                },
                createdAt: now,
                updatedAt: now,
              },
              { job: "policy-reminder" },
            );

            await db
              .update(policyAcknowledgment)
              .set({
                remindersSent: (ack.remindersSent ?? 0) + 1,
                updatedAt: now,
              })
              .where(eq(policyAcknowledgment.id, ack.id));

            remindersSent++;
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            errors.push(
              `Reminder for user ${ack.userId} in dist ${dist.id}: ${message}`,
            );
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        errors.push(`Distribution ${dist.id}: ${message}`);
      }
    }

    return { processed: activeDistributions.length, remindersSent, errors };
  },
);
