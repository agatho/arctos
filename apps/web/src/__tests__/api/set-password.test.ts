import { describe, it, expect, vi, beforeEach } from "vitest";

const consumed: unknown[] = [];
const accepted: unknown[] = [];
let consumeReturns: unknown = {
  id: "tok-1",
  userId: null,
  email: "invited@example.com",
  invitationId: "inv-1",
};
// Typed, not `unknown`: an `unknown` mock cannot drift detectably from
// `AcceptedInvitation`, which is how the missing `passwordSet` went
// unnoticed after 0489 widened the function.
let acceptReturns: {
  userId: string;
  orgId: string;
  passwordSet: boolean;
} | null = {
  userId: "u-1",
  orgId: "o-1",
  // `auth_accept_invitation` has returned this since 0489. Without it the
  // mock was a shape the real function no longer produces, the route
  // emitted `passwordSet: undefined`, and nothing noticed.
  passwordSet: true,
};

vi.mock("@/auth", () => ({ auth: vi.fn() }));

vi.mock("@grc/auth", () => ({
  hashAccountToken: (raw: string) => `hash:${raw}`,
  consumeAccountToken: async (purpose: string, hash: string) => {
    consumed.push({ purpose, hash });
    return consumeReturns;
  },
  acceptInvitation: async (...args: unknown[]) => {
    accepted.push(args);
    return acceptReturns;
  },
  hashPassword: async (p: string) => `bcrypt:${p}`,
}));

describe("POST /api/v1/auth/set-password", () => {
  beforeEach(() => {
    consumed.length = 0;
    accepted.length = 0;
    consumeReturns = {
      id: "tok-1",
      userId: null,
      email: "invited@example.com",
      invitationId: "inv-1",
    };
    acceptReturns = { userId: "u-1", orgId: "o-1", passwordSet: true };
    vi.resetModules();
  });

  const post = async (body: unknown) => {
    const { POST } = await import("../../app/api/v1/auth/set-password/route");
    return POST(
      new Request("http://localhost/api/v1/auth/set-password", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
      }),
    );
  };

  it("sets the credential and reports success", async () => {
    const res = await post({
      token: "RAW-TOKEN-0123456789",
      name: "Invited Person",
      password: "a-long-enough-pass",
    });
    expect(res.status).toBe(200);
    expect(consumed[0]).toEqual({
      purpose: "password_set",
      hash: "hash:RAW-TOKEN-0123456789",
    });
    expect(accepted[0]).toEqual([
      "inv-1",
      "Invited Person",
      "bcrypt:a-long-enough-pass",
    ]);
  });

  it("rejects a password below the policy and consumes nothing", async () => {
    const res = await post({
      token: "RAW-TOKEN-0123456789",
      name: "X",
      password: "short",
    });
    expect(res.status).toBe(422);
    // Order matters: validating first means a bad password does not burn the
    // one-shot token and strand the invitee.
    expect(consumed.length).toBe(0);
  });

  it("answers 400 for a token that is absent, expired or already used", async () => {
    consumeReturns = null;
    const res = await post({
      token: "RAW-TOKEN-0123456789",
      name: "X",
      password: "a-long-enough-pass",
    });
    expect(res.status).toBe(400);
    expect(accepted.length).toBe(0);
  });

  it("answers 409 when the invitation is no longer acceptable", async () => {
    acceptReturns = null; // revoked or expired
    const res = await post({
      token: "RAW-TOKEN-0123456789",
      name: "X",
      password: "a-long-enough-pass",
    });
    expect(res.status).toBe(409);
  });

  // Outlook Safe Links and Defender fetch URLs in mail. If a GET consumed the
  // token, every invitation would arrive already dead.
  it("exports no GET handler, so a link prefetch cannot consume the token", async () => {
    const mod = await import("../../app/api/v1/auth/set-password/route");
    expect((mod as Record<string, unknown>).GET).toBeUndefined();
  });

  it("passes passwordSet: true through when a credential was set", async () => {
    const res = await post({
      token: "RAW-TOKEN-0123456789",
      name: "Someone",
      password: "new-and-long-enough",
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { ok: boolean; passwordSet: boolean };
    };
    expect(body.data.passwordSet).toBe(true);
  });

  it("passes passwordSet: false through when the existing hash was kept", async () => {
    // The address already has an account, so auth_accept_invitation keeps its
    // credential and reports that. Before 0489 the route answered a flat
    // `{ok:true}` here and the page told the invitee their chosen password
    // was set -- it was not, and they could not sign in with it.
    acceptReturns = { userId: "u-1", orgId: "o-1", passwordSet: false };

    const res = await post({
      token: "RAW-TOKEN-0123456789",
      name: "Someone",
      password: "new-and-long-enough",
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { ok: boolean; passwordSet: boolean };
    };
    expect(body.data.passwordSet).toBe(false);
  });
});
