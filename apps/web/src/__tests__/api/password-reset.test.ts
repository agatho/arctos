import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const sent: unknown[] = [];
const consumed: unknown[] = [];
const setCalls: unknown[] = [];
let mailReturns = true;
let consumeReturns: unknown = {
  id: "tok",
  userId: "u-1",
  email: "known@example.com",
  invitationId: null,
};
const knownCandidate = {
  id: "u-1",
  email: "known@example.com",
  isActive: true,
  language: "en",
  ssoEnforced: false,
  isAdmin: false,
};
let lookupReturns: unknown = knownCandidate;

vi.mock("@/auth", () => ({ auth: vi.fn() }));

// Spec §7.2: every non-mailing outcome must burn comparable cost, or an
// unknown address is distinguishable by response time even though the body
// is identical. Mocked here so the real bcrypt does not run in tests, and
// counted so removing the call cannot leave this suite green.
const equalised: unknown[] = [];
vi.mock("@grc/auth/providers", () => ({
  equaliseTiming: async (p: string) => {
    equalised.push(p);
  },
}));

vi.mock("@grc/auth", () => ({
  lookupUserForReset: async () => lookupReturns,
  consumeAccountToken: async (purpose: string, hash: string) => {
    consumed.push({ purpose, hash });
    return consumeReturns;
  },
  hashAccountToken: (raw: string) => `hash:${raw}`,
  hashPassword: async (p: string) => `bcrypt:${p}`,
  setPassword: async (...args: unknown[]) => {
    setCalls.push(args);
  },
}));

vi.mock("@/lib/account-mail", () => ({
  sendAccountMail: async (input: unknown) => {
    sent.push(input);
    return mailReturns;
  },
}));

const post = async (path: string, body: unknown) => {
  const { POST } = await import(`../../app/api/v1/auth/${path}/route`);
  return POST(
    new Request(`http://localhost/api/v1/auth/${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
  );
};

const snapshot = async (res: Response) => ({
  status: res.status,
  body: await res.text(),
  contentType: res.headers.get("content-type"),
});

describe("POST /api/v1/auth/forgot-password", () => {
  beforeEach(() => {
    sent.length = 0;
    mailReturns = true;
    lookupReturns = knownCandidate;
    vi.resetModules();
  });

  it("mails a known, local-password account", async () => {
    const res = await post("forgot-password", { email: "known@example.com" });
    expect(res.status).toBe(202);
    expect(sent.length).toBe(1);
    expect(sent[0]).toMatchObject({
      purpose: "password_reset",
      templateKey: "account_password_reset",
      path: "reset-password",
      userId: "u-1",
    });
  });

  // The whole point of the endpoint's shape: it must not become an account
  // oracle. Byte-identical, not merely same-status, across every internal
  // outcome.
  it("answers byte-identically for all four internal outcomes", async () => {
    const reference = await snapshot(
      await post("forgot-password", { email: "known@example.com" }),
    );
    expect(sent.length).toBe(1);

    const outcomes: Array<{
      name: string;
      lookup: unknown;
      mail: boolean;
      mails: number;
    }> = [
      { name: "unknown address", lookup: null, mail: true, mails: 0 },
      {
        name: "inactive account",
        lookup: { ...knownCandidate, isActive: false },
        mail: true,
        mails: 0,
      },
      {
        name: "sso-only account",
        lookup: { ...knownCandidate, ssoEnforced: true, isAdmin: false },
        mail: true,
        mails: 0,
      },
      {
        name: "mail cap refused",
        lookup: knownCandidate,
        mail: false,
        mails: 1,
      },
    ];

    for (const o of outcomes) {
      sent.length = 0;
      lookupReturns = o.lookup;
      mailReturns = o.mail;
      vi.resetModules();
      const got = await snapshot(
        await post("forgot-password", { email: "someone@example.com" }),
      );
      expect(got, o.name).toEqual(reference);
      expect(sent.length, o.name).toBe(o.mails);
    }
  });

  it("still serves an admin in an SSO-enforced org", async () => {
    lookupReturns = { ...knownCandidate, ssoEnforced: true, isAdmin: true };
    await post("forgot-password", { email: "admin@example.com" });
    expect(sent.length).toBe(1);
  });

  it("falls back to German for any language other than en", async () => {
    lookupReturns = { ...knownCandidate, language: "fr" };
    await post("forgot-password", { email: "known@example.com" });
    expect(sent[0]).toMatchObject({ locale: "de" });
  });

  it("rejects a malformed body as a syntax error", async () => {
    const res = await post("forgot-password", { email: "not-an-address" });
    expect(res.status).toBe(422);
    expect(sent.length).toBe(0);
  });

  it("exports no GET handler", async () => {
    const mod = await import("../../app/api/v1/auth/forgot-password/route");
    expect((mod as Record<string, unknown>).GET).toBeUndefined();
  });
});

describe("POST /api/v1/auth/reset-password", () => {
  beforeEach(() => {
    consumed.length = 0;
    setCalls.length = 0;
    consumeReturns = {
      id: "tok",
      userId: "u-1",
      email: "known@example.com",
      invitationId: null,
    };
    vi.resetModules();
  });

  it("rejects a weak password before consuming the token", async () => {
    const res = await post("reset-password", {
      token: "RAW-TOKEN-0123456789",
      password: "short",
    });
    expect(res.status).toBe(422);
    expect(consumed.length).toBe(0);
  });

  it("sets the password for a valid token", async () => {
    const res = await post("reset-password", {
      token: "RAW-TOKEN-0123456789",
      password: "a-long-enough-pass",
    });
    expect(res.status).toBe(200);
    expect(consumed).toEqual([
      { purpose: "password_reset", hash: "hash:RAW-TOKEN-0123456789" },
    ]);
    expect(setCalls).toEqual([["u-1", "bcrypt:a-long-enough-pass"]]);
  });

  it("answers 400 for an invalid, expired or used token", async () => {
    consumeReturns = null;
    const res = await post("reset-password", {
      token: "RAW-TOKEN-0123456789",
      password: "a-long-enough-pass",
    });
    expect(res.status).toBe(400);
    expect(setCalls.length).toBe(0);
  });

  it("refuses a token that names no user", async () => {
    consumeReturns = {
      id: "tok",
      userId: null,
      email: "x@example.com",
      invitationId: "inv-1",
    };
    const res = await post("reset-password", {
      token: "RAW-TOKEN-0123456789",
      password: "a-long-enough-pass",
    });
    expect(res.status).toBe(400);
    expect(setCalls.length).toBe(0);
  });

  // Mail clients and scanners prefetch links; a GET that consumed the token
  // would make every reset mail arrive already dead.
  it("exports no GET handler, so a prefetch cannot consume the token", async () => {
    const mod = await import("../../app/api/v1/auth/reset-password/route");
    expect((mod as Record<string, unknown>).GET).toBeUndefined();
  });

  it("has a reset page that cannot consume the token on load", () => {
    const src = readFileSync(
      resolve(__dirname, "../../app/(auth)/reset-password/[token]/page.tsx"),
      "utf8",
    );
    expect(src).not.toMatch(/useEffect/);
    expect(src).not.toMatch(/generateMetadata/);
    // The only network call sits inside the submit handler.
    const fetches = src.match(/fetch\(/g) ?? [];
    expect(fetches.length).toBe(1);
    expect(src.indexOf("fetch(")).toBeGreaterThan(
      src.indexOf("async function submit"),
    );
  });
});

describe("forgot-password equalises cost across outcomes", () => {
  const post = async (email: string) => {
    const { POST } =
      await import("../../app/api/v1/auth/forgot-password/route");
    return POST(
      new Request("http://localhost/api/v1/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email }),
        headers: { "content-type": "application/json" },
      }),
    );
  };

  beforeEach(() => {
    equalised.length = 0;
    sent.length = 0;
  });

  it("burns the dummy cost when there is no account", async () => {
    lookupReturns = null;

    const res = await post("nobody@example.com");

    expect(res.status).toBe(202);
    expect(sent.length).toBe(0);
    expect(equalised.length).toBe(1);
  });

  it("burns it for an inactive account", async () => {
    lookupReturns = {
      id: "u-1",
      email: "inactive@example.com",
      isActive: false,
      language: "en",
      ssoEnforced: false,
      isAdmin: false,
    };

    await post("inactive@example.com");

    expect(sent.length).toBe(0);
    expect(equalised.length).toBe(1);
  });

  it("burns it for an SSO-only non-admin", async () => {
    lookupReturns = {
      id: "u-2",
      email: "sso@example.com",
      isActive: true,
      language: "en",
      ssoEnforced: true,
      isAdmin: false,
    };

    await post("sso@example.com");

    expect(sent.length).toBe(0);
    expect(equalised.length).toBe(1);
  });

  it("burns it on the mailing path too, which is the whole point", async () => {
    lookupReturns = {
      id: "u-3",
      email: "real@example.com",
      isActive: true,
      language: "en",
      ssoEnforced: false,
      isAdmin: false,
    };

    await post("real@example.com");

    // The first version of this called equaliseTiming only when nothing was
    // sent, and a test asserted exactly that. Measured, a bcrypt compare at
    // this cost factor is ~226 ms against ~5 ms of database work, so that
    // turned a small "known address is slower" signal into a large "known
    // address is much faster" one. Both branches must pay it.
    expect(sent.length).toBe(1);
    expect(equalised.length).toBe(1);
  });

  it("burns it exactly once per request on every outcome", async () => {
    // Guards the other direction: paying it twice on one path would reopen
    // the gap just as effectively as paying it zero times.
    for (const lookup of [
      null,
      {
        id: "u-9",
        email: "x@example.com",
        isActive: true,
        language: "en",
        ssoEnforced: false,
        isAdmin: false,
      },
    ]) {
      equalised.length = 0;
      sent.length = 0;
      lookupReturns = lookup;

      await post("x@example.com");

      expect(equalised.length, JSON.stringify(lookup)).toBe(1);
    }
  });
});
