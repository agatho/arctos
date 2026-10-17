import { db, emailDelivery } from "@grc/db";
import { eq, sql } from "drizzle-orm";
import { nextAttemptDelayMs } from "./backoff";
import type { FailureClass } from "@grc/email";

/**
 * `settleFailure`'s reasons: every provider `FailureClass`, plus dispatcher-
 * local reasons that never come from a provider at all (a template key that
 * fails `isEmailTemplateKey` before any provider is ever called).
 */
export type FailureReason = FailureClass | "unknown_template_key";

export async function settleSent(
  id: string,
  provider: string,
  messageId: string,
): Promise<void> {
  await db
    .update(emailDelivery)
    .set({
      status: "sent",
      provider,
      providerMessageId: messageId,
      sentAt: new Date(),
      lastError: null,
      providerErrorCode: null,
      failureReason: null,
      lockedAt: null,
      lockedBy: null,
      attemptCount: sql`${emailDelivery.attemptCount} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(emailDelivery.id, id));
}

/** `EMAIL_ENABLED=false`: recorded as not sent, never as delivered. */
export async function settleSkipped(
  id: string,
  provider: string,
  reason: string,
): Promise<void> {
  await db
    .update(emailDelivery)
    .set({
      status: "skipped",
      provider,
      failureReason: reason,
      lockedAt: null,
      lockedBy: null,
      updatedAt: new Date(),
    })
    .where(eq(emailDelivery.id, id));
}

/**
 * Rate limiting is not the message's fault, so the attempt counter is NOT
 * advanced (OP-280). The row goes straight back to the queue.
 *
 * Floor is 30 s, not the provider's `retryAfterMs`, whichever is larger: a
 * short `retryAfterMs` (or the classic 1 s) can put the row back in reach of
 * `claimBatch` before the run that rate-limited it has even finished, so the
 * same row is claimed and counted twice in one run.
 */
export async function settleRateLimited(
  id: string,
  retryAfterMs: number,
): Promise<void> {
  await db
    .update(emailDelivery)
    .set({
      status: "queued",
      nextAttemptAt: new Date(Date.now() + Math.max(30_000, retryAfterMs)),
      lockedAt: null,
      lockedBy: null,
      updatedAt: new Date(),
    })
    .where(eq(emailDelivery.id, id));
}

/**
 * Either reschedule with backoff, or close the row as failed.
 *
 * Returns which of the two happened, so the run report can tell "will try
 * again" apart from "gave up" — the distinction OP-276 had no way to express.
 */
export async function settleFailure(
  id: string,
  attemptCount: number,
  classification: FailureReason,
  terminal: boolean,
  message: string,
  code: string | undefined,
): Promise<"rescheduled" | "failed"> {
  const attempt = attemptCount + 1;
  const delay = terminal ? null : nextAttemptDelayMs(attempt - 1);

  if (delay === null) {
    await db
      .update(emailDelivery)
      .set({
        status: "failed",
        attemptCount: attempt,
        failureReason: terminal ? classification : "attempts_exhausted",
        lastError: message,
        providerErrorCode: code ?? null,
        lockedAt: null,
        lockedBy: null,
        updatedAt: new Date(),
      })
      .where(eq(emailDelivery.id, id));
    return "failed";
  }

  await db
    .update(emailDelivery)
    .set({
      status: "queued",
      attemptCount: attempt,
      nextAttemptAt: new Date(Date.now() + delay),
      // The CHECK constraint in migration 0481 requires failure_reason to be
      // NULL whenever status is not 'skipped'/'failed'. This arm today is
      // only reached from 'sending', where the column is already NULL, but
      // setting it explicitly means a future caller that reschedules a row
      // still carrying a failure_reason cannot violate the constraint.
      failureReason: null,
      lastError: message,
      providerErrorCode: code ?? null,
      lockedAt: null,
      lockedBy: null,
      updatedAt: new Date(),
    })
    .where(eq(emailDelivery.id, id));
  return "rescheduled";
}
