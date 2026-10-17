import type { FailureClass } from "./types";

/**
 * Resend declares its error codes as a TypeScript union
 * (`RESEND_ERROR_CODE_KEY` in the SDK's type definitions). This map covers all
 * of them; the test above reads that union out of the installed SDK and fails
 * if a version bump adds a code nobody classified.
 */
export const RESEND_ERROR_CLASSES: Record<string, FailureClass> = {
  // Wait and try again.
  rate_limit_exceeded: "rate_limited",
  daily_quota_exceeded: "rate_limited",
  monthly_quota_exceeded: "rate_limited",
  concurrent_idempotent_requests: "rate_limited",

  // Our configuration is wrong; retrying cannot help and an operator must act.
  missing_api_key: "misconfigured",
  invalid_api_key: "misconfigured",
  restricted_api_key: "misconfigured",
  invalid_access: "misconfigured",
  invalid_from_address: "misconfigured",
  invalid_region: "misconfigured",
  security_error: "misconfigured",

  // The message itself is unacceptable.
  validation_error: "rejected",
  missing_required_field: "rejected",
  invalid_attachment: "rejected",
  invalid_idempotency_key: "rejected",
  invalid_idempotent_request: "rejected",
  invalid_parameter: "rejected",
  method_not_allowed: "rejected",
  not_found: "rejected",

  // Their side, briefly.
  internal_server_error: "transient",
  application_error: "transient",
};

/**
 * `invalid_parameter` is the one code whose meaning depends on the message:
 * Resend uses it both for a malformed recipient and for other bad fields. A
 * bad recipient is worth distinguishing because it is the signal the
 * registration flow needs ("that address does not exist") rather than a
 * generic rejection.
 */
export function classifyResendError(
  code: string | undefined,
  message: string,
): FailureClass {
  if (code === "invalid_parameter") {
    // `invalid_parameter` covers every bad field, not just the recipient. Only
    // route it to invalid_recipient when the PRIMARY recipient is at fault:
    // cc/bcc/reply_to/from failures are ordinary rejections.
    const namesAnotherAddressField = /\b(cc|bcc|reply[_-]?to|from)\b/i.test(
      message,
    );
    if (!namesAnotherAddressField && /\bto\b|recipient/i.test(message)) {
      return "invalid_recipient";
    }
    return "rejected";
  }
  if (code && code in RESEND_ERROR_CLASSES) {
    return RESEND_ERROR_CLASSES[code]!;
  }
  // Unknown code, or no code at all (a network fault). Retry rather than drop:
  // a statutory deadline mail is worth four extra attempts.
  return "transient";
}
