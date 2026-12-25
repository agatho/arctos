// #WP3-S02-04 / S12-09 / S12-18 / S02-19 — the middleware's public allowlist.
//
// Previously it consisted of five `startsWith` prefixes. Two classes of defect:
//
//   S02-04 / S12-09 (High): `"/api/v1/auth/…"` does NOT start with
//   `"/api/auth"`. Every pre-authenticated endpoint under `/api/v1/auth`
//   got a 401 before the handler saw the request: SSO detection on the
//   login page, break-glass access, SAML and OIDC callback. Likewise the
//   HinSchG reporting portal, invitation acceptance, SCIM (deprovisioning
//   of departed employees!), the iCal feed and the branding CSS.
//
//   S12-18 (Low): `startsWith("/api/v1/whistleblowing/intake")` also matched the
//   SEPARATE directory `intake-codes`, which returns `orgCode`, `shortName` and
//   `name` of ALL organisations. No active bypass (the handler checks
//   itself), but the next `intake*` directory would have inherited the exception.
//
// ORDER: This list may only be opened AFTER S02-23
// (SAML digest) and S02-24 (OIDC signature) are fixed — otherwise an
// unreachable endpoint becomes a reachable authentication bypass. The
// corresponding negative tests are in packages/auth/tests/.

import { describe, it, expect } from "vitest";
import { PUBLIC_PATH_TABLE } from "@grc/auth";

const { isPublicPath, isExactOrUnder, PUBLIC_EXACT_PATHS, PUBLIC_PREFIXES } =
  PUBLIC_PATH_TABLE;

describe("S02-04/S12-09 — anonymous business channels are reachable", () => {
  const mustBePublic = [
    // SSO — the IdP posts without a session cookie.
    "/api/v1/auth/sso/saml/callback",
    "/api/v1/auth/sso/saml/login",
    "/api/v1/auth/sso/oidc/callback",
    "/api/v1/auth/sso/oidc/login",
    "/api/v1/auth/sso/config",
    // Break-glass — needed exactly when nobody can get in.
    "/api/v1/auth/admin-login",
    "/admin-login",
    // HinSchG (§§12, 16) — a legal requirement the product advertises.
    "/api/v1/portal/report/ARC-TX",
    "/api/v1/portal/mailbox/abcdef0123456789abcdef0123456789",
    "/report/ARC-TX",
    "/api/v1/whistleblowing/intake",
    "/api/v1/whistleblowing/intake/submit",
    // Vendor due-diligence portal.
    "/api/v1/portal/dd/abcdef0123456789abcdef0123456789",
    "/api/v1/vendors/dd/submit",
    // SCIM — provisioning AND deprovisioning of leavers.
    "/api/v1/scim/v2/Users",
    "/api/v1/scim/v2/Users/abc",
    // Credential pages reached from a mailed link (invitation, reset).
    "/set-password/tok_abcdef",
    "/reset-password/tok_abcdef",
    "/forgot-password",
    "/api/v1/auth/forgot-password",
    "/api/v1/auth/reset-password",
    "/register",
    "/api/v1/auth/register",
    "/verify-email/tok_abcdef",
    "/api/v1/auth/verify-email",
    // Calendar + branding: clients that send no session cookie.
    "/api/v1/calendar/ical/0123456789abcdef0123456789abcdef",
    "/api/v1/branding/css/aaaaaaaa-0000-0000-0000-000000000001",
    // Health probes — /api/health was missing (S02-19).
    "/api/v1/health",
    "/api/health",
  ];

  for (const p of mustBePublic) {
    it(`allows ${p}`, () => {
      expect(isPublicPath(p)).toBe(true);
    });
  }
});

describe("S12-18 — prefix boundaries", () => {
  const mustNotBePublic = [
    // The sibling directory that inherited the `intake` exception.
    "/api/v1/whistleblowing/intake-codes",
    "/api/v1/whistleblowing/cases",
    // A hypothetical future sibling must not inherit it either.
    "/api/v1/whistleblowing/intake-status",
    "/api/v1/meta-admin",
    "/login-as",
    // Authenticated auth endpoints under the same tree as the public ones.
    "/api/v1/auth/switch-org",
    // The iCal token routes that manage tokens must stay authenticated.
    "/api/v1/calendar/ical/generate-token",
    "/api/v1/calendar/ical/revoke-token",
    // Invitation administration (list/create) is admin-only.
    "/api/v1/invitations",
    "/api/v1/invitations/tok_abcdef",
    // Ordinary business data.
    "/api/v1/risks",
    "/api/v1/users/me",
    "/api/v1/feature-gates",
  ];

  for (const p of mustNotBePublic) {
    it(`blocks ${p}`, () => {
      expect(isPublicPath(p)).toBe(false);
    });
  }

  it("isExactOrUnder requires a separator", () => {
    expect(isExactOrUnder("/a/b", "/a/b")).toBe(true);
    expect(isExactOrUnder("/a/b/c", "/a/b")).toBe(true);
    expect(isExactOrUnder("/a/bc", "/a/b")).toBe(false);
  });
});

describe("allowlist hygiene", () => {
  it("every entry carries a written reason", () => {
    for (const [path, reason] of PUBLIC_EXACT_PATHS) {
      expect(path.startsWith("/")).toBe(true);
      expect(reason.length).toBeGreaterThan(10);
    }
    for (const [prefix, reason] of PUBLIC_PREFIXES) {
      expect(prefix.startsWith("/")).toBe(true);
      expect(prefix.endsWith("/")).toBe(false);
      expect(reason.length).toBeGreaterThan(10);
    }
  });

  it("does not open the whole /api/v1/auth tree", () => {
    expect(PUBLIC_PREFIXES.some(([p]) => p === "/api/v1/auth")).toBe(false);
    expect(PUBLIC_PREFIXES.some(([p]) => p === "/api/v1")).toBe(false);
    expect(PUBLIC_PREFIXES.some(([p]) => p === "/api")).toBe(false);
  });
});

// ────────────────────────────────────────────────────────────────────
// [ARCTOS-FULL-2026-08-31 · OP-082] A guard over the class, not over
// the individual case.
//
// OP-082 reported one line: `/trust` is missing. But the cause was not
// a forgotten line, but a blind spot in maintenance — the
// allowlist was maintained along the API findings (S02-04/S12-09), and nobody
// laid the page trees next to it. Seven of the eleven pages outside
// `(dashboard)` were affected, among them the legal notice (Impressum, § 5 DDG) and
// the supplier page, whose URL is sent out by email.
//
// That is why this block works over the FILE LIST and not over literals:
// whoever creates a new page outside `(dashboard)` has to enter it here
// and decide whether it is reachable anonymously. If they
// forget, the test turns red — instead of the page silently disappearing behind the login,
// where nobody looks for it.
//
// `(dashboard)` is excluded and stays excluded: there "signed in" is the
// default, and an enumeration of 200 pages would be a guard that
// gets switched off at the first red run.
// ────────────────────────────────────────────────────────────────────

import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const APP_DIR = join(fileURLToPath(new URL(".", import.meta.url)), "..", "app");

/** All `page.tsx` below `src/app`, without the `(dashboard)` tree. */
function discoverPageFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "(dashboard)" || entry.name === "api") continue;
      discoverPageFiles(full, acc);
    } else if (entry.name === "page.tsx") {
      acc.push(relative(APP_DIR, full));
    }
  }
  return acc;
}

/**
 * File path → route pattern. Route groups `(x)` do not appear in the URL;
 * dynamic segments become `:name`, so that the table stays readable
 * independently of the example value.
 */
function routeOf(pageFile: string): string {
  const segments = pageFile
    .split(sep)
    .slice(0, -1)
    .filter((s) => !(s.startsWith("(") && s.endsWith(")")))
    .map((s) => (s.startsWith("[") ? ":" + s.replace(/[[\].]/g, "") : s));
  return "/" + segments.join("/");
}

/**
 * The decision per page. `anonymous: true` means: a visitor without a
 * session must get the page. `false` means: the redirect to
 * `/login` is intended. Every row carries its reason — the same rule that
 * the allowlist itself follows.
 */
const PAGE_VERDICTS: ReadonlyArray<
  readonly [route: string, anonymous: boolean, reason: string]
> = [
  ["/login", true, "login page — pre-authentication by definition"],
  ["/admin-login", true, "break-glass login (S12-09)"],
  ["/report/:orgCode", true, "HinSchG § 16 reporting portal"],
  ["/report/mailbox/:token", true, "HinSchG anonymous mailbox"],
  [
    "/set-password/:token",
    true,
    "credential page reached from a mailed link; the holder has no account yet",
  ],
  [
    "/reset-password/:token",
    true,
    "credential page reached from a mailed link; the holder cannot log in",
  ],
  [
    "/forgot-password",
    true,
    "password-reset request page; the caller cannot log in by definition",
  ],
  [
    "/register",
    true,
    "self-service account request page; the caller has no account by definition (OP-318)",
  ],
  [
    "/verify-email/:token",
    true,
    "email-confirmation page reached from a mailed link; the visitor has no account yet (OP-318)",
  ],
  [
    "/change-password",
    false,
    "forced and voluntary rotation for a signed-in user; the rotation gate exempts it",
  ],
  [
    "/trust/:orgCode",
    true,
    "OP-082 — public trust center, prerequisite S12-05 B is met",
  ],
  [
    "/dd/:token",
    true,
    "OP-082 — supplier portal; the invitation mail sends exactly this URL",
  ],
  ["/dd/:token/complete", true, "OP-082 — completion of the same flow"],
  ["/dd/expired", true, "OP-082 — redirect target for an expired token"],
  [
    "/dd/invalid",
    true,
    "OP-507 — redirect target for an unknown token, e.g. a link replaced by a clarification request",
  ],
  [
    "/portal/bi-share/:token",
    true,
    "OP-357 — BI report share link; the visitor has no account, the token (and the link's password, if set) is the credential",
  ],
  ["/legal/imprint", true, "OP-082 — § 5 DDG, must be reachable without login"],
  ["/legal/privacy", true, "OP-082 — Art. 13 GDPR, likewise"],
];

describe("OP-082 — every page outside (dashboard) has a verdict", () => {
  const discovered = discoverPageFiles(APP_DIR).map(routeOf).sort();
  const declared = PAGE_VERDICTS.map(([r]) => r).sort();

  it("the table covers exactly the existing pages", () => {
    // Both directions: a new page without an entry is the case that
    // OP-082 showed; an entry without a page is an allowlist that
    // points to a deleted path (`/portal` was one of those).
    expect(discovered).toEqual(declared);
  });

  for (const [route, anonymous, reason] of PAGE_VERDICTS) {
    const sample = route.replace(/:[^/]+/g, "SAMPLE-TOKEN");
    it(`${route} is ${anonymous ? "reachable anonymously" : "signed-in only"} — ${reason}`, () => {
      expect(isPublicPath(sample)).toBe(anonymous);
    });
  }
});
