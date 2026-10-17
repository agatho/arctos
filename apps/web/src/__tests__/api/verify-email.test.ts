import { describe, it, expect, vi, beforeEach } from "vitest";

const verifyRegistration = vi.fn();
const enqueueAccountMail = vi.fn();
const hashAccountToken = vi.fn((raw: string) => `hash:${raw}`);

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@grc/auth", () => ({
  verifyRegistration,
  enqueueAccountMail,
  hashAccountToken,
}));

// [OP-326] The visitor who clicks the link is the recipient of this notice,
// so their own cookie decides its language.
let cookieValue: string | undefined;
// [OP-341] `Accept-Language` is the second source the resolver reads, and the
// only one an applicant who has never touched the switcher actually has.
let acceptLanguage: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "NEXT_LOCALE" && cookieValue !== undefined
        ? { value: cookieValue }
        : undefined,
  }),
  headers: async () => ({
    get: (name: string) =>
      name === "accept-language" && acceptLanguage !== undefined
        ? acceptLanguage
        : null,
  }),
}));

const RAW = "raw-token-0123456789";

function post(body: unknown): Request {
  return new Request("http://localhost/api/v1/auth/verify-email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/v1/auth/verify-email", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyRegistration.mockResolvedValue({
      requestId: "22222222-2222-2222-2222-222222222222",
      email: "colleague@example.test",
    });
    enqueueAccountMail.mockResolvedValue("delivery-id");
    cookieValue = undefined;
    acceptLanguage = undefined;
  });

  // [OP-326] Was a hardcoded `locale: "en"`.
  it("queues the notice in the language the visitor is using", async () => {
    const { POST } = await import("@/app/api/v1/auth/verify-email/route");
    cookieValue = "de";
    await POST(post({ token: RAW }));
    expect(enqueueAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "de" }),
    );
  });

  it("reads the browser's language when the visitor has not chosen one", async () => {
    // [OP-341] Clicking a link out of a mail client is exactly the state
    // where no cookie exists yet.
    const { POST } = await import("@/app/api/v1/auth/verify-email/route");
    acceptLanguage = "de";
    await POST(post({ token: RAW }));
    expect(enqueueAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "de" }),
    );
  });

  it("falls back to the platform default when nothing is known", async () => {
    const { POST } = await import("@/app/api/v1/auth/verify-email/route");
    await POST(post({ token: RAW }));
    expect(enqueueAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "en" }),
    );
  });

  it("verifies and queues the pending-approval mail", async () => {
    const { POST } = await import("@/app/api/v1/auth/verify-email/route");
    const res = await POST(post({ token: RAW }));
    expect(res.status).toBe(204);
    expect(hashAccountToken).toHaveBeenCalledWith(RAW);
    expect(verifyRegistration).toHaveBeenCalledWith(`hash:${RAW}`);
    expect(enqueueAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({
        templateKey: "account_pending_approval",
        idempotencyKey: "reg:pending:22222222-2222-2222-2222-222222222222",
      }),
    );
  });

  it("answers 410 for a spent or unknown token and sends nothing", async () => {
    verifyRegistration.mockResolvedValue(null);
    const { POST } = await import("@/app/api/v1/auth/verify-email/route");
    const res = await POST(post({ token: RAW }));
    expect(res.status).toBe(410);
    expect(enqueueAccountMail).not.toHaveBeenCalled();
  });

  it("rejects a token of the wrong shape before any lookup", async () => {
    const { POST } = await import("@/app/api/v1/auth/verify-email/route");
    const res = await POST(post({ token: "short" }));
    expect(res.status).toBe(422);
    expect(verifyRegistration).not.toHaveBeenCalled();
  });

  it("has no GET handler", async () => {
    const mod = await import("@/app/api/v1/auth/verify-email/route");
    expect((mod as Record<string, unknown>).GET).toBeUndefined();
  });
});
