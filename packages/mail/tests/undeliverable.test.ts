import { afterEach, describe, expect, it } from "vitest";
import { undeliverableReason } from "../src/undeliverable";

describe("undeliverableReason (OP-437)", () => {
  afterEach(() => {
    delete process.env.MAIL_BLOCKED_DOMAINS;
  });

  it("refuses the demo domain and its subdomains by default", () => {
    expect(undeliverableReason("demo.admin@arctos.dev")).toBe("blocked_domain");
    expect(undeliverableReason("x@MAIL.Arctos.Dev")).toBe("blocked_domain");
  });

  it("refuses the reserved top-level domains", () => {
    for (const a of [
      "a@arctos.test",
      "b@zulieferer.example",
      "c@example.invalid",
      "d@host.localhost",
      "e@meridian.test.",
    ]) {
      expect(undeliverableReason(a)).toBe("reserved_domain");
    }
  });

  it("lets real domains through, including look-alikes", () => {
    expect(undeliverableReason("person@gmail.com")).toBeNull();
    expect(undeliverableReason("person@notarctos.dev")).toBeNull();
    expect(undeliverableReason("bounced@resend.dev")).toBeNull();
    expect(undeliverableReason("person@example.com")).toBeNull();
  });

  it("takes the blocked list from MAIL_BLOCKED_DOMAINS when set", () => {
    process.env.MAIL_BLOCKED_DOMAINS = " @corp.internal , other.org ";
    expect(undeliverableReason("a@corp.internal")).toBe("blocked_domain");
    expect(undeliverableReason("a@sub.other.org")).toBe("blocked_domain");
    expect(undeliverableReason("a@arctos.dev")).toBeNull();
  });

  it("treats an empty value as the default, and 'none' as no blocked domain", () => {
    // Compose forwards an unset variable as an empty string.
    process.env.MAIL_BLOCKED_DOMAINS = "";
    expect(undeliverableReason("a@arctos.dev")).toBe("blocked_domain");
    process.env.MAIL_BLOCKED_DOMAINS = "none";
    expect(undeliverableReason("a@arctos.dev")).toBeNull();
    expect(undeliverableReason("a@arctos.test")).toBe("reserved_domain");
  });
});
