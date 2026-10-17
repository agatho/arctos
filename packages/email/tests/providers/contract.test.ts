import { describe, it, expect, beforeEach, vi } from "vitest";
import { MemoryProvider } from "../../src/providers/memory";
import { LogProvider } from "../../src/providers/log";
import { ResendProvider } from "../../src/providers/resend";
import { selectProvider } from "../../src/providers/select";
import type { EmailProvider, OutboundMessage } from "../../src/providers/types";

const msg: OutboundMessage = {
  to: "recipient@example.com",
  from: "ARCTOS <noreply@arctos.example.com>",
  subject: "Subject",
  html: "<p>Body</p>",
  idempotencyKey: "key-1",
};

/** Every provider must satisfy this, whatever it does underneath. */
function contract(name: string, make: () => EmailProvider) {
  describe(`${name} — provider contract`, () => {
    it("has a stable name", () => {
      expect(make().name).toBeTruthy();
    });

    it("never throws; failure is a return value", async () => {
      const result = await make().send({ ...msg, to: "" });
      expect(result).toHaveProperty("ok");
    });

    it("returns a message id when it reports success", async () => {
      const result = await make().send(msg);
      if (result.ok) expect(result.messageId).toBeTruthy();
      else expect(result.classification).toBeTruthy();
    });
  });
}

contract("MemoryProvider", () => new MemoryProvider());
contract("LogProvider", () => new LogProvider());
// Empty string, not a placeholder key: `""` is not nullish, so it survives the
// `??` fallback to `process.env.RESEND_API_KEY` and the `if (!this.apiKey)`
// guard in send() returns a `misconfigured` result immediately, without ever
// reaching the network.
contract("ResendProvider", () => new ResendProvider(""));

describe("MemoryProvider", () => {
  let provider: MemoryProvider;
  beforeEach(() => {
    provider = new MemoryProvider();
  });

  it("records what it was asked to send", async () => {
    await provider.send(msg);
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0]!.to).toBe("recipient@example.com");
    expect(provider.sent[0]!.idempotencyKey).toBe("key-1");
  });

  it("can be told to fail once", async () => {
    provider.failNext({
      ok: false,
      classification: "rate_limited",
      message: "too many",
      retryAfterMs: 1000,
    });
    const first = await provider.send(msg);
    const second = await provider.send(msg);
    expect(first.ok).toBe(false);
    expect(second.ok).toBe(true);
  });
});

describe("LogProvider", () => {
  it("reports success without a provider id, and redacts the recipient", async () => {
    const provider = new LogProvider();
    const result = await provider.send(msg);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.messageId).toMatch(/^log:/);
  });

  // [S10-24 / OP-152] The recipient address is personal data and this is the
  // DEFAULT production path (EMAIL_ENABLED unset). Two layers redact it:
  // `LogProvider.send()` replaces the local part with a literal `***` at the
  // SOURCE, before the value ever reaches the logger; the logger's own
  // `scrubLogFields` then masks anything that still looks like an address,
  // keeping the first character (`p***@domain`). Measuring the raw log line
  // is the only way to tell those two apart: an un-redacted source would
  // survive the logger's mask as `c***@customer.example` (first letter kept);
  // redaction at the source instead produces `****@customer.example` (the
  // logger re-masking an already-masked `*`). Losing this assertion behind a
  // title that still claims it would let the source-level redaction erode
  // without any test noticing.
  it("does not write the recipient's local part to stdout", async () => {
    const provider = new LogProvider();
    const spy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);
    await provider.send({ ...msg, to: "personal.name@customer.example" });
    const logged = spy.mock.calls.flat().join(" ");
    spy.mockRestore();

    expect(logged).not.toContain("personal.name@customer.example");
    expect(logged).toContain("customer.example"); // domain kept for triage
    expect(logged).toContain("****@customer.example");
    // The no-first-letter-leak check: proves the source redacted it, not
    // only the logger's own address mask.
    expect(logged).not.toMatch(/[^*]\*\*\*@customer\.example/);
  });
});

describe("selectProvider", () => {
  it("chooses the log provider when delivery is switched off", () => {
    expect(
      selectProvider({ EMAIL_ENABLED: "false" } as NodeJS.ProcessEnv).name,
    ).toBe("log");
  });

  it("chooses Resend when delivery is on and a key is present", () => {
    expect(
      selectProvider({
        EMAIL_ENABLED: "true",
        RESEND_API_KEY: "re_live_abc",
      } as NodeJS.ProcessEnv).name,
    ).toBe("resend");
  });

  // A missing key with delivery switched ON is a misconfiguration, and it must
  // be visible rather than silently downgraded to a no-op sender.
  it("still chooses Resend when the key is missing, so the failure is reported", () => {
    expect(
      selectProvider({ EMAIL_ENABLED: "true" } as NodeJS.ProcessEnv).name,
    ).toBe("resend");
  });
});
