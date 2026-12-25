// [OP-484] getBaseUrl read NEXTAUTH_URL only; the deployment sets AUTH_URL
// and NEXT_PUBLIC_APP_URL, so on every tenant it threw and the SSO and SCIM
// routes answered 500.

import { describe, it, expect, afterEach, vi } from "vitest";
import { getBaseUrl } from "@/lib/base-url";

function env(vars: Record<string, string | undefined>) {
  for (const key of ["AUTH_URL", "NEXTAUTH_URL", "NEXT_PUBLIC_APP_URL"]) {
    vi.stubEnv(key, vars[key] ?? "");
  }
  vi.stubEnv("NODE_ENV", vars.NODE_ENV ?? "production");
}

describe("getBaseUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("takes AUTH_URL, which the deployment sets", () => {
    env({ AUTH_URL: "https://tenant.example.org" });
    expect(getBaseUrl()).toBe("https://tenant.example.org");
  });

  it("prefers AUTH_URL over the older names and drops a trailing slash", () => {
    env({
      AUTH_URL: "https://a.example.org/",
      NEXTAUTH_URL: "https://b.example.org",
      NEXT_PUBLIC_APP_URL: "https://c.example.org",
    });
    expect(getBaseUrl()).toBe("https://a.example.org");
  });

  it("falls back to NEXTAUTH_URL, then NEXT_PUBLIC_APP_URL", () => {
    env({ NEXTAUTH_URL: "https://b.example.org" });
    expect(getBaseUrl()).toBe("https://b.example.org");
    env({ NEXT_PUBLIC_APP_URL: "https://c.example.org" });
    expect(getBaseUrl()).toBe("https://c.example.org");
  });

  it("throws in production when none is set", () => {
    env({});
    expect(() => getBaseUrl()).toThrow(/AUTH_URL/);
  });

  it("uses the local fallback outside production", () => {
    env({ NODE_ENV: "test" });
    expect(getBaseUrl()).toBe("https://localhost:3000");
  });
});
