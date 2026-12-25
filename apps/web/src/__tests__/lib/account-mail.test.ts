import { describe, it, expect, vi, beforeEach } from "vitest";

const issued: unknown[] = [];
const mailed: unknown[] = [];
let issueReturns: string | null = "11111111-1111-4111-8111-111111111111";
// `auth_enqueue_account_mail` returns NULL, writing no row, when the address
// is suppressed or the idempotency key already exists. The mock returned an
// id unconditionally, so no test could see sendAccountMail discarding it.
let enqueueReturns: string | null = "mail-row-id";

vi.mock("@/auth", () => ({ auth: vi.fn() }));

vi.mock("@grc/auth", () => ({
  generateAccountToken: () => ({ raw: "RAW-SECRET", hash: "HASH-OF-SECRET" }),
  issueAccountToken: async (input: unknown) => {
    issued.push(input);
    return issueReturns;
  },
  enqueueAccountMail: async (input: unknown) => {
    mailed.push(input);
    return enqueueReturns;
  },
  ACCOUNT_TOKEN_TTL: {
    email_verify: 86_400,
    password_set: 604_800,
    password_reset: 3_600,
  },
}));

describe("sendAccountMail", () => {
  beforeEach(() => {
    issued.length = 0;
    mailed.length = 0;
    issueReturns = "11111111-1111-4111-8111-111111111111";
    enqueueReturns = "mail-row-id";
    process.env.NEXT_PUBLIC_APP_URL = "https://arctos.test";
    vi.resetModules();
  });

  it("stores only the hash and puts only the raw secret in the link", async () => {
    const { sendAccountMail } = await import("../../lib/account-mail");
    const ok = await sendAccountMail({
      purpose: "password_reset",
      templateKey: "account_password_reset",
      email: "Person@Example.COM",
      locale: "en",
      path: "reset-password",
    });

    expect(ok).toBe(true);
    expect((issued[0] as { tokenHash: string }).tokenHash).toBe(
      "HASH-OF-SECRET",
    );
    const sent = mailed[0] as { data: { actionUrl: string } };
    expect(sent.data.actionUrl).toBe(
      "https://arctos.test/reset-password/RAW-SECRET",
    );
    // The stored side must never contain the secret itself.
    expect(JSON.stringify(issued[0])).not.toContain("RAW-SECRET");
  });

  it("falls back to AUTH_URL when NEXT_PUBLIC_APP_URL is not set", async () => {
    // OP-436: production sets AUTH_URL per instance and tenant, never
    // NEXT_PUBLIC_APP_URL; the link pointed at localhost.
    delete process.env.NEXT_PUBLIC_APP_URL;
    const previous = process.env.AUTH_URL;
    process.env.AUTH_URL = "https://tenant.arctos.test/";
    try {
      const { sendAccountMail } = await import("../../lib/account-mail");
      await sendAccountMail({
        purpose: "password_reset",
        templateKey: "account_password_reset",
        email: "p@example.com",
        locale: "de",
        path: "reset-password",
      });
      const sent = mailed[0] as { data: { actionUrl: string } };
      expect(sent.data.actionUrl).toBe(
        "https://tenant.arctos.test/reset-password/RAW-SECRET",
      );
    } finally {
      if (previous === undefined) delete process.env.AUTH_URL;
      else process.env.AUTH_URL = previous;
    }
  });

  it("derives a per-token idempotency key, so two resets send two mails", async () => {
    const { sendAccountMail } = await import("../../lib/account-mail");
    issueReturns = "aaaaaaaa-1111-4111-8111-111111111111";
    await sendAccountMail({
      purpose: "password_reset",
      templateKey: "account_password_reset",
      email: "p@example.com",
      locale: "de",
      path: "reset-password",
    });
    issueReturns = "bbbbbbbb-2222-4222-8222-222222222222";
    await sendAccountMail({
      purpose: "password_reset",
      templateKey: "account_password_reset",
      email: "p@example.com",
      locale: "de",
      path: "reset-password",
    });

    const keys = mailed.map(
      (m) => (m as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("reports false when the enqueue wrote no row", async () => {
    // A suppressed address, or an idempotency key that already exists. The
    // token was issued and is live, holding a cap slot for its full TTL, but
    // no mail exists -- so a caller that reports success tells an admin "an
    // email has been sent" about a mail that was never written (OP-286).
    const { sendAccountMail } = await import("../../lib/account-mail");
    enqueueReturns = null;

    const ok = await sendAccountMail({
      purpose: "password_reset",
      templateKey: "account_password_reset",
      email: "suppressed@example.com",
      locale: "en",
      path: "reset-password",
    });

    expect(ok).toBe(false);
    // It still ATTEMPTED the enqueue -- the distinction is the result, not
    // whether the call was made.
    expect(mailed.length).toBe(1);
  });

  it("sends nothing and reports false when the cap refused a token", async () => {
    const { sendAccountMail } = await import("../../lib/account-mail");
    issueReturns = null;
    const ok = await sendAccountMail({
      purpose: "password_reset",
      templateKey: "account_password_reset",
      email: "p@example.com",
      locale: "de",
      path: "reset-password",
    });
    expect(ok).toBe(false);
    expect(mailed.length).toBe(0);
  });
});
