import { db, emailDelivery, emailSuppression } from "@grc/db";
import { sql } from "drizzle-orm";
import type { EmailTemplateKey } from "@grc/email";
import { DEFAULT_LOCALE, type SupportedLocale } from "@grc/shared/locales";
import { deriveIdempotencyKey } from "./idempotency";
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
}

export type EnqueueResult =
  | { enqueued: true; id: string }
  | { enqueued: false; reason: "duplicate" | "suppressed"; id?: string };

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
  const idempotencyKey =
    params.idempotencyKey ??
    deriveIdempotencyKey({
      templateKey: params.templateKey,
      to,
      orgId: params.orgId,
      userId: params.userId,
      notificationId: params.notificationId,
    });

  const write = async (target: Tx): Promise<EnqueueResult> => {
    const suppressed = await isSuppressed(target, to);

    const rows = await target
      .insert(emailDelivery)
      .values({
        orgId: params.orgId ?? null,
        userId: params.userId ?? null,
        notificationId: params.notificationId ?? null,
        toAddress: to,
        templateKey: params.templateKey,
        templateData: params.data,
        // [OP-341] The platform's fallback, not a literal. A caller that
        // does not know the recipient's language gets the same answer the
        // page gives a visitor it knows nothing about -- which is the whole
        // content of OP-326: the page and the mail must not be able to
        // disagree about that.
        locale: params.locale ?? DEFAULT_LOCALE,
        priority: params.priority,
        idempotencyKey,
        // A suppressed address is recorded and closed, never silently dropped.
        status: suppressed ? "skipped" : "queued",
        failureReason: suppressed ? "suppressed" : null,
        nextAttemptAt: params.scheduledFor ?? new Date(),
      })
      .onConflictDoNothing({ target: emailDelivery.idempotencyKey })
      .returning({ id: emailDelivery.id });

    const inserted = rows[0];
    if (!inserted) return { enqueued: false, reason: "duplicate" };
    if (suppressed)
      return { enqueued: false, reason: "suppressed", id: inserted.id };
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
