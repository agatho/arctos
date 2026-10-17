// [OP-287 · 2026-10-08] The two edge gates, composed.
//
// `apps/web/src/middleware.ts` runs the HinSchG isolation gate and then the
// forced-rotation gate, in that order. Each has its own tests and each was
// correct on its own. Composed, they locked two roles out of the product:
//
//   GET /whistleblowing/cases   HinSchG allows -> rotation redirects to
//                               /change-password
//   GET /change-password        HinSchG does NOT allow -> bounces back to
//                               /whistleblowing/cases
//   ...forever.
//
// A `whistleblowing_officer` or `ombudsperson` with `must_change_password`
// set could sign out — `/logout` and `/api/auth` are both allowed — but every
// subsequent login landed in the same loop, and the flag could never be
// cleared. The flag is set by `create-admin.ts`, so the first administrator of
// an installation carries it.
//
// Neither gate's own test suite could see this: one tests paths against the
// HinSchG allowlist, the other paths against the rotation exemptions, and the
// defect lives in the composition. So this file walks the gates in the order
// the middleware walks them and asserts the walk TERMINATES.
import { describe, it, expect } from "vitest";
import { isHinSchgAllowedPath, isHinSchgIsolated } from "@grc/auth";
import { rotationRedirectTarget } from "../middleware-rotation";

const WB_HOME = "/whistleblowing/cases";
const CHANGE = "/change-password";

/**
 * One pass of the middleware's gate chain for a UI request, in source order:
 * HinSchG confinement first, forced rotation second. Returns where the
 * request is sent, or null when it is served.
 */
function gateChain(
  pathname: string,
  opts: { isolated: boolean; mustChangePassword: boolean },
): string | null {
  if (opts.isolated && !isHinSchgAllowedPath(pathname)) return WB_HOME;
  return rotationRedirectTarget(pathname, opts.mustChangePassword);
}

/** Follows the chain until it settles, or gives up and reports the cycle. */
function follow(
  start: string,
  opts: { isolated: boolean; mustChangePassword: boolean },
): { served: string; hops: number } | { cycle: string[] } {
  const seen: string[] = [];
  let at = start;
  for (let i = 0; i < 12; i++) {
    if (seen.includes(at)) return { cycle: [...seen, at] };
    seen.push(at);
    const next = gateChain(at, opts);
    if (next === null) return { served: at, hops: i };
    at = next;
  }
  return { cycle: seen };
}

describe("HinSchG confinement composed with forced rotation", () => {
  const isolatedRoles = [{ role: "whistleblowing_officer" }];
  const ombudsRoles = [{ role: "ombudsperson" }];

  it("treats both whistleblowing roles as isolated", () => {
    // If this ever stops being true the rest of this file is vacuous.
    expect(isHinSchgIsolated(isolatedRoles)).toBe(true);
    expect(isHinSchgIsolated(ombudsRoles)).toBe(true);
  });

  it("lets a flagged isolated officer reach the page that clears the flag", () => {
    const result = follow(WB_HOME, {
      isolated: true,
      mustChangePassword: true,
    });

    expect(result).toEqual({ served: CHANGE, hops: 1 });
  });

  it("lets a flagged ombudsperson reach it from any starting path", () => {
    for (const start of [
      "/",
      WB_HOME,
      "/whistleblowing",
      "/dashboard",
      "/settings/profile",
    ]) {
      const result = follow(start, {
        isolated: true,
        mustChangePassword: true,
      });

      expect(result, `starting at ${start}`).toMatchObject({ served: CHANGE });
    }
  });

  it("lets the change-password ENDPOINT through for an isolated caller", () => {
    // The page is useless if the POST it makes is confined. This is the API
    // leg, which the middleware answers with 403 rather than a redirect.
    expect(isHinSchgAllowedPath("/api/v1/auth/change-password")).toBe(true);
    expect(
      gateChain("/api/v1/auth/change-password", {
        isolated: true,
        mustChangePassword: true,
      }),
    ).toBeNull();
  });

  it("still confines an isolated officer who is NOT flagged", () => {
    // The fix must not turn the rotation exemption into a hole in HinSchG
    // isolation: an unflagged officer asking for a non-whistleblowing page is
    // still bounced.
    const result = follow("/dashboard", {
      isolated: true,
      mustChangePassword: false,
    });

    expect(result).toEqual({ served: WB_HOME, hops: 1 });
  });

  it("does not let an isolated officer reach anything else new", () => {
    // The two paths added to the allowlist are exactly these two. Nothing
    // adjacent came with them.
    for (const path of [
      "/change-password/other",
      "/api/v1/auth/change-password/other",
      "/api/v1/auth/set-password",
      "/api/v1/auth/forgot-password",
      "/api/v1/users",
      "/change-passwordx",
    ]) {
      expect(isHinSchgAllowedPath(path), path).toBe(false);
    }
  });

  it("terminates for every combination of isolation and flag", () => {
    for (const isolated of [true, false]) {
      for (const mustChangePassword of [true, false]) {
        for (const start of ["/", WB_HOME, "/dashboard", CHANGE]) {
          const result = follow(start, { isolated, mustChangePassword });

          expect(
            result,
            `isolated=${isolated} flagged=${mustChangePassword} start=${start}`,
          ).not.toHaveProperty("cycle");
        }
      }
    }
  });
});
