import { describe, it, expect } from "vitest";
import { rotationRedirectTarget } from "../middleware-rotation";

describe("rotationRedirectTarget", () => {
  it("sends an authenticated user with the flag to /change-password", () => {
    expect(rotationRedirectTarget("/risks", true)).toBe("/change-password");
    expect(rotationRedirectTarget("/", true)).toBe("/change-password");
    expect(rotationRedirectTarget("/api/v1/risks", true)).toBe(
      "/change-password",
    );
  });

  it("leaves the change-password page and its endpoint reachable", () => {
    expect(rotationRedirectTarget("/change-password", true)).toBeNull();
    expect(
      rotationRedirectTarget("/api/v1/auth/change-password", true),
    ).toBeNull();
  });

  it("leaves Auth.js endpoints alone, so sign-out still works", () => {
    expect(rotationRedirectTarget("/api/auth/signout", true)).toBeNull();
    expect(rotationRedirectTarget("/api/auth/session", true)).toBeNull();
    expect(rotationRedirectTarget("/api/auth/csrf", true)).toBeNull();
  });

  it("does nothing when the flag is not set", () => {
    expect(rotationRedirectTarget("/risks", false)).toBeNull();
  });

  it("never redirects to a path that would redirect again (no loop)", () => {
    for (const p of ["/risks", "/", "/api/v1/risks", "/settings/users"]) {
      const target = rotationRedirectTarget(p, true);
      expect(target).not.toBeNull();
      expect(rotationRedirectTarget(target as string, true)).toBeNull();
    }
  });

  it("does not exempt look-alike paths", () => {
    expect(rotationRedirectTarget("/change-password-x", true)).toBe(
      "/change-password",
    );
    expect(rotationRedirectTarget("/api/authx/signout", true)).toBe(
      "/change-password",
    );
    expect(rotationRedirectTarget("/risks/change-password", true)).toBe(
      "/change-password",
    );
  });
});
