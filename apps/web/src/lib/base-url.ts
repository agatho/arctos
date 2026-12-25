// Central helper for resolving the public base URL.
//
// #DEP-CONFIG-2: previously 8 SSO/SCIM/test routes had
// `process.env.NEXTAUTH_URL ?? "https://localhost:3000"`. On a
// misconfigured prod deploy that lost the env var, OIDC callbacks
// and SAML responses would silently point at localhost — login
// just stops working without any clear signal in the logs (other
// than the IDP's "callback URL didn't match" rejection).
//
// This helper fails fast on prod when the env var is missing, so
// the misconfiguration shows up at deploy time (in /api/v1/health
// or any route that calls this) rather than during a customer's
// SSO attempt.

//
// [OP-484] The helper read NEXTAUTH_URL only. The deployment sets AUTH_URL
// (the Auth.js v5 name, deploy/create-tenant.sh) and NEXT_PUBLIC_APP_URL,
// never NEXTAUTH_URL, so on every tenant this threw and the SSO and SCIM
// routes answered 500. The three names are read in that order.

const DEV_FALLBACK = "https://localhost:3000";

/**
 * Resolve the public base URL of this deployment, without a trailing
 * slash. Throws in production if none of AUTH_URL, NEXTAUTH_URL and
 * NEXT_PUBLIC_APP_URL is set; returns "https://localhost:3000" in
 * dev/test for ergonomics.
 *
 * Call this once per route handler; do not cache the result across
 * requests (env vars are stable, but the throw-on-missing is the
 * useful side effect).
 */
export function getBaseUrl(): string {
  const url =
    process.env.AUTH_URL ||
    process.env.NEXTAUTH_URL ||
    process.env.NEXT_PUBLIC_APP_URL;
  if (url) return url.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "AUTH_URL is required in production — SSO callbacks, SAML " +
        "responses, SCIM endpoints and links in mails all need a stable " +
        "public origin. Set it in the env file.",
    );
  }
  return DEV_FALLBACK;
}
