/**
 * Delivery priority (OP-279).
 *
 * Before this existed, a GDPR Art. 33 breach warning and a weekly digest were
 * indistinguishable to the sender, so the digest could go first. Lower is more
 * urgent; the claim query orders by this column.
 */
export const MAIL_PRIORITY = {
  /** GDPR Art. 33, HinSchG §17, DORA, AI Act deadline mail. */
  statutory: 10,
  /** Verification, password reset, invitation - somebody is waiting. */
  interactive: 20,
  /** Reminders, assignments, escalations. */
  operational: 30,
  /** Digests and periodic summaries. */
  digest: 40,
} as const;

export type MailPriority = (typeof MAIL_PRIORITY)[keyof typeof MAIL_PRIORITY];
