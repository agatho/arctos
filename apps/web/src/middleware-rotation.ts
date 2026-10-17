// [OP-287] `must_change_password` was set by create-admin.ts, returned by
// authorize() and by admin-login, and read by nothing: it never reached the
// JWT, so no part of the application could act on it. The flag has always
// meant nothing. This is the gate that gives it meaning.
//
// Pure on purpose: the gate is testable without constructing a NextRequest.
//
// Everything on this list must stay reachable while the flag is set, because
// each entry is part of the way OUT of the forced state: the page, the
// endpoint it posts to, and Auth.js' own endpoints (sign-out, session, csrf).
// Gating any of them would trap the user in a redirect loop with no way to
// clear the flag or leave.
const ALWAYS_ALLOWED = [
  "/change-password",
  "/api/v1/auth/change-password",
  "/api/auth",
] as const;

export function rotationRedirectTarget(
  pathname: string,
  mustChangePassword: boolean,
): string | null {
  if (!mustChangePassword) return null;
  if (
    ALWAYS_ALLOWED.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return null;
  }
  return "/change-password";
}
