import { describe, it, expect, vi, beforeEach } from "vitest";

let verifyReturns = true;
let sessionUser: { id: string; email: string } | null = {
  id: "u-1",
  email: "p@example.com",
};
let lookupRows: { id: string; password_hash: string | null }[] = [
  { id: "u-1", password_hash: "$2b$12$existing" },
];
const setCalls: unknown[] = [];
const verifyCalls: unknown[] = [];

vi.mock("@/auth", () => ({
  auth: async () => (sessionUser ? { user: sessionUser } : null),
}));

vi.mock("@grc/auth", () => ({
  verifyPassword: async (...args: unknown[]) => {
    verifyCalls.push(args);
    return verifyReturns;
  },
  hashPassword: async (p: string) => `bcrypt:${p}`,
  setPassword: async (...args: unknown[]) => {
    setCalls.push(args);
  },
}));

vi.mock("@grc/db", () => ({
  db: {
    execute: async () => lookupRows,
  },
}));

const post = async (body: unknown) => {
  const { POST } = await import("../../app/api/v1/auth/change-password/route");
  return POST(
    new Request("http://localhost/api/v1/auth/change-password", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
  );
};

describe("POST /api/v1/auth/change-password", () => {
  beforeEach(() => {
    verifyReturns = true;
    sessionUser = { id: "u-1", email: "p@example.com" };
    lookupRows = [{ id: "u-1", password_hash: "$2b$12$existing" }];
    setCalls.length = 0;
    verifyCalls.length = 0;
    vi.resetModules();
  });

  it("changes the password and asks the client to re-authenticate", async () => {
    const res = await post({
      currentPassword: "old-but-long-enough",
      newPassword: "new-and-long-enough",
    });
    expect(res.status).toBe(200);
    const payload = (await res.json()) as {
      data: { reauthenticate: boolean };
    };
    // auth_set_password bumps sessions_valid_from, which kills the caller's
    // own JWT too. The client must sign out rather than keep a dead token.
    expect(payload.data.reauthenticate).toBe(true);
    expect(setCalls.length).toBe(1);
    expect(setCalls[0]).toEqual(["u-1", "bcrypt:new-and-long-enough"]);
  });

  it("refuses a wrong current password and changes nothing", async () => {
    verifyReturns = false;
    const res = await post({
      currentPassword: "wrong-but-long-enough",
      newPassword: "new-and-long-enough",
    });
    expect(res.status).toBe(403);
    expect(setCalls.length).toBe(0);
  });

  it("answers an account without a password hash exactly like a wrong password", async () => {
    // SSO-only and vanished accounts must not be distinguishable from a typo.
    verifyReturns = false;
    const wrong = await post({
      currentPassword: "wrong-but-long-enough",
      newPassword: "new-and-long-enough",
    });
    lookupRows = [{ id: "u-1", password_hash: null }];
    const noHash = await post({
      currentPassword: "wrong-but-long-enough",
      newPassword: "new-and-long-enough",
    });
    lookupRows = [];
    const noUser = await post({
      currentPassword: "wrong-but-long-enough",
      newPassword: "new-and-long-enough",
    });
    expect(noHash.status).toBe(wrong.status);
    expect(noUser.status).toBe(wrong.status);
    // Bodies are identical apart from the per-request correlation id.
    const strip = async (r: Response) => {
      const b = (await r.json()) as Record<string, unknown>;
      delete b.requestId;
      return b;
    };
    const wrongBody = await strip(wrong);
    expect(await strip(noHash)).toEqual(wrongBody);
    expect(await strip(noUser)).toEqual(wrongBody);
    expect(setCalls.length).toBe(0);
  });

  it("refuses a new password that fails the policy", async () => {
    const res = await post({
      currentPassword: "old-but-long-enough",
      newPassword: "short",
    });
    expect(res.status).toBe(422);
    expect(setCalls.length).toBe(0);
  });

  it("refuses when the new password equals the current one", async () => {
    const res = await post({
      currentPassword: "same-password-here",
      newPassword: "same-password-here",
    });
    expect(res.status).toBe(422);
    expect(setCalls.length).toBe(0);
  });

  it("rejects an anonymous caller", async () => {
    sessionUser = null;
    const res = await post({
      currentPassword: "old-but-long-enough",
      newPassword: "new-and-long-enough",
    });
    expect(res.status).toBe(401);
    expect(setCalls.length).toBe(0);
  });

  it("rejects a malformed body with a validation error", async () => {
    const res = await post({ currentPassword: "x" });
    expect(res.status).toBe(422);
    expect(setCalls.length).toBe(0);
  });

  it("refuses when the looked-up row is not the session user", async () => {
    // `auth_lookup_user_by_email` is SECURITY DEFINER and bypasses RLS, so it
    // will hand back whatever row matches the address. The route must still
    // check that the row IS the caller: without that check a session whose
    // email and id disagree -- a stale JWT after an address change, or an id
    // that was never re-read -- would have its current-password check run
    // against somebody else's hash. Removing the comparison left all the
    // other tests in this file green.
    lookupRows = [{ id: "someone-else", password_hash: "$2b$12$existing" }];
    verifyReturns = true;

    const res = await post({
      currentPassword: "whatever-they-typed",
      newPassword: "new-and-long-enough",
    });

    expect(res.status).toBe(403);
    // And it must not even have attempted the comparison: reaching
    // verifyPassword with a foreign hash is the defect, not just answering
    // 200.
    expect(verifyCalls.length).toBe(0);
    expect(setCalls.length).toBe(0);
  });
});
