import { describe, it, expect } from "vitest";
import {
  validatePassword,
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_BYTES,
} from "../src/password-policy";

describe("validatePassword", () => {
  it("rejects one character below the minimum and accepts the minimum", () => {
    expect(validatePassword("a".repeat(MIN_PASSWORD_LENGTH - 1))).toEqual({
      ok: false,
      reason: "too_short",
    });
    expect(validatePassword("a".repeat(MIN_PASSWORD_LENGTH)).ok).toBe(true);
  });

  // Review Focus 4. bcrypt truncates at 72 BYTES, not characters. A password
  // of 40 umlauts is 80 bytes: bcrypt would discard the tail, so two
  // different passwords would authenticate against one hash. Count bytes.
  it("rejects a password that exceeds 72 bytes even when it is short in characters", () => {
    const fortyUmlauts = "ä".repeat(40); // 80 bytes in UTF-8
    expect(fortyUmlauts.length).toBeLessThan(MAX_PASSWORD_BYTES);
    expect(new TextEncoder().encode(fortyUmlauts).length).toBeGreaterThan(
      MAX_PASSWORD_BYTES,
    );
    expect(validatePassword(fortyUmlauts)).toEqual({
      ok: false,
      reason: "too_long_bytes",
    });
  });

  it("accepts a multi-byte password that fits inside 72 bytes", () => {
    expect(validatePassword("ä".repeat(20)).ok).toBe(true); // 40 bytes
  });

  it("rejects the local part of the owner's address", () => {
    expect(
      validatePassword("johannes-secret", { email: "johannes@example.com" }),
    ).toEqual({ ok: false, reason: "contains_email_local_part" });
  });

  it("rejects obvious product and dictionary strings", () => {
    for (const bad of [
      "arctos-platform-1",
      "my-password-123",
      "passwort1234",
    ]) {
      expect(validatePassword(bad).reason).toBe("forbidden_substring");
    }
  });

  it("is case-insensitive about the forbidden strings", () => {
    expect(validatePassword("ARCTOS-platform-1").reason).toBe(
      "forbidden_substring",
    );
  });
});
