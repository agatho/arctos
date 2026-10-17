import { describe, it, expect } from "vitest";
import { EmailDeliveryError } from "../src/types";

describe("EmailDeliveryError", () => {
  it("is an Error with a distinguishable name", () => {
    const err = new EmailDeliveryError("provider refused the message");

    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("EmailDeliveryError");
    expect(err.message).toBe("provider refused the message");
  });

  it("carries the provider error name when one is given", () => {
    const err = new EmailDeliveryError("rate limited", "rate_limit_exceeded");

    expect(err.providerErrorName).toBe("rate_limit_exceeded");
  });

  it("leaves the provider error name undefined when none is given", () => {
    expect(new EmailDeliveryError("no code").providerErrorName).toBeUndefined();
  });

  it("can be caught as an Error and re-identified by instanceof", () => {
    // The point of the subclass: a caller distinguishes a delivery failure
    // from any other throw without string-matching the message.
    try {
      throw new EmailDeliveryError("boom", "application_error");
    } catch (err) {
      expect(err).toBeInstanceOf(EmailDeliveryError);
      expect((err as EmailDeliveryError).providerErrorName).toBe(
        "application_error",
      );
    }
  });
});
