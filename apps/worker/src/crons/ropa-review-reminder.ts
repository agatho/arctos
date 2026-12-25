// Cron Job: RoPA Review Reminder (Monthly)
// Reminds responsible users 14 days before next_review_date.

import { db, ropaEntry } from "@grc/db";
import { and, isNull, sql, isNotNull } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { reportJobError } from "../lib/job-runtime";
import { insertNotification } from "../lib/notify";

interface RopaReviewResult {
  processed: number;
  notified: number;
}

export const processRopaReviewReminders = withCronInstrumentation(
  "ropa-review-reminder",
  async (): Promise<RopaReviewResult> => {
    const now = new Date();
    let notified = 0;

    // Find RoPA entries where next_review_date is within the next 14 days,
    // responsible_id is set, and not soft-deleted
    const upcomingReviews = await db
      .select({
        id: ropaEntry.id,
        orgId: ropaEntry.orgId,
        title: ropaEntry.title,
        responsibleId: ropaEntry.responsibleId,
        nextReviewDate: ropaEntry.nextReviewDate,
      })
      .from(ropaEntry)
      .where(
        and(
          sql`${ropaEntry.nextReviewDate}::date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '14 days'`,
          isNotNull(ropaEntry.responsibleId),
          isNull(ropaEntry.deletedAt),
        ),
      );

    if (upcomingReviews.length === 0) {
      return { processed: 0, notified: 0 };
    }

    for (const entry of upcomingReviews) {
      try {
        const reviewDate = entry.nextReviewDate;
        const daysUntilReview = reviewDate
          ? Math.ceil(
              (new Date(reviewDate).getTime() - now.getTime()) /
                (1000 * 60 * 60 * 24),
            )
          : 0;

        await insertNotification(
          {
            userId: entry.responsibleId!,
            orgId: entry.orgId,
            type: "deadline_approaching" as const,
            entityType: "ropa_entry",
            entityId: entry.id,
            title: `RoPA review upcoming: ${entry.title}`,
            message: `Processing activity "${entry.title}" is due for review in ${daysUntilReview} day(s) (${reviewDate}).`,
            channel: "both" as const,
            templateKey: "ropa_review_reminder",
            templateData: {
              bodyKey: "ropa_review_upcoming",
              bodyParams: {
                ropaTitle: entry.title,
                days: daysUntilReview,
                reviewDate: reviewDate ?? "",
              },
              ropaTitle: entry.title,
              reviewDate,
              daysUntilReview,
            },
            createdAt: now,
            updatedAt: now,
          },
          { job: "ropa-review-reminder" },
        );

        notified++;
      } catch (err) {
        // [WP9 · S10-11] was a silent catch — see lib/job-runtime.ts
        reportJobError({ job: "ropa-review-reminder", scope: "entry" }, err);
      }
    }

    return { processed: upcomingReviews.length, notified };
  },
);
