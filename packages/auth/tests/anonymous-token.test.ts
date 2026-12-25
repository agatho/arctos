// [ARCTOS-FULL-2026-08-31 · OP-066] The resolution of anonymous access
// tokens, tested.
//
// `src/anonymous-token.ts` arrived with WP3 (Finding S02-05) and had **not a
// single test** — eleven functions, none of them covered. That is the reason
// the function coverage of `packages/auth` fell from 62.50 % to 59.09 %; in
// the aggregate it went unnoticed because `packages/bpmn` joined at the same
// time with 89 %. This is exactly what the **relative** ratchet next to the
// absolute floors is for.
//
// What this file tests is not the SQL function — that lives in migration
// 0412 and is tested by the RLS suites against a real database. Here is the
// layer above it: the mapping of the row onto the result object, and above
// all **the behaviour in the failure case**. Each of these functions decides
// whether an anonymous caller gets in. One that returns something truthy
// instead of `null` for an unexpected row is an authentication hole.

import { describe, it, expect, vi, beforeEach } from "vitest";

const execute = vi.fn();
const withOrgReadContext = vi.fn();

vi.mock("@grc/db", () => ({
  db: {
    get execute() {
      return execute;
    },
  },
  get withOrgReadContext() {
    return withOrgReadContext;
  },
}));

import {
  hashOpaqueToken,
  resolveScimTokenHash,
  touchScimToken,
  resolveDdSessionTokenHash,
  resolveWbMailboxToken,
  resolveBiShareToken,
  resolveOrgByCode,
  resolveIcalTokenHash,
  consumeSamlAssertionId,
  withAnonymousTokenContext,
} from "../src/anonymous-token";

/** Depending on the driver, `db.execute` returns an array or `{ rows }`. */
const rows = (r: unknown[]) => execute.mockResolvedValueOnce(r);
const wrapped = (r: unknown[]) => execute.mockResolvedValueOnce({ rows: r });

beforeEach(() => {
  execute.mockReset();
  withOrgReadContext.mockReset();
});

describe("hashOpaqueToken", () => {
  it("is SHA-256 in hex and therefore 64 characters long", () => {
    expect(hashOpaqueToken("scim_abc")).toMatch(/^[a-f0-9]{64}$/);
  });

  it("is deterministic and distinguishes different tokens", () => {
    expect(hashOpaqueToken("a")).toBe(hashOpaqueToken("a"));
    expect(hashOpaqueToken("a")).not.toBe(hashOpaqueToken("b"));
  });
});

describe("callResolver — both result shapes of the driver", () => {
  it("reads a bare array", async () => {
    rows([{ id: "i1", org_id: "o1" }]);
    await expect(resolveDdSessionTokenHash("h")).resolves.toEqual({
      id: "i1",
      orgId: "o1",
    });
  });

  it("reads a `{ rows: [...] }`", async () => {
    wrapped([{ id: "i2", org_id: "o2" }]);
    await expect(resolveDdSessionTokenHash("h")).resolves.toEqual({
      id: "i2",
      orgId: "o2",
    });
  });

  it("returns `null` when the function yields no row", async () => {
    rows([]);
    await expect(resolveDdSessionTokenHash("h")).resolves.toBeNull();
  });

  it("returns `null` when the result is neither an array nor `rows`", async () => {
    execute.mockResolvedValueOnce({});
    await expect(resolveDdSessionTokenHash("h")).resolves.toBeNull();
  });
});

describe("resolveScimTokenHash", () => {
  it("reports `isActive` only for a real `true`, not for something truthy", async () => {
    rows([{ id: "s1", org_id: "o1", is_active: "t" }]);
    const result = await resolveScimTokenHash("h");
    // `"t"` is truthy in JavaScript. A `!!row.is_active` would have reported
    // a deactivated token as active here as soon as the driver returns
    // booleans as strings.
    expect(result?.isActive).toBe(false);
  });

  it("maps expiry and revocation to dates when set", async () => {
    rows([
      {
        id: "s1",
        org_id: "o1",
        is_active: true,
        expires_at: "2027-01-01T00:00:00.000Z",
        revoked_at: "2026-06-01T00:00:00.000Z",
      },
    ]);
    const result = await resolveScimTokenHash("h");
    expect(result?.expiresAt).toEqual(new Date("2027-01-01T00:00:00.000Z"));
    expect(result?.revokedAt).toEqual(new Date("2026-06-01T00:00:00.000Z"));
  });

  it("leaves expiry and revocation `null` when they are missing", async () => {
    rows([{ id: "s1", org_id: "o1", is_active: true }]);
    const result = await resolveScimTokenHash("h");
    expect(result?.expiresAt).toBeNull();
    expect(result?.revokedAt).toBeNull();
  });

  it("returns `null` when the hash does not resolve", async () => {
    rows([]);
    await expect(resolveScimTokenHash("h")).resolves.toBeNull();
  });
});

describe("touchScimToken", () => {
  it("updates the timestamp", async () => {
    execute.mockResolvedValueOnce([]);
    await touchScimToken("s1");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("does not throw when the timestamp fails — S02-15", async () => {
    // A failed `last_used_at` aborted authentication with a 500 AFTER a
    // successful token check. The timestamp is bookkeeping, not an auth
    // step.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    execute.mockRejectedValueOnce(new Error("db down"));
    await expect(touchScimToken("s1")).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("also copes with a thrown non-Error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    execute.mockRejectedValueOnce("broken");
    await expect(touchScimToken("s1")).resolves.toBeUndefined();
    warn.mockRestore();
  });
});

describe("resolveWbMailboxToken", () => {
  it("maps mailbox, report and organisation", async () => {
    rows([
      {
        id: "mb-1",
        report_id: "rep-1",
        org_id: "org-9",
        expires_at: "2026-10-01T00:00:00.000Z",
      },
    ]);
    await expect(resolveWbMailboxToken("t")).resolves.toEqual({
      id: "mb-1",
      reportId: "rep-1",
      orgId: "org-9",
      expiresAt: new Date("2026-10-01T00:00:00.000Z"),
    });
  });

  it("returns `null` instead of an empty mailbox", async () => {
    rows([]);
    await expect(resolveWbMailboxToken("t")).resolves.toBeNull();
  });
});

describe("resolveBiShareToken (OP-357)", () => {
  it("maps link, organisation, report, hash, expiry and state", async () => {
    rows([
      {
        id: "s-1",
        org_id: "org-1",
        report_id: "r-1",
        password_hash: "$2a$12$abc",
        expires_at: "2026-12-31T23:59:59.000Z",
        is_active: true,
      },
    ]);
    await expect(resolveBiShareToken("t")).resolves.toEqual({
      id: "s-1",
      orgId: "org-1",
      reportId: "r-1",
      passwordHash: "$2a$12$abc",
      expiresAt: new Date("2026-12-31T23:59:59.000Z"),
      isActive: true,
    });
  });

  it("a link without password or expiry, and an inactive one", async () => {
    rows([
      {
        id: "s-2",
        org_id: "org-1",
        report_id: "r-1",
        password_hash: null,
        expires_at: null,
        is_active: false,
      },
    ]);
    await expect(resolveBiShareToken("t")).resolves.toMatchObject({
      passwordHash: null,
      expiresAt: null,
      isActive: false,
    });
  });

  it("returns null for an unknown token", async () => {
    rows([]);
    await expect(resolveBiShareToken("t")).resolves.toBeNull();
  });
});

describe("resolveOrgByCode", () => {
  it("maps the organisation and turns a missing short name into `null`", async () => {
    rows([{ id: "o1", name: "Meridian Holdings", short_name: null }]);
    await expect(resolveOrgByCode("MERIDIAN")).resolves.toEqual({
      id: "o1",
      name: "Meridian Holdings",
      shortName: null,
    });
  });

  it("returns `null` for an unknown code", async () => {
    rows([]);
    await expect(resolveOrgByCode("DOESNOTEXIST")).resolves.toBeNull();
  });
});

describe("resolveIcalTokenHash", () => {
  it("maps user and organisation", async () => {
    rows([{ user_id: "u1", org_id: "o1" }]);
    await expect(resolveIcalTokenHash("h")).resolves.toEqual({
      userId: "u1",
      orgId: "o1",
    });
  });

  it("returns `null` when the feed token does not resolve", async () => {
    rows([]);
    await expect(resolveIcalTokenHash("h")).resolves.toBeNull();
  });
});

describe("consumeSamlAssertionId — replay protection S02-23", () => {
  const expires = new Date("2026-09-03T00:00:00.000Z");

  it("reports `true` for a new assertion ID", async () => {
    rows([{ fresh: true }]);
    await expect(
      consumeSamlAssertionId("id-1", "org-1", expires),
    ).resolves.toBe(true);
  });

  it("reports `false` for a replay", async () => {
    rows([{ fresh: false }]);
    await expect(
      consumeSamlAssertionId("id-1", "org-1", expires),
    ).resolves.toBe(false);
  });

  it("reports `false` when no row comes back at all — fail closed", async () => {
    rows([]);
    await expect(
      consumeSamlAssertionId("id-1", "org-1", expires),
    ).resolves.toBe(false);
  });

  it("reports `false` for something truthy that is not `true`", async () => {
    // The sign-in must not depend on how the driver serialises booleans.
    // `"f"` is truthy — a `!!row.fresh` would have let a replay through
    // here.
    rows([{ fresh: "f" }]);
    await expect(
      consumeSamlAssertionId("id-1", "org-1", expires),
    ).resolves.toBe(false);
  });
});

describe("withAnonymousTokenContext", () => {
  it("passes organisation, body and options through to `withOrgReadContext`", async () => {
    withOrgReadContext.mockImplementation(
      async (_org: string, fn: (db: unknown) => Promise<unknown>) =>
        fn("scoped-db"),
    );
    const body = vi.fn(async (scoped: unknown) => `saw ${String(scoped)}`);

    const result = await withAnonymousTokenContext("org-1", body, {
      userId: "u1",
    });

    expect(result).toBe("saw scoped-db");
    expect(withOrgReadContext).toHaveBeenCalledWith("org-1", body, {
      userId: "u1",
    });
  });

  it("passes an error from the body through instead of swallowing it", async () => {
    withOrgReadContext.mockRejectedValueOnce(new Error("RLS: no rows"));
    await expect(
      withAnonymousTokenContext("org-1", async () => "never"),
    ).rejects.toThrow("RLS: no rows");
  });
});
