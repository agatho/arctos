// [OP-470] Cron job: review-cycle escalation.
//
// A review cycle in `in_review` escalates when the current reviewer has not
// decided within `escalation_days` of their turn starting (the last
// decision, or the start of the cycle), or when the cycle's due date has
// passed. Escalation sets the status to `escalated` — guarded on
// `status = 'in_review'`, so it happens once — notifies the escalation
// contact (or, without one, the cycle's creator), and posts
// `review_cycle.escalated` to subscribed messaging integrations.
//
// An escalated cycle can still be decided: by the current reviewer, or by
// the escalation contact (apps/web/src/lib/review-cycles.ts).

import {
  db,
  lookupWorkflowEntityLabels,
  reviewCycle,
  reviewDecision,
} from "@grc/db";
import { isReviewEscalationDue } from "@grc/shared";
import { and, eq, max } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { createRunReport } from "../lib/job-runtime";
import { withOrgContext } from "../lib/org-context";
import { insertNotification } from "../lib/notify";
import { postMessagingEvent } from "../lib/messaging";

const JOB = "review-cycle-escalation";

export const processReviewCycleEscalation = withCronInstrumentation(
  JOB,
  async () => {
    const report = createRunReport(JOB);
    const now = new Date();
    let escalated = 0;

    const cycles = await db
      .select()
      .from(reviewCycle)
      .where(eq(reviewCycle.status, "in_review"));

    for (const cycle of cycles) {
      try {
        const [last] = await db
          .select({ at: max(reviewDecision.decidedAt) })
          .from(reviewDecision)
          .where(eq(reviewDecision.cycleId, cycle.id));
        const since = last?.at ?? cycle.startedAt ?? cycle.createdAt;
        const days = cycle.escalationDays ?? 5;
        if (
          !isReviewEscalationDue({
            since,
            escalationDays: days,
            dueDate: cycle.dueDate,
            now,
          })
        ) {
          continue;
        }

        const entityName = await withOrgContext(cycle.orgId, async (tx) => {
          const [saved] = await tx
            .update(reviewCycle)
            .set({ status: "escalated" })
            .where(
              and(
                eq(reviewCycle.id, cycle.id),
                eq(reviewCycle.orgId, cycle.orgId),
                eq(reviewCycle.status, "in_review"),
              ),
            )
            .returning();
          if (!saved) return null;
          const labels = await lookupWorkflowEntityLabels(tx, cycle.orgId, [
            { entityType: cycle.entityType, entityId: cycle.entityId },
          ]);
          const name =
            labels.get(`${cycle.entityType}:${cycle.entityId}`) ?? "";
          await insertNotification(
            {
              userId: cycle.escalationTo ?? cycle.createdBy,
              orgId: cycle.orgId,
              type: "escalation",
              entityType: "review_cycle",
              entityId: cycle.id,
              title: `Review escalated: ${cycle.name}`.slice(0, 500),
              message: `No decision has been made in the review cycle "${cycle.name}" for ${days} day(s).`,
              channel: "both",
              templateKey: "review_cycle_escalated",
              templateData: {
                bodyKey: "review_cycle_escalated",
                bodyParams: { name: cycle.name, entityName: name, days },
                actionUrl: "/admin/review-cycles",
              },
              createdAt: now,
              updatedAt: now,
            },
            {
              job: JOB,
              tx,
              // One escalation per reviewer turn: a later turn that stalls
              // again escalates again.
              dedupeKey: `review-cycle-escalation|${cycle.id}|${since.toISOString()}`,
            },
          );
          return name;
        });
        if (entityName === null) continue;
        escalated += 1;

        await postMessagingEvent(
          cycle.orgId,
          "review_cycle.escalated",
          {
            title: `Review escalated: ${cycle.name}`,
            text: `No decision has been made in the review cycle "${cycle.name}"${entityName ? ` for "${entityName}"` : ""} for ${days} day(s).`,
          },
          { job: JOB },
        );
      } catch (err) {
        report.fail(`review cycle ${cycle.id}`, err);
      }
    }

    return report.toResult({ processed: cycles.length, escalated });
  },
);
