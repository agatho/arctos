import { describe, it, expect } from "vitest";
import {
  classifyResendError,
  RESEND_ERROR_CLASSES,
} from "../../src/providers/classify";

describe("classifyResendError", () => {
  it("treats quota and rate limits as rate_limited, not as failures", () => {
    for (const code of [
      "rate_limit_exceeded",
      "daily_quota_exceeded",
      "monthly_quota_exceeded",
      "concurrent_idempotent_requests",
    ]) {
      expect(classifyResendError(code, "x")).toBe("rate_limited");
    }
  });

  it("treats a bad recipient as terminal", () => {
    expect(classifyResendError("invalid_parameter", "to is invalid")).toBe(
      "invalid_recipient",
    );
  });

  it("does not mistake a cc/bcc/reply_to/from fault for a bad recipient", () => {
    expect(
      classifyResendError(
        "invalid_parameter",
        "The cc field must contain valid email addresses",
      ),
    ).toBe("rejected");
    expect(
      classifyResendError(
        "invalid_parameter",
        "The bcc field must contain valid email addresses",
      ),
    ).toBe("rejected");
    expect(
      classifyResendError("invalid_parameter", "reply_to is invalid"),
    ).toBe("rejected");
  });

  it("treats credential and sender problems as misconfigured", () => {
    for (const code of [
      "missing_api_key",
      "invalid_api_key",
      "restricted_api_key",
      "invalid_from_address",
      "invalid_access",
    ]) {
      expect(classifyResendError(code, "x")).toBe("misconfigured");
    }
  });

  it("treats server-side faults as transient", () => {
    for (const code of ["internal_server_error", "application_error"]) {
      expect(classifyResendError(code, "x")).toBe("transient");
    }
  });

  // The point of this test: a Resend version that introduces a new code must
  // not silently become a permanent failure. Retrying a permanent failure five
  // times is cheaper than dropping a statutory deadline mail.
  it("maps an unknown code to transient", () => {
    expect(classifyResendError("brand_new_code_2027", "x")).toBe("transient");
    expect(classifyResendError(undefined, "socket hang up")).toBe("transient");
  });

  it("covers every code the installed SDK declares", async () => {
    const dts = await import("node:fs/promises").then((fs) =>
      fs.readFile(
        new URL(
          "../../../../node_modules/resend/dist/index.d.mts",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const line = dts
      .split("\n")
      .find((l) => l.includes("type RESEND_ERROR_CODE_KEY"));
    expect(line, "SDK error-code union not found").toBeTruthy();
    const codes = [...line!.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!);
    expect(codes.length).toBeGreaterThan(10);
    const unmapped = codes.filter((c) => !(c in RESEND_ERROR_CLASSES));
    expect(
      unmapped,
      `unmapped Resend error codes: ${unmapped.join(", ")}`,
    ).toEqual([]);
  });
});
