import { db, emailDelivery, emailSuppression } from "@grc/db";
import { assertKeyBelongsToOrg } from "@grc/shared/lib/file-storage";
import { sql } from "drizzle-orm";
import type { EmailTemplateKey } from "@grc/email";
import { DEFAULT_LOCALE, type SupportedLocale } from "@grc/shared/locales";
import { deriveIdempotencyKey } from "./idempotency";
import { undeliverableReason } from "./undeliverable";
import type { UndeliverableReason } from "./undeliverable";
import type { MailPriority } from "./priority";

type Tx = Pick<typeof db, "insert" | "select">;

export interface EnqueueEmailParams {
  to: string;
  templateKey: EmailTemplateKey;
  data: Record<string, unknown>;
  priority: MailPriority;
  locale?: SupportedLocale;
  orgId?: string | null;
  userId?: string | null;
  notificationId?: string | null;
  /** Overrides the derived key when the natural identity is something else. */
  idempotencyKey?: string;
  /** Hold the message until this time; defaults to now. */
  scheduledFor?: Date;
  /** Insert on the caller's transaction, which then owns the org context. */
  tx?: Tx;
  /**
   * [OP-357] Files to send with the mail, by storage key. Each key must lie
   * inside `orgId`'s storage prefix, and together they may not exceed
   * {@link MAIL_ATTACHMENT_MAX_BYTES}; the caller decides what to send
   * instead of a file that is too large (e.g. a link).
   */
  attachments?: EmailAttachmentRef[];
}

/**
 * [OP-357] A file sent with a mail. The outbox row keeps only the storage
 * key (`@grc/shared/lib/file-storage`, inside the row's organisation); the
 * dispatcher loads the bytes right before the send.
 */
export interface EmailAttachmentRef {
  storageKey: string;
  filename: string;
  contentType: string;
  size: number;
}

/**
 * [OP-357] Upper bound for the attachments of one mail, 10 MB. Resend accepts
 * up to 40 MB per mail after base64 encoding, but many receiving servers
 * refuse far less; ten megabytes arrive nearly everywhere.
 */
export const MAIL_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

/** Refuses attachments the dispatcher could not or should not send. */
function checkAttachments(
  attachments: EmailAttachmentRef[],
  orgId: string | null | undefined,
): void {
  if (attachments.length === 0) return;
  if (!orgId) {
    throw new Error("attachments need an organisation: keys are org-scoped");
  }
  let total = 0;
  for (const a of attachments) {
    assertKeyBelongsToOrg(a.storageKey, orgId);
    if (!a.filename || !Number.isFinite(a.size) || a.size < 0) {
      throw new Error(`attachment ${a.storageKey}: name and size required`);
    }
    total += a.size;
  }
  if (total > MAIL_ATTACHMENT_MAX_BYTES) {
    throw new Error(
      `attachments total ${total} bytes, above the ${MAIL_ATTACHMENT_MAX_BYTES}-byte limit per mail`,
    );
  }
}

export type EnqueueResult =
  | { enqueued: true; id: string }
  | {
      enqueued: false;
      reason: "duplicate" | "suppressed" | UndeliverableReason;
      id?: string;
    };

async function isSuppressed(target: Tx, address: string): Promise<boolean> {
  const rows = await target
    .select({ id: emailSuppression.id })
    .from(emailSuppression)
    .where(sql`lower(${emailSuppression.address}) = lower(${address})`)
    .limit(1);
  return rows.length > 0;
}

/**
 * The single write path into the mail outbox.
 *
 * Org context follows the rule established by `apps/worker/src/lib/notify.ts`
 * under OP-169: when the caller hands us no transaction and the row has an
 * org, the insert runs inside one that sets `app.current_org_id`
 * TRANSACTION-locally, so no pooled connection is left poisoned. When the
 * caller supplies a transaction it is left untouched — a `SET LOCAL` from here
 * would silently rewrite the context for the rest of THEIR transaction.
 */
export async function enqueueEmail(
  params: EnqueueEmailParams,
): Promise<EnqueueResult> {
  const to = params.to.trim();
  const attachments = params.attachments ?? [];
  checkAttachments(attachments, params.orgId);
  const idempotencyKey =
    params.idempotencyKey ??
    deriveIdempotencyKey({
      templateKey: params.templateKey,
      to,
      orgId: params.orgId,
      userId: params.userId,
      notificationId: params.notificationId,
    });

  // [OP-507] The dispatcher refuses these recipients anyway (OP-437). Deciding
  // it here as well lets the caller tell its user that nothing will be sent:
  // a portal link mailed to a reserved domain otherwise reported "queued" and
  // was skipped seconds later, out of sight.
  const refused = undeliverableReason(to);

  const write = async (target: Tx): Promise<EnqueueResult> => {
    const suppressed = !refused && (await isSuppressed(target, to));
    const skipReason = refused ?? (suppressed ? "suppressed" : null);

    const rows = await target
      .insert(emailDelivery)
      .values({
        orgId: params.orgId ?? null,
        userId: params.userId ?? null,
        notificationId: params.notificationId ?? null,
        toAddress: to,
        templateKey: params.templateKey,
        templateData: params.data,
        attachments,
        // [OP-341] The platform's fallback, not a literal. A caller that
        // does not know the recipient's language gets the same answer the
        // page gives a visitor it knows nothing about -- which is the whole
        // content of OP-326: the page and the mail must not be able to
        // disagree about that.
        locale: params.locale ?? DEFAULT_LOCALE,
        priority: params.priority,
        idempotencyKey,
        // A refused or suppressed address is recorded and closed, never
        // silently dropped.
        status: skipReason ? "skipped" : "queued",
        failureReason: skipReason,
        provider: refused ? "guard" : null,
        nextAttemptAt: params.scheduledFor ?? new Date(),
      })
      .onConflictDoNothing({ target: emailDelivery.idempotencyKey })
      .returning({ id: emailDelivery.id });

    const inserted = rows[0];
    if (!inserted) return { enqueued: false, reason: "duplicate" };
    if (skipReason)
      return { enqueued: false, reason: skipReason, id: inserted.id };
    return { enqueued: true, id: inserted.id };
  };

  if (params.tx) return write(params.tx);

  const orgId = params.orgId;
  if (!orgId) return write(db);

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT set_config('app.current_org_id', ${orgId}, true)`,
    );
    return write(tx as unknown as Tx);
  });
}
