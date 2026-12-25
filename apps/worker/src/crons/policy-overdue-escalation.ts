// Cron Job: Policy Overdue Escalation
// WEEKLY — Mark overdue acknowledgments, escalate to distribution creator

import { db, policyDistribution, policyAcknowledgment } from "@grc/db";
import { eq, and, sql, lt } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { catalogueNotification, insertNotification } from "../lib/notify";

interface PolicyOverdueResult {
  processed: number;
  markedOverdue: number;
  escalationsSent: number;
  errors: string[];
}

export const processPolicyOverdueEscalation = withCronInstrumentation(
  "policy-overdue-escalation",
  async (): Promise<PolicyOverdueResult> => {
    const errors: string[] = [];
    let markedOverdue = 0;
    let escalationsSent = 0;
    const now = new Date();

    // Find active distributions past their deadline
    const overdueDistributions = await db
      .select()
      .from(policyDistribution)
      .where(
        and(
          eq(policyDistribution.status, "active"),
          lt(policyDistribution.deadline, now),
        ),
      );

    if (overdueDistributions.length === 0) {
      return { processed: 0, markedOverdue: 0, escalationsSent: 0, errors: [] };
    }

    for (const dist of overdueDistributions) {
      try {
        // Mark pending acknowledgments as overdue
        const result = await db
          .update(policyAcknowledgment)
          .set({
            status: "overdue",
            updatedAt: now,
          })
          .where(
            and(
              eq(policyAcknowledgment.distributionId, dist.id),
              eq(policyAcknowledgment.status, "pending"),
            ),
          )
          .returning();

        markedOverdue += result.length;

        // Count total overdue for this distribution
        const overdueResult = await db.execute(sql`
        SELECT
          COUNT(*)::int as overdue_count,
          array_agg(u.name) as overdue_names
        FROM policy_acknowledgment pa
        INNER JOIN "user" u ON u.id = pa.user_id
        WHERE pa.distribution_id = ${dist.id}
          AND pa.status = 'overdue'
      `);

        const overdueCount = (overdueResult[0] as { overdue_count: number })
          .overdue_count;
        const overdueNames = (overdueResult[0] as { overdue_names: string[] })
          .overdue_names;

        if (overdueCount > 0 && dist.distributedBy) {
          // [OP-497] Stored title and message from the catalogue entry the
          // reader sees (they were fixed English text).
          const escalation = catalogueNotification(
            "policy_overdue_escalation",
            {
              policyTitle: dist.title,
              count: overdueCount,
              names: (overdueNames ?? []).slice(0, 10).join(", "),
            },
          );
          // Send escalation to distribution creator
          await insertNotification(
            {
              userId: dist.distributedBy,
              orgId: dist.orgId,
              type: "deadline_approaching",
              entityType: "policy_distribution",
              entityId: dist.id,
              title: escalation.title,
              message: escalation.message,
              channel: "both",
              templateKey: "policy_escalation",
              templateData: {
                bodyKey: escalation.bodyKey,
                bodyParams: escalation.bodyParams,
                policyTitle: dist.title,
                overdueCount,
                overdueUsers: (overdueNames ?? []).slice(0, 20).join(", "),
                distributionId: dist.id,
              },
              createdAt: now,
              updatedAt: now,
            },
            { job: "policy-overdue-escalation" },
          );

          // [OP-497] One text for every overdue user: the catalogue entry,
          // with the deadline as a calendar date the reader's format shows.
          const overdue = catalogueNotification(
            "policy_overdue_acknowledgement",
            {
              policyTitle: dist.title,
              deadline: new Date(dist.deadline).toISOString().slice(0, 10),
            },
          );
          // Send overdue notification to each overdue user
          for (const ackRecord of result) {
            try {
              await insertNotification(
                {
                  userId: ackRecord.userId,
                  orgId: dist.orgId,
                  type: "deadline_approaching",
                  entityType: "policy_distribution",
                  entityId: dist.id,
                  title: overdue.title,
                  message: overdue.message,
                  channel: "both",
                  templateKey: "policy_overdue",
                  templateData: {
                    bodyKey: overdue.bodyKey,
                    bodyParams: overdue.bodyParams,
                    policyTitle: dist.title,
                    deadline: dist.deadline,
                    distributionId: dist.id,
                  },
                  createdAt: now,
                  updatedAt: now,
                },
                { job: "policy-overdue-escalation" },
              );
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err);
              errors.push(
                `Overdue notification for user ${ackRecord.userId}: ${message}`,
              );
            }
          }

          escalationsSent++;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        errors.push(`Distribution ${dist.id}: ${message}`);
      }
    }

    return {
      processed: overdueDistributions.length,
      markedOverdue,
      escalationsSent,
      errors,
    };
  },
);
