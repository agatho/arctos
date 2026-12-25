/**
 * The mail provider seam (OP-282).
 *
 * `EmailService.send()` used to be three-valued: `{messageId}`, `null` when
 * delivery was switched off, or a throw. The middle value caused two recorded
 * defects — callers that recorded a delivery timestamp for `null` marked every
 * notification as delivered while sending nothing, and `isNull(emailSentAt)`
 * then excluded those rows forever. A two-valued result plus an explicit
 * `LogProvider` removes the ambiguity instead of documenting it.
 */
export type FailureClass =
  | "transient"
  | "rate_limited"
  | "invalid_recipient"
  | "rejected"
  | "misconfigured";

export interface OutboundMessage {
  to: string;
  from: string;
  replyTo?: string;
  subject: string;
  html: string;
  text?: string;
  /** Sent to the provider as `Idempotency-Key` (OP-278). */
  idempotencyKey?: string;
  /**
   * [OP-357] Files sent with the message. The outbox stores only storage
   * keys (`email_delivery.attachments`); the dispatcher loads the bytes
   * right before the send.
   */
  attachments?: OutboundAttachment[];
}

export interface OutboundAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export type ProviderResult =
  | { ok: true; messageId: string }
  | {
      ok: false;
      classification: FailureClass;
      code?: string;
      message: string;
      /** Honoured by the throttle when the provider tells us how long to wait. */
      retryAfterMs?: number;
    };

export interface EmailProvider {
  readonly name: string;
  send(msg: OutboundMessage): Promise<ProviderResult>;
}

/**
 * Classifications that must never be retried.
 *
 * [Whole-branch review, Important 5] `misconfigured` used to be terminal
 * here. A missing or wrong `RESEND_API_KEY` at deploy is an OPERATOR state —
 * nothing is wrong with any given message — so treating it as terminal
 * failed EVERY queued row permanently on its very first attempt, statutory
 * priority-10 mail included, and a row with `org_id IS NULL` (registration
 * mail) has no org-scoped admin API through which to retry it at all. The
 * same reasoning already applied to `rate_limited` (never terminal, since a
 * plan limit is likewise not the message's fault). `misconfigured` rows now
 * reschedule with the normal backoff instead of dying immediately — they
 * still exhaust after the standard retry budget (~15 h across five
 * retries), which gives an operator most of a day to fix the key before
 * anything is actually lost. `mail-queue-health.ts` is what must surface a
 * stuck `misconfigured` backlog loudly during that window — see its
 * comments for how.
 */
export const TERMINAL_CLASSES: readonly FailureClass[] = [
  "invalid_recipient",
  "rejected",
];

export function isTerminal(c: FailureClass): boolean {
  return TERMINAL_CLASSES.includes(c);
}
