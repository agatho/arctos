import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * [OP-284..OP-286] Unit coverage for the credential wrappers, in the package
 * that owns them.
 *
 * These functions ARE tested against a real database — `packages/db/tests/rls/
 * account-token-wrappers.test.ts` and `lookup-user-for-reset-rls.test.ts` run
 * them under `grc_app` with RLS live, which is the only way to prove the
 * context-bearing reads work. But that suite belongs to another package, so
 * `packages/auth`'s own coverage cannot see it: adding this source dropped the
 * package's function coverage from 68.38 % to 62.91 % and reddened the
 * coverage ratchet, which is the ratchet doing its job.
 *
 * So this covers the part a mocked database can honestly cover — the SQL each
 * wrapper builds and the mapping it applies to the rows that come back — and
 * leaves RLS behaviour to the integration suite. The division is deliberate:
 * a mock cannot tell you whether a query carries an org context, and a
 * database test will not tell you whether `password_set` was mapped to
 * `passwordSet`.
 */

const executed: string[] = [];
let rows: unknown[] = [];

vi.mock("@grc/db", () => ({
  db: {
    execute: async (q: { queryChunks?: unknown[] } | unknown) => {
      // Drizzle's `sql` template is an object; stringify enough of it to
      // assert which function was called and in which order.
      executed.push(JSON.stringify(q));
      return rows;
    },
  },
  withUserReadContext: async (_id: string, fn: (tx: unknown) => unknown) =>
    fn({
      select: () => ({
        from: () => ({ where: () => [] }),
      }),
    }),
  withOrgReadContext: async (_id: string, fn: (tx: unknown) => unknown) =>
    fn({
      select: () => ({
        from: () => ({ where: () => ({ limit: () => [] }) }),
      }),
    }),
  userOrganizationRole: {
    orgId: "org_id",
    role: "role",
    userId: "user_id",
    deletedAt: "deleted_at",
  },
  ssoConfig: {
    id: "id",
    orgId: "org_id",
    enforceSSO: "enforce_sso",
    isActive: "is_active",
    deletedAt: "deleted_at",
  },
}));

// bcrypt at this project's cost factor is deliberately expensive: ~226 ms per
// operation on a developer machine and several times that on a shared CI
// runner. Vitest's default 5 s budget is not enough for tests that do two or
// three of them, and these timed out in CI while passing locally — the cost IS
// the security parameter, so the answer is to budget for it rather than to
// test a cheaper one.
const BCRYPT_TIMEOUT_MS = 30_000;

const mod = await import("../src/account-token");
const { hashPassword, verifyPassword } = await import("../src/password");

beforeEach(() => {
  executed.length = 0;
  rows = [];
});

describe("generateAccountToken", () => {
  it("returns a raw secret and its sha256, and never the raw in the hash", () => {
    const { raw, hash } = mod.generateAccountToken();

    expect(raw.length).toBeGreaterThan(20);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(raw);
  });

  it("is a different secret every time", () => {
    const seen = new Set(
      Array.from({ length: 20 }, () => mod.generateAccountToken().raw),
    );

    expect(seen.size).toBe(20);
  });

  it("is URL-safe, because the raw value goes in a path segment", () => {
    for (let i = 0; i < 50; i++) {
      expect(mod.generateAccountToken().raw).toMatch(/^[A-Za-z0-9_-]+$/);
    }
  });
});

describe("hashAccountToken", () => {
  it("is stable and matches what generate produced", () => {
    const { raw, hash } = mod.generateAccountToken();

    expect(mod.hashAccountToken(raw)).toBe(hash);
    expect(mod.hashAccountToken(raw)).toBe(mod.hashAccountToken(raw));
  });

  it("separates inputs that differ by one character", () => {
    expect(mod.hashAccountToken("abc")).not.toBe(mod.hashAccountToken("abd"));
  });
});

describe("ACCOUNT_TOKEN_TTL", () => {
  it("matches the lifetimes the spec sets, in seconds", () => {
    // A silent change here changes how long a mailed link lives.
    expect(mod.ACCOUNT_TOKEN_TTL.email_verify).toBe(86_400);
    expect(mod.ACCOUNT_TOKEN_TTL.password_set).toBe(604_800);
    expect(mod.ACCOUNT_TOKEN_TTL.password_reset).toBe(3_600);
  });
});

describe("issueAccountToken", () => {
  it("returns the id the function produced", async () => {
    rows = [{ id: "tok-1" }];

    await expect(
      mod.issueAccountToken({
        purpose: "password_reset",
        email: "p@example.com",
        tokenHash: "h",
        ttlSeconds: 60,
      }),
    ).resolves.toBe("tok-1");
    expect(executed).toHaveLength(1);
  });

  it("returns null when the cap refused, rather than throwing", async () => {
    // `auth_issue_account_token` returns NULL at the per-address cap. The
    // caller must be able to tell that apart from a failure.
    rows = [{ id: null }];

    await expect(
      mod.issueAccountToken({
        purpose: "password_reset",
        email: "p@example.com",
        tokenHash: "h",
        ttlSeconds: 60,
      }),
    ).resolves.toBeNull();
  });

  it("returns null when no row came back at all", async () => {
    rows = [];

    await expect(
      mod.issueAccountToken({
        purpose: "password_reset",
        email: "p@example.com",
        tokenHash: "h",
        ttlSeconds: 60,
      }),
    ).resolves.toBeNull();
  });
});

describe("consumeAccountToken", () => {
  it("maps the row's snake_case columns onto the camelCase result", async () => {
    rows = [
      {
        id: "tok-1",
        user_id: "u-1",
        email: "p@example.com",
        invitation_id: "inv-1",
      },
    ];

    await expect(mod.consumeAccountToken("password_set", "h")).resolves.toEqual(
      {
        id: "tok-1",
        userId: "u-1",
        email: "p@example.com",
        invitationId: "inv-1",
      },
    );
  });

  it("carries nulls through rather than dropping the keys", async () => {
    rows = [
      {
        id: "tok-1",
        user_id: null,
        email: "p@example.com",
        invitation_id: null,
      },
    ];

    const result = await mod.consumeAccountToken("password_set", "h");

    expect(result?.userId).toBeNull();
    expect(result?.invitationId).toBeNull();
  });

  it("returns null for a token that matched nothing", async () => {
    // Expired, already consumed, or never existed — one answer for all three.
    rows = [];

    await expect(
      mod.consumeAccountToken("password_set", "h"),
    ).resolves.toBeNull();
  });
});

describe("setPassword", () => {
  it("issues exactly one statement", async () => {
    await mod.setPassword("u-1", "$2b$12$whatever");

    expect(executed).toHaveLength(1);
  });
});

describe("acceptInvitation", () => {
  it("maps password_set true", async () => {
    rows = [{ user_id: "u-1", org_id: "o-1", password_set: true }];

    await expect(
      mod.acceptInvitation("inv-1", "Name", "$2b$12$h"),
    ).resolves.toEqual({ userId: "u-1", orgId: "o-1", passwordSet: true });
  });

  it("maps password_set FALSE, which is the case the UI must not misreport", async () => {
    // Hardcoding `true` in the wrapper passed every other test in the
    // repository; this is the assertion that catches it.
    rows = [{ user_id: "u-1", org_id: "o-1", password_set: false }];

    const result = await mod.acceptInvitation("inv-1", "Name", "$2b$12$h");

    expect(result?.passwordSet).toBe(false);
  });

  it("returns null when the function refused", async () => {
    // Revoked, expired, or an address belonging to a deleted or deactivated
    // account: no rows.
    rows = [];

    await expect(
      mod.acceptInvitation("inv-1", "Name", "$2b$12$h"),
    ).resolves.toBeNull();
  });
});

describe("enqueueAccountMail", () => {
  it("returns the delivery id", async () => {
    rows = [{ id: "mail-1" }];

    await expect(
      mod.enqueueAccountMail({
        templateKey: "account_password_reset",
        to: "p@example.com",
        data: {},
        locale: "en",
        idempotencyKey: "k",
      }),
    ).resolves.toBe("mail-1");
  });

  it("returns null when no row was written", async () => {
    // A suppressed address, or an idempotency key that already exists. The
    // caller must not report this as a mail sent.
    rows = [{ id: null }];

    await expect(
      mod.enqueueAccountMail({
        templateKey: "account_password_reset",
        to: "p@example.com",
        data: {},
        locale: "en",
        idempotencyKey: "k",
      }),
    ).resolves.toBeNull();
  });

  it("returns null when the result set is empty", async () => {
    rows = [];

    await expect(
      mod.enqueueAccountMail({
        templateKey: "user_invited",
        to: "p@example.com",
        data: {},
        locale: "de",
        idempotencyKey: "k",
      }),
    ).resolves.toBeNull();
  });
});

describe("lookupUserForReset", () => {
  it("returns null for an address with no account", async () => {
    rows = [];

    await expect(
      mod.lookupUserForReset("nobody@example.com"),
    ).resolves.toBeNull();
  });

  it("normalises the address before looking it up", async () => {
    rows = [
      { id: "u-1", email: "p@example.com", is_active: true, language: "de" },
    ];

    await mod.lookupUserForReset("  P@Example.COM  ");

    // The lowercased, trimmed form must be what reaches the function;
    // otherwise a capitalised address looks like no account at all.
    expect(executed[0]).toContain("p@example.com");
    expect(executed[0]).not.toContain("P@Example.COM");
  });

  it("maps the row and reports no SSO enforcement when there are no roles", async () => {
    // The mocked context helpers return no rows, so this covers the mapping
    // and the default. Whether those reads really carry a context is proven
    // in packages/db/tests/rls/lookup-user-for-reset-rls.test.ts, under
    // grc_app, which a mock cannot answer.
    rows = [
      { id: "u-1", email: "p@example.com", is_active: false, language: "en" },
    ];

    const result = await mod.lookupUserForReset("p@example.com");

    expect(result).toMatchObject({
      id: "u-1",
      email: "p@example.com",
      isActive: false,
      language: "en",
      ssoEnforced: false,
      isAdmin: false,
    });
  });
});

describe(
  "hashPassword / verifyPassword",
  { timeout: BCRYPT_TIMEOUT_MS },
  () => {
    it("verifies a password against its own hash", async () => {
      const hash = await hashPassword("a-long-enough-one");

      await expect(verifyPassword("a-long-enough-one", hash)).resolves.toBe(
        true,
      );
    });

    it("rejects a different password", async () => {
      const hash = await hashPassword("a-long-enough-one");

      await expect(verifyPassword("a-different-one", hash)).resolves.toBe(
        false,
      );
    });

    it("produces a cost-12 bcrypt hash", async () => {
      // The cost is the security parameter. `$2b$12$` is what every other hash
      // site in the project writes, and a silent drop to 10 would be invisible
      // to every other assertion here.
      expect(await hashPassword("a-long-enough-one")).toMatch(
        /^\$2[aby]\$12\$/,
      );
    });

    it("salts, so the same password hashes differently each time", async () => {
      const a = await hashPassword("a-long-enough-one");
      const b = await hashPassword("a-long-enough-one");

      expect(a).not.toBe(b);
    });
  },
);
