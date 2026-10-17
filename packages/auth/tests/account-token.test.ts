import { describe, it, expect } from "vitest";
import { generateAccountToken, ACCOUNT_TOKEN_TTL } from "../src/account-token";
import { createHash } from "node:crypto";

describe("generateAccountToken", () => {
  it("returns a URL-safe secret and its sha256 hex hash", () => {
    const { raw, hash } = generateAccountToken();
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(raw.length).toBeGreaterThanOrEqual(43);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(createHash("sha256").update(raw).digest("hex"));
  });

  it("never repeats", () => {
    const seen = new Set(
      Array.from({ length: 200 }, () => generateAccountToken().raw),
    );
    expect(seen.size).toBe(200);
  });
});

describe("ACCOUNT_TOKEN_TTL", () => {
  // The spec fixes these: a reset token is the most attractive to steal and
  // the least inconvenient to re-request, so it is the shortest.
  it("matches the lifetimes the spec fixes", () => {
    expect(ACCOUNT_TOKEN_TTL.email_verify).toBe(24 * 3600);
    expect(ACCOUNT_TOKEN_TTL.password_set).toBe(7 * 24 * 3600);
    expect(ACCOUNT_TOKEN_TTL.password_reset).toBe(3600);
  });
});
