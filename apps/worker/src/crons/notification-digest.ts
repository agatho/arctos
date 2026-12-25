// Cron Job: Daily Notification Digest
// Collects unread notifications for users with daily digest preference
// and sends a consolidated digest email.

import { LOCALE_INTL_TAGS, negotiateLocale } from "@grc/shared/locales";
import { localiseNotification } from "@grc/email";
import { db, notification, user, emailDelivery } from "@grc/db";
import { eq, and, isNull, gte, sql, notExists } from "drizzle-orm";
import { deriveIdempotencyKey, enqueueEmail, MAIL_PRIORITY } from "@grc/mail";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { reportJobError } from "../lib/job-runtime";

interface DigestResult {
  usersProcessed: number;
  /** Digests handed to the mail outbox (@grc/mail); actual delivery happens
   * asynchronously via the dispatcher cron. */
  emailsSent: number;
  /** Digests NOT enqueued — duplicate, or a suppressed or refused address. */
  skippedUsers: number;
}

export const processNotificationDigest = withCronInstrumentation(
  "notification-digest",
  async (): Promise<DigestResult> => {
    const now = new Date();
    let emailsSent = 0;
    // Digests not enqueued: a duplicate idempotency key, or a suppressed or
    // refused (reserved/blocked domain) address.
    let skippedUsers = 0;

    // Find users who have opted into daily digest emails
    const digestUsers = await db
      .select({
        id: user.id,
        email: user.email,
        name: user.name,
        language: user.language,
      })
      .from(user)
      .where(
        and(
          sql`${user.notificationPreferences}->>'emailMode' = 'daily_digest'`,
          eq(user.isActive, true),
          isNull(user.deletedAt),
        ),
      );

    if (digestUsers.length === 0) {
      return { usersProcessed: 0, emailsSent: 0, skippedUsers: 0 };
    }

    // 24 hours ago
    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    for (const digestUser of digestUsers) {
      try {
        // Collect unread notifications from the last 24 hours that haven't
        // already been mailed — individually or as part of a digest.
        //
        // [Whole-branch review, Critical 2] This used to filter on
        // `isNull(notification.emailSentAt)`. That column was the OLD
        // drain's bookkeeping; this branch's cron (`apps/worker/src/lib/
        // notify.ts`) enqueues an individual `email_delivery` row for every
        // `channel IN ('email','both')` notification and never stamps
        // `emailSentAt` any more (§3.1 of the design: the column is kept for
        // history, per ADR-014, but is deliberately no longer written). With
        // the old filter, every such notification stayed `emailSentAt IS
        // NULL` forever and was ALSO bundled into this digest — a double
        // send. The ledger itself is the source of truth for "already
        // mailed on its own": a notification whose id appears in
        // `email_delivery` at all (any status — queued, sent, skipped,
        // failed) was already handed to the outbox individually and must
        // not be re-bundled here.
        const unreadNotifications = await db
          .select({
            id: notification.id,
            type: notification.type,
            title: notification.title,
            message: notification.message,
            templateData: notification.templateData,
            entityType: notification.entityType,
            entityId: notification.entityId,
            createdAt: notification.createdAt,
          })
          .from(notification)
          .where(
            and(
              eq(notification.userId, digestUser.id),
              eq(notification.isRead, false),
              isNull(notification.deletedAt),
              gte(notification.createdAt, since),
              notExists(
                db
                  .select({ one: sql`1` })
                  .from(emailDelivery)
                  .where(eq(emailDelivery.notificationId, notification.id)),
              ),
            ),
          )
          .orderBy(notification.createdAt);

        if (unreadNotifications.length === 0) {
          continue;
        }

        // [OP-341] `negotiateLocale` rather than `=== "en" ? "en" : "de"`,
        // which sent the digest in German to every user whose stored language
        // was anything else -- a region variant included.
        const lang = negotiateLocale(digestUser.language);

        const platformUrl =
          process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

        // Build digest notification items for the template
        // [OP-444] Titles in the recipient's language where the row carries a
        // catalogue body key; the stored string otherwise.
        const notificationItems = unreadNotifications.map((n) => ({
          type: n.type,
          title: localiseNotification(n, lang).title,
          timestamp: n.createdAt.toISOString(),
          url:
            n.entityType && n.entityId
              ? `${platformUrl}/${n.entityType}s/${n.entityId}`
              : undefined,
        }));

        const digestDate = now.toLocaleDateString(LOCALE_INTL_TAGS[lang], {
          year: "numeric",
          month: "long",
          day: "numeric",
        });

        // One digest bundles many notifications into a single mail, so it
        // carries no single `notificationId` for the idempotency key to hang
        // off. Without an explicit key it would collapse to the same value
        // every day (same template, same recipient, no notificationId) and
        // only the user's very first digest would ever be enqueued. The
        // calendar day keeps the key unique per user per day instead.
        const result = await enqueueEmail({
          to: digestUser.email,
          templateKey: "notification_digest",
          data: {
            notifications: notificationItems,
            platformUrl,
            recipientName: digestUser.name,
            digestDate,
          },
          priority: MAIL_PRIORITY.digest,
          locale: lang,
          userId: digestUser.id,
          idempotencyKey: deriveIdempotencyKey({
            templateKey: "notification_digest",
            to: digestUser.email,
            userId: digestUser.id,
            discriminator: now.toISOString().slice(0, 10),
          }),
        });

        // [WP9 · S10-04 B] The return value used to be ignored and every
        // included notification was stamped `emailSentAt` regardless. Actual
        // delivery now happens asynchronously via the dispatcher cron, so
        // this only records that the digest was handed to the outbox — a
        // duplicate or suppressed address is not.
        //
        // [Whole-branch review, Critical 2] This used to ALSO stamp
        // `emailSentAt` on every bundled notification here. That write is
        // gone: nothing reads `emailSentAt` any more (the query above now
        // excludes by `email_delivery` existence, not by this column), and
        // the design is explicit that the column is kept only as history
        // and must not be written. Writing a column nothing reads, in a
        // codebase that just spent this whole finding removing exactly that
        // pattern, would be the same defect shipped again in new code.
        if (!result.enqueued) {
          skippedUsers++;
          continue;
        }

        emailsSent++;
      } catch (err) {
        // [WP9 · S10-11] was a silent catch — see lib/job-runtime.ts
        reportJobError(
          { job: "notification-digest", scope: "enqueue digest email" },
          err,
        );
      }
    }

    return {
      usersProcessed: digestUsers.length,
      emailsSent,
      skippedUsers,
    };
  },
);
