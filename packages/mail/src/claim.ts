import { db, toRows } from "@grc/db";
import { sql } from "drizzle-orm";
import type { EmailAttachmentRef } from "./enqueue";

export interface ClaimedRow {
  id: string;
  toAddress: string;
  templateKey: string;
  templateData: Record<string, unknown>;
  /**
   * The language tag as the row carries it.
   *
   * [OP-341] Typed `string`, not a union of the locales we ship. The column
   * is `text` and rows outlive any particular locale set -- a row enqueued
   * today can be dispatched after a language has been added or removed. The
   * narrowing belongs where the rendering happens (`renderMessage`), which
   * can state what it does with a tag it has no template for; a union here
   * would only have asserted something about the database that the database
   * does not enforce.
   */
  locale: string;
  attemptCount: number;
  idempotencyKey: string;
  orgId: string | null;
  /**
   * [OP-506] The time zone of the row's organisation (NULL without one, or
   * when the organisation is not visible to the claiming role), in which the
   * mail shows timestamps.
   */
  timeZone?: string | null;
  fromName: string | null;
  fromAddress: string | null;
  replyTo: string | null;
  /** [OP-357] Storage references of the files to send with the mail. */
  attachments?: EmailAttachmentRef[] | null;
}

/**
 * Claim a batch for sending (OP-275).
 *
 * `FOR UPDATE SKIP LOCKED` is what lets several dispatchers run at once without
 * either of them waiting on the other or handing out the same row twice.
 *
 * The transaction ends the moment the claim is recorded. The provider call
 * happens OUTSIDE it, because a network call must never hold a row lock — which
 * is exactly why the lease columns exist as well: the row lock protects the
 * claim, `locked_at` protects the send.
 *
 * `onlyId`, when given, narrows the candidate set to that single row (Task 11:
 * an inline "send this one now" path that must claim its own row, not
 * whichever eligible row happens to sort first).
 */
export async function claimBatch(
  workerId: string,
  limit: number,
  onlyId?: string,
): Promise<ClaimedRow[]> {
  const idFilter = onlyId ? sql`AND id = ${onlyId}` : sql``;
  // The UPDATE hands its rows back in whatever order the join produced them,
  // not in the order `candidate` selected them. The outer SELECT restores the
  // queue order, so a dispatcher that works through the batch front to back
  // sends a statutory mail before a digest.
  const rows = await db.execute<Record<string, unknown>>(sql`
    WITH candidate AS (
      SELECT id
        FROM email_delivery
       WHERE status = 'queued'
         AND next_attempt_at <= now()
         AND deleted_at IS NULL
         ${idFilter}
       ORDER BY priority, next_attempt_at, created_at
       FOR UPDATE SKIP LOCKED
       LIMIT ${limit}
    ),
    claimed AS (
    UPDATE email_delivery d
       SET status     = 'sending',
           locked_at  = now(),
           locked_by  = ${workerId},
           updated_at = now()
      FROM candidate c
     WHERE d.id = c.id
    RETURNING d.id,
              d.to_address    AS "toAddress",
              d.template_key  AS "templateKey",
              d.template_data AS "templateData",
              d.locale,
              d.attempt_count AS "attemptCount",
              d.idempotency_key AS "idempotencyKey",
              d.org_id        AS "orgId",
              (SELECT o.time_zone FROM organization o WHERE o.id = d.org_id)
                              AS "timeZone",
              d.from_name     AS "fromName",
              d.from_address  AS "fromAddress",
              d.reply_to      AS "replyTo",
              d.attachments,
              d.priority        AS "sortPriority",
              d.next_attempt_at AS "sortNextAttemptAt",
              d.created_at      AS "sortCreatedAt"
    )
    SELECT id, "toAddress", "templateKey", "templateData", locale,
           "attemptCount", "idempotencyKey", "orgId", "timeZone", "fromName",
           "fromAddress", "replyTo", attachments
      FROM claimed
     ORDER BY "sortPriority", "sortNextAttemptAt", "sortCreatedAt"
  `);
  return toRows<Record<string, unknown>>(rows) as unknown as ClaimedRow[];
}

/**
 * Return rows whose lease expired to the queue.
 *
 * A worker killed mid-send leaves its row in `sending`. Without this it would
 * sit there forever — the same shape of defect as OP-276, one state further on.
 * Re-sending is safe: the idempotency key makes a duplicate a no-op at the
 * provider.
 */
export async function reclaimExpiredLeases(
  leaseTimeoutSeconds: number,
): Promise<number> {
  const rows = await db.execute<{ id: string }>(sql`
    UPDATE email_delivery
       SET status     = 'queued',
           locked_at  = NULL,
           locked_by  = NULL,
           updated_at = now()
     WHERE status = 'sending'
       AND locked_at < now() - make_interval(secs => ${leaseTimeoutSeconds})
    RETURNING id
  `);
  return toRows<{ id: string }>(rows).length;
}
