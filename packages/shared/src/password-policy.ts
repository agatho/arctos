// [OP-286] One place that decides whether a password is acceptable, shared by
// every path that sets one — invitation accept, reset, authenticated change —
// and by the operator path in `packages/db/src/create-admin.ts`, so the two
// cannot drift apart. They already had: create-admin enforced 12 characters
// while `invite/[token]/page.tsx` enforced 8.
//
// The operator path was named here as `scripts/rotate-user-password.mjs`.
// That file does not exist and never did. The claim came from OP-286's own
// register entry and propagated into the spec, the plan and three source
// comments before anyone ran `find` (corrected 2026-10-08).
export const MIN_PASSWORD_LENGTH = 12;

// bcrypt hashes at most 72 bytes and silently discards the rest, so two
// passwords sharing a 72-byte prefix verify against the same hash. Rejecting
// longer input is honest; accepting and ignoring the tail is not. Bytes, not
// characters: 40 umlauts are 80 bytes.
export const MAX_PASSWORD_BYTES = 72;

// Deliberately not a composition rule ("one upper, one digit, one symbol").
// Length beats character classes, and NIST SP 800-63B advises against
// mandated sets — a defensible position for a product whose own catalogue
// ships BSI IT-Grundschutz and ISO 27002.
const FORBIDDEN_SUBSTRINGS = ["arctos", "password", "passwort", "qwerty"];

type PasswordRejection =
  | "too_short"
  | "too_long_bytes"
  | "contains_email_local_part"
  | "forbidden_substring";

interface PasswordCheck {
  ok: boolean;
  reason?: PasswordRejection;
}

export function validatePassword(
  password: string,
  opts?: { email?: string },
): PasswordCheck {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, reason: "too_short" };
  }
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    return { ok: false, reason: "too_long_bytes" };
  }

  const lower = password.toLowerCase();

  const localPart = opts?.email?.split("@")[0]?.trim().toLowerCase();
  if (localPart && localPart.length >= 3 && lower.includes(localPart)) {
    return { ok: false, reason: "contains_email_local_part" };
  }

  if (FORBIDDEN_SUBSTRINGS.some((s) => lower.includes(s))) {
    return { ok: false, reason: "forbidden_substring" };
  }

  return { ok: true };
}
