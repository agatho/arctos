import { describe, it, expect } from "vitest";
import { deriveIdempotencyKey } from "../src/idempotency";

describe("deriveIdempotencyKey", () => {
  it("is stable for the same logical message", () => {
    const input = {
      templateKey: "task_reminder",
      to: "a@example.com",
      orgId: "11111111-1111-1111-1111-111111111111",
      notificationId: "22222222-2222-2222-2222-222222222222",
    };
    expect(deriveIdempotencyKey(input)).toBe(deriveIdempotencyKey(input));
  });

  it("differs when the recipient differs", () => {
    const base = { templateKey: "task_reminder", to: "a@example.com" };
    expect(deriveIdempotencyKey(base)).not.toBe(
      deriveIdempotencyKey({ ...base, to: "b@example.com" }),
    );
  });

  it("is case- and whitespace-insensitive in the address", () => {
    expect(
      deriveIdempotencyKey({ templateKey: "t", to: " A@Example.COM " }),
    ).toBe(deriveIdempotencyKey({ templateKey: "t", to: "a@example.com" }));
  });

  it("lets a caller force a distinct key", () => {
    const base = { templateKey: "t", to: "a@example.com" };
    expect(deriveIdempotencyKey(base)).not.toBe(
      deriveIdempotencyKey({ ...base, discriminator: "resend-2" }),
    );
  });
});
