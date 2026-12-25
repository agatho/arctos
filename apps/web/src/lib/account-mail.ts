import {
  ACCOUNT_TOKEN_TTL,
  enqueueAccountMail,
  generateAccountToken,
  issueAccountToken,
  type AccountTokenPurpose,
} from "@grc/auth";
import type { SupportedLocale } from "@grc/shared/locales";

interface SendAccountMailInput {
  purpose: AccountTokenPurpose;
  templateKey:
    | "user_invited"
    | "account_password_reset"
    | "account_verify_email"
    | "account_registration_approved";
  email: string;
  locale: SupportedLocale;
  userId?: string | null;
  invitationId?: string | null;
  path: "set-password" | "reset-password" | "verify-email";
  extraData?: Record<string, unknown>;
}

/**
 * Issue a token and enqueue its mail. One place, so no caller invents its own
 * idempotency key or forgets that the stored value is a hash.
 *
 * Returns false when the per-address cap refused a token. Callers must NOT
 * expose that difference: /forgot-password answers the same either way.
 */
export async function sendAccountMail(
  input: SendAccountMailInput,
): Promise<boolean> {
  const { raw, hash } = generateAccountToken();

  const tokenId = await issueAccountToken({
    purpose: input.purpose,
    email: input.email,
    tokenHash: hash,
    ttlSeconds: ACCOUNT_TOKEN_TTL[input.purpose],
    userId: input.userId ?? null,
    invitationId: input.invitationId ?? null,
  });
  if (!tokenId) return false;

  // OP-436: no deployment sets NEXT_PUBLIC_APP_URL, so every link pointed at
  // localhost. AUTH_URL is required for login and is set per instance and per
  // tenant, so it is the right host whenever the explicit override is absent.
  const base = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");

  const deliveryId = await enqueueAccountMail({
    templateKey: input.templateKey,
    to: input.email,
    locale: input.locale,
    // The token id, not the address: deriveIdempotencyKey carries no nonce,
    // so two resets for one address would otherwise collide as 'duplicate'
    // and the second would silently send nothing.
    idempotencyKey: `acct:${input.purpose}:${tokenId}`,
    data: {
      bodyKey: input.templateKey,
      bodyParams: {
        hours: Math.round(ACCOUNT_TOKEN_TTL[input.purpose] / 3600),
      },
      actionUrl: `${base}/${input.path}/${raw}`,
      ...input.extraData,
    },
  });

  // `auth_enqueue_account_mail` returns NULL without creating a row when the
  // address is suppressed or the idempotency key already exists. Discarding
  // that and returning true regardless is how a caller ends up telling an
  // admin "an email has been sent" about a mail that does not exist — and the
  // token is live and holding a cap slot for its full TTL either way.
  return deliveryId !== null;
}
