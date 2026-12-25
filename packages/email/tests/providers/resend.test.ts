import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * The Resend SDK is mocked at the module boundary so these tests exercise
 * `ResendProvider`'s own branches without a network call. `send` is the only
 * member touched; the provider constructs `new Resend(key)` lazily, so the
 * mock constructor records the key it was handed and that is asserted too.
 */
const sendMock = vi.fn();
const constructedWith: (string | undefined)[] = [];

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: sendMock };
    constructor(key?: string) {
      constructedWith.push(key);
    }
  },
}));

const { ResendProvider } = await import("../../src/providers/resend");

const msg = {
  to: "recipient@example.com",
  from: "ARCTOS <noreply@arctos.example.com>",
  subject: "Subject",
  html: "<p>Body</p>",
};

describe("ResendProvider", () => {
  beforeEach(() => {
    sendMock.mockReset();
    constructedWith.length = 0;
  });

  describe("without an API key", () => {
    it("reports misconfigured instead of calling the SDK", async () => {
      const result = await new ResendProvider("").send(msg);

      expect(result).toEqual({
        ok: false,
        classification: "misconfigured",
        code: "missing_api_key",
        message: "RESEND_API_KEY is not set",
      });
      expect(sendMock).not.toHaveBeenCalled();
    });

    it("falls back to RESEND_API_KEY from the environment", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_from_env");
      sendMock.mockResolvedValue({ data: { id: "msg-env" }, error: null });

      const result = await new ResendProvider().send(msg);

      expect(result).toEqual({ ok: true, messageId: "msg-env" });
      vi.unstubAllEnvs();
    });
  });

  describe("on success", () => {
    it("returns the provider message id", async () => {
      sendMock.mockResolvedValue({ data: { id: "msg-1" }, error: null });

      const result = await new ResendProvider("re_test").send(msg);

      expect(result).toEqual({ ok: true, messageId: "msg-1" });
    });

    it("passes the idempotency key as the SDK's second argument", async () => {
      sendMock.mockResolvedValue({ data: { id: "msg-2" }, error: null });

      await new ResendProvider("re_test").send({
        ...msg,
        idempotencyKey: "key-abc",
      });

      expect(sendMock).toHaveBeenCalledWith(expect.anything(), {
        idempotencyKey: "key-abc",
      });
    });

    it("omits the options argument entirely when there is no key", async () => {
      sendMock.mockResolvedValue({ data: { id: "msg-3" }, error: null });

      await new ResendProvider("re_test").send(msg);

      expect(sendMock).toHaveBeenCalledWith(expect.anything(), undefined);
    });

    it("sends text and replyTo only when they are present", async () => {
      sendMock.mockResolvedValue({ data: { id: "msg-4" }, error: null });
      const provider = new ResendProvider("re_test");

      await provider.send(msg);
      expect(sendMock.mock.calls[0]![0]).not.toHaveProperty("text");
      expect(sendMock.mock.calls[0]![0]).not.toHaveProperty("replyTo");

      await provider.send({
        ...msg,
        text: "Body",
        replyTo: "reply@example.com",
      });
      expect(sendMock.mock.calls[1]![0]).toMatchObject({
        text: "Body",
        replyTo: "reply@example.com",
      });
    });

    // [OP-357] Attachments go through as Resend expects them; a message
    // without any carries no `attachments` key at all.
    it("passes attachments through, and omits the key when there are none", async () => {
      sendMock.mockResolvedValue({ data: { id: "msg-att" }, error: null });
      const provider = new ResendProvider("re_test");

      await provider.send(msg);
      expect(sendMock.mock.calls[0]![0]).not.toHaveProperty("attachments");

      const content = Buffer.from("%PDF-1.4");
      await provider.send({
        ...msg,
        attachments: [
          { filename: "report.pdf", content, contentType: "application/pdf" },
          { filename: "plain.csv", content },
        ],
      });
      expect(sendMock.mock.calls[1]![0].attachments).toEqual([
        { filename: "report.pdf", content, contentType: "application/pdf" },
        { filename: "plain.csv", content },
      ]);
    });

    it("constructs the SDK once and reuses the client", async () => {
      sendMock.mockResolvedValue({ data: { id: "msg-5" }, error: null });
      const provider = new ResendProvider("re_test");

      await provider.send(msg);
      await provider.send(msg);

      expect(constructedWith).toEqual(["re_test"]);
      expect(sendMock).toHaveBeenCalledTimes(2);
    });
  });

  describe("when the SDK returns an error value", () => {
    it("classifies the error code and carries code and message through", async () => {
      sendMock.mockResolvedValue({
        data: null,
        error: { name: "rate_limit_exceeded", message: "Too many requests" },
      });

      const result = await new ResendProvider("re_test").send(msg);

      expect(result).toEqual({
        ok: false,
        classification: "rate_limited",
        code: "rate_limit_exceeded",
        message: "Too many requests",
      });
    });

    it("falls back to the code as the message when none is given", async () => {
      sendMock.mockResolvedValue({
        data: null,
        error: { name: "invalid_api_key" },
      });

      const result = await new ResendProvider("re_test").send(msg);

      expect(result).toMatchObject({
        ok: false,
        classification: "misconfigured",
        message: "invalid_api_key",
      });
    });

    it("falls back to 'unknown error' when there is neither code nor message", async () => {
      sendMock.mockResolvedValue({ data: null, error: {} });

      const result = await new ResendProvider("re_test").send(msg);

      expect(result).toMatchObject({
        ok: false,
        classification: "transient",
        message: "unknown error",
      });
    });
  });

  describe("when the SDK returns neither an id nor an error", () => {
    // Not hypothetical: this is the shape that used to be reported to the
    // caller as a successful send with an empty message id.
    it.each([
      ["a null result", null],
      ["an empty object", {}],
      ["data without an id", { data: {}, error: null }],
    ])("treats %s as transient, not as delivered", async (_label, value) => {
      sendMock.mockResolvedValue(value);

      const result = await new ResendProvider("re_test").send(msg);

      expect(result).toMatchObject({ ok: false, classification: "transient" });
      expect(result).not.toHaveProperty("messageId");
    });
  });

  describe("when the call throws before the request is made", () => {
    it("converts an Error into a transient result carrying its message", async () => {
      sendMock.mockRejectedValue(new Error("socket hang up"));

      const result = await new ResendProvider("re_test").send(msg);

      expect(result).toEqual({
        ok: false,
        classification: "transient",
        message: "socket hang up",
      });
    });

    it("stringifies a non-Error throw", async () => {
      sendMock.mockRejectedValue("just a string");

      const result = await new ResendProvider("re_test").send(msg);

      expect(result).toMatchObject({
        ok: false,
        classification: "transient",
        message: "just a string",
      });
    });
  });
});
