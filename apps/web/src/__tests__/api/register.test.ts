import { describe, it, expect, vi, beforeEach } from "vitest";

const createRegistrationRequest = vi.fn();
const sendAccountMail = vi.fn();
const equaliseTiming = vi.fn(async () => {});

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@grc/auth", () => ({ createRegistrationRequest }));
vi.mock("@grc/auth/providers", () => ({ equaliseTiming }));
vi.mock("@/lib/account-mail", () => ({ sendAccountMail }));

// [OP-326] The applicant is the recipient here, so their own cookie decides
// the language of the mail they are about to get. Steerable per test.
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

function post(body: unknown): Request {
  return new Request("http://localhost/api/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const VALID = {
  email: "colleague@example.test",
  fullName: "A Colleague",
  company: "A Company",
};

describe("POST /api/v1/auth/register", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieValue = undefined;
    acceptLanguage = undefined;
    createRegistrationRequest.mockResolvedValue(
      "11111111-1111-1111-1111-111111111111",
    );
    sendAccountMail.mockResolvedValue(true);
  });

  // [OP-326] This route passed a hardcoded `locale: "en"` while the form it
  // answers rendered in the visitor's own language, so a German-speaking
  // applicant filled in a German form and was sent an English message.
  it("sends the verification mail in the language the applicant is using", async () => {
    const { POST } = await import("@/app/api/v1/auth/register/route");
    cookieValue = "de";
    await POST(post(VALID));
    expect(sendAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "de" }),
    );
  });

  it("sends it in English when that is what the applicant is using", async () => {
    const { POST } = await import("@/app/api/v1/auth/register/route");
    cookieValue = "en";
    await POST(post(VALID));
    expect(sendAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "en" }),
    );
  });

  it("reads the browser's language when the applicant has not chosen one", async () => {
    // [OP-341] The ordinary case for a first-time visitor: no cookie exists
    // until they touch the switcher, and most never do. The form itself is
    // rendered from the same resolver, so the mail agrees with what they
    // were looking at while filling it in.
    const { POST } = await import("@/app/api/v1/auth/register/route");
    acceptLanguage = "de-AT,de;q=0.9,en;q=0.8";
    await POST(post(VALID));
    expect(sendAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "de" }),
    );
  });

  it("falls back to the platform default when nothing is known", async () => {
    // No cookie and no usable header. The fallback is English, decided
    // 2026-10-15 (OP-326): the audience is European and not German-speaking,
    // so English is the answer when the reader's own language is unknown.
    // The page in this state renders English too -- that the two agree is the
    // whole content of OP-326, and the direction they agree on is what
    // changed.
    const { POST } = await import("@/app/api/v1/auth/register/route");
    await POST(post(VALID));
    expect(sendAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "en" }),
    );
  });

  it("answers 202 with the same body when a request was created", async () => {
    const { POST } = await import("@/app/api/v1/auth/register/route");
    const res = await POST(post(VALID));
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ data: { accepted: true } });
    expect(sendAccountMail).toHaveBeenCalledOnce();
  });

  it("answers exactly the same when the address was refused", async () => {
    createRegistrationRequest.mockResolvedValue(null);
    const { POST } = await import("@/app/api/v1/auth/register/route");
    const res = await POST(post(VALID));
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ data: { accepted: true } });
    expect(sendAccountMail).not.toHaveBeenCalled();
  });

  it("answers the same when the mail cap refused a token", async () => {
    sendAccountMail.mockResolvedValue(false);
    const { POST } = await import("@/app/api/v1/auth/register/route");
    const res = await POST(post(VALID));
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ data: { accepted: true } });
  });

  it("equalises timing on every path", async () => {
    const { POST } = await import("@/app/api/v1/auth/register/route");
    await POST(post(VALID));
    createRegistrationRequest.mockResolvedValue(null);
    await POST(post(VALID));
    expect(equaliseTiming).toHaveBeenCalledTimes(2);
  });

  it("rejects a malformed body as a syntax error, not an outcome", async () => {
    const { POST } = await import("@/app/api/v1/auth/register/route");
    const res = await POST(post({ email: "not-an-address" }));
    expect(res.status).toBe(422);
    expect(createRegistrationRequest).not.toHaveBeenCalled();
  });

  it("rejects an address longer than the column", async () => {
    const { POST } = await import("@/app/api/v1/auth/register/route");
    const long = `${"a".repeat(250)}@example.test`;
    const res = await POST(post({ ...VALID, email: long }));
    expect(res.status).toBe(422);
    expect(createRegistrationRequest).not.toHaveBeenCalled();
  });

  it("has no GET handler", async () => {
    const mod = await import("@/app/api/v1/auth/register/route");
    expect((mod as Record<string, unknown>).GET).toBeUndefined();
  });
});
