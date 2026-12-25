// [ARCTOS-FULL-2026-08-31 · OP-083] The sign-in query on `user`.
//
// `lookupUserByEmail` is the encapsulation that made migration 0455/0456
// possible: until then the sign-in path read `user` by email via the
// context-less base pool, and so that this returned anything at all under
// `grc_app`, the `user` policy from 0392 carried a third disjunction — "or
// the connection carries no context at all". The price was the entire user
// directory of ALL tenants on every context-less connection.
//
// The RLS suites test the SQL function itself against a real database
// (`packages/db/tests/rls/user-table-contextless.test.ts`). Here is the layer
// above it — and it is security-relevant, because it decides what becomes of
// a row that does not look as expected. A mapping that yields something
// truthy for an unexpected row is a sign-in hole at this point.

import { describe, it, expect, vi, beforeEach } from "vitest";

const execute = vi.fn();

vi.mock("@grc/db", () => ({
  db: {
    get execute() {
      return execute;
    },
  },
  withUserReadContext: vi.fn(),
  user: {},
  userOrganizationRole: {},
  accessLog: {},
  ssoConfig: {},
}));

import { lookupUserByEmail } from "../src/providers";

const ROW = {
  id: "u-1",
  email: "anna@example.com",
  name: "Anna Beispiel",
  language: "en",
  password_hash: "$2b$12$abcdefghijklmnopqrstuv",
  is_active: true,
  must_change_password: false,
};

beforeEach(() => execute.mockReset());

describe("lookupUserByEmail — both result shapes of the driver", () => {
  it("reads a bare array", async () => {
    execute.mockResolvedValueOnce([ROW]);
    await expect(lookupUserByEmail("anna@example.com")).resolves.toMatchObject({
      id: "u-1",
      email: "anna@example.com",
    });
  });

  it("reads a `{ rows: [...] }`", async () => {
    execute.mockResolvedValueOnce({ rows: [ROW] });
    await expect(lookupUserByEmail("anna@example.com")).resolves.toMatchObject({
      id: "u-1",
    });
  });

  it("returns `null` when the function yields no row", async () => {
    execute.mockResolvedValueOnce([]);
    await expect(
      lookupUserByEmail("doesnotexist@example.com"),
    ).resolves.toBeNull();
  });

  it("returns `null` when the result is neither an array nor `rows`", async () => {
    execute.mockResolvedValueOnce({});
    await expect(lookupUserByEmail("anna@example.com")).resolves.toBeNull();
  });
});

describe("lookupUserByEmail — the mapping the sign-in path relies on", () => {
  it("passes exactly the sign-in fields through", async () => {
    execute.mockResolvedValueOnce([ROW]);
    await expect(lookupUserByEmail("anna@example.com")).resolves.toEqual({
      id: "u-1",
      email: "anna@example.com",
      name: "Anna Beispiel",
      language: "en",
      passwordHash: "$2b$12$abcdefghijklmnopqrstuv",
      isActive: true,
      mustChangePassword: false,
    });
  });

  it("reports `isActive` only for a real `true`", async () => {
    // The driver can return booleans as strings; `"f"` is truthy in
    // JavaScript. A `!!row.is_active` would have reported a DEACTIVATED
    // account as active here — and `credentialsProvider` admits the sign-in
    // on exactly that.
    execute.mockResolvedValueOnce([{ ...ROW, is_active: "f" }]);
    await expect(lookupUserByEmail("anna@example.com")).resolves.toMatchObject({
      isActive: false,
    });
  });

  it("reports `mustChangePassword` only for a real `true`", async () => {
    // Other direction, same reason: an `"f"` that passed as `true` would
    // lock a valid user into the password change.
    execute.mockResolvedValueOnce([{ ...ROW, must_change_password: "f" }]);
    await expect(lookupUserByEmail("anna@example.com")).resolves.toMatchObject({
      mustChangePassword: false,
    });
  });

  it('turns a missing password hash into `null`, not `"undefined"`', async () => {
    // In the sign-in path, `found?.passwordHash` is the switch to the timing
    // equalisation. A hash that was the string "undefined" would go into
    // `compare()` — a comparison against an invalid hash instead of a
    // deliberate failure.
    execute.mockResolvedValueOnce([{ ...ROW, password_hash: null }]);
    const row = await lookupUserByEmail("anna@example.com");
    expect(row?.passwordHash).toBeNull();

    execute.mockResolvedValueOnce([
      { id: "u-2", email: "b@example.com", is_active: true },
    ]);
    const sparse = await lookupUserByEmail("b@example.com");
    expect(sparse?.passwordHash).toBeNull();
  });

  it('sets defaults for name and language instead of showing `"null"`', async () => {
    execute.mockResolvedValueOnce([{ ...ROW, name: null, language: null }]);
    await expect(lookupUserByEmail("anna@example.com")).resolves.toMatchObject({
      name: "",
      language: "de",
    });
  });

  it("returns exactly one row, even when the function yielded several", async () => {
    // The SQL function is limited to one row. Should that ever no longer be
    // the case, the sign-in must not take the second identity.
    execute.mockResolvedValueOnce([ROW, { ...ROW, id: "u-999" }]);
    await expect(lookupUserByEmail("anna@example.com")).resolves.toMatchObject({
      id: "u-1",
    });
  });
});

describe("lookupUserByEmail — the query itself", () => {
  it("calls the encapsulated function, not the table", async () => {
    execute.mockResolvedValueOnce([ROW]);
    await lookupUserByEmail("anna@example.com");
    expect(execute).toHaveBeenCalledTimes(1);
    // drizzle's SQL wrapper carries the fragments in `queryChunks`; the check
    // is that the function name occurs in them and not a bare
    // `FROM "user"` query.
    const text = JSON.stringify(execute.mock.calls[0]![0]);
    expect(text).toContain("auth_lookup_user_by_email");
  });

  it("passes the address as a parameter, not as embedded text", async () => {
    execute.mockResolvedValueOnce([]);
    const malicious = 'a\'; DROP TABLE "user"; --';
    await lookupUserByEmail(malicious);

    // drizzle assembles the query from `queryChunks`: `StringChunk`s are SQL
    // TEXT, everything else is substituted values that the dialect binds
    // later. The proof that matters is therefore not "the value appears
    // somewhere", but: the SQL text is unchanged and contains not one
    // character of the input.
    const chunks = (execute.mock.calls[0]![0] as { queryChunks: unknown[] })
      .queryChunks;
    const sqlText = chunks
      .filter(
        (c): c is { value: string[] } =>
          typeof c === "object" &&
          c !== null &&
          Array.isArray((c as { value?: unknown }).value),
      )
      .flatMap((c) => c.value)
      .join("");
    const values = chunks.filter((c) => typeof c === "string");

    expect(sqlText).toBe("SELECT * FROM public.auth_lookup_user_by_email()");
    expect(sqlText).not.toContain("DROP TABLE");
    expect(values).toEqual([malicious]);
  });
});
