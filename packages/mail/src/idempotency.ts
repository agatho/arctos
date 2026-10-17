import { createHash } from "node:crypto";

export interface IdempotencyInput {
  templateKey: string;
  to: string;
  orgId?: string | null;
  userId?: string | null;
  notificationId?: string | null;
  /** Forces a distinct key when the same message must genuinely be sent twice. */
  discriminator?: string;
}

/**
 * Two independent guarantees rest on this value (OP-278): the UNIQUE index on
 * `email_delivery.idempotency_key` prevents a double ENQUEUE, and the same
 * string is sent to the provider as `Idempotency-Key`, preventing a double SEND
 * when the network fails after the provider already accepted the message.
 */
export function deriveIdempotencyKey(input: IdempotencyInput): string {
  const parts = [
    input.templateKey,
    input.to.trim().toLowerCase(),
    input.orgId ?? "-",
    input.userId ?? "-",
    input.notificationId ?? "-",
    input.discriminator ?? "-",
  ].join("|");
  return createHash("sha256").update(parts).digest("hex").slice(0, 48);
}
