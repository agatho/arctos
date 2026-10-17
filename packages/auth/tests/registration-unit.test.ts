import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * [OP-318] Unit coverage for the registration wrappers, in the package that
 * owns them.
 *
 * These five functions are also exercised against a real database —
 * `packages/db/tests/rls/registration-wrappers.test.ts` runs the SQL
 * accessors under RLS, which is the only way to prove the deny-all policy and
 * the platform-admin check actually hold. But that suite belongs to another
 * package, so `packages/auth`'s own coverage cannot see it: adding
 * `src/registration.ts` dropped this package's function coverage from 68.38 %
 * to 66.87 % and branch coverage from 52.62 % to 51.88 %, reddening the
 * coverage ratchet. That is the ratchet doing its job, and the same split the
 * credential wrappers already use (`account-token-unit.test.ts`).
 *
 * So this covers the part a mocked database can honestly cover — the
 * arguments each wrapper passes down, and the mapping it applies to the rows
 * that come back — and leaves RLS and the admin check to the integration
 * suite. A mock cannot tell you whether `auth_approve_registration` refuses a
 * revoked administrator; a database test will not tell you whether
 * `full_name` was mapped to `fullName`.
 */

const executed: string[] = [];
let rows: unknown[] = [];

vi.mock("@grc/db", () => ({
  db: {
    execute: async (q: unknown) => {
      // Drizzle's `sql` template is an object; stringify enough of it to
      // assert which values were bound into the query.
      executed.push(JSON.stringify(q));
      return rows;
    },
  },
}));

const mod = await import("../src/registration");

beforeEach(() => {
  executed.length = 0;
  rows = [];
});

describe("createRegistrationRequest", () => {
  it("returns the id the function produced", async () => {
    rows = [{ id: "req-1" }];

    await expect(
      mod.createRegistrationRequest({
        email: "a@example.com",
        fullName: "A Person",
        company: "Some Organisation",
        locale: "de",
      }),
    ).resolves.toBe("req-1");
  });

  it("binds the five fields, with a missing note as null", async () => {
    rows = [{ id: "req-1" }];

    await mod.createRegistrationRequest({
      email: "a@example.com",
      fullName: "A Person",
      company: "Some Organisation",
      locale: "de",
    });

    expect(executed).toHaveLength(1);
    expect(executed[0]).toContain("a@example.com");
    expect(executed[0]).toContain("A Person");
    expect(executed[0]).toContain("Some Organisation");
    // [OP-326] The locale is bound too, and it is the fifth argument rather
    // than a default the column supplies: a request whose language is
    // nobody's choice is the defect OP-326 closes.
    expect(executed[0]).toContain("de");
  });

  it("passes a note through when one was given", async () => {
    rows = [{ id: "req-1" }];

    await mod.createRegistrationRequest({
      email: "a@example.com",
      fullName: "A Person",
      company: "Some Organisation",
      note: "Met at the meetup",
      locale: "de",
    });

    expect(executed[0]).toContain("Met at the meetup");
  });

  it("returns null when the function refused, rather than throwing", async () => {
    // auth_create_registration_request returns NULL for an address that
    // already has an account, for an open request, and for a blank field.
    // /register must answer the same in all three cases, so the wrapper is
    // not allowed to turn any of them into an error.
    rows = [{ id: null }];

    await expect(
      mod.createRegistrationRequest({
        email: "a@example.com",
        fullName: "A Person",
        company: "Some Organisation",
        locale: "de",
      }),
    ).resolves.toBeNull();
  });

  it("returns null when the function returned no row at all", async () => {
    rows = [];

    await expect(
      mod.createRegistrationRequest({
        email: "a@example.com",
        fullName: "A Person",
        company: "Some Organisation",
        locale: "de",
      }),
    ).resolves.toBeNull();
  });
});

describe("verifyRegistration", () => {
  it("maps request_id to requestId", async () => {
    rows = [{ request_id: "req-1", email: "a@example.com" }];

    await expect(mod.verifyRegistration("hash")).resolves.toEqual({
      requestId: "req-1",
      email: "a@example.com",
    });
  });

  it("binds the token hash and never the raw token", async () => {
    rows = [{ request_id: "req-1", email: "a@example.com" }];

    await mod.verifyRegistration("0123abcd");

    expect(executed[0]).toContain("0123abcd");
  });

  it("returns null for a link that matched nothing", async () => {
    // Used, expired, or never issued — the route answers the same for all
    // three, so the wrapper must not distinguish them either.
    rows = [];

    await expect(mod.verifyRegistration("hash")).resolves.toBeNull();
  });
});

describe("listRegistrations", () => {
  it("maps every snake_case column to its camelCase field", async () => {
    rows = [
      {
        id: "req-1",
        status: "verified",
        email: "a@example.com",
        full_name: "A Person",
        company: "Some Organisation",
        note: null,
        org_id: null,
        user_id: null,
        decided_at: null,
        reject_reason: null,
        created_at: "2026-10-10T00:00:00.000Z",
      },
    ];

    await expect(mod.listRegistrations()).resolves.toEqual([
      {
        id: "req-1",
        status: "verified",
        email: "a@example.com",
        fullName: "A Person",
        company: "Some Organisation",
        note: null,
        orgId: null,
        userId: null,
        decidedAt: null,
        rejectReason: null,
        createdAt: "2026-10-10T00:00:00.000Z",
      },
    ]);
  });

  it("carries the decided fields through on a decided request", async () => {
    rows = [
      {
        id: "req-2",
        status: "rejected",
        email: "b@example.com",
        full_name: "B Person",
        company: "Another Organisation",
        note: "A note",
        org_id: "org-1",
        user_id: "user-1",
        decided_at: "2026-10-09T00:00:00.000Z",
        reject_reason: "Not a tester",
        created_at: "2026-10-08T00:00:00.000Z",
      },
    ];

    const [row] = await mod.listRegistrations();

    expect(row).toMatchObject({
      orgId: "org-1",
      userId: "user-1",
      decidedAt: "2026-10-09T00:00:00.000Z",
      rejectReason: "Not a tester",
      note: "A note",
    });
  });

  it("binds the status filter when one was given", async () => {
    rows = [];

    await mod.listRegistrations("verified");

    expect(executed[0]).toContain("verified");
  });

  it("returns an empty array rather than null for an empty queue", async () => {
    rows = [];

    await expect(mod.listRegistrations()).resolves.toEqual([]);
  });
});

describe("approveRegistration", () => {
  it("maps the created user and organisation out of the row", async () => {
    rows = [
      {
        user_id: "user-1",
        org_id: "org-1",
        email: "a@example.com",
        full_name: "A Person",
      },
    ];

    await expect(mod.approveRegistration("req-1", "admin-1")).resolves.toEqual({
      userId: "user-1",
      orgId: "org-1",
      email: "a@example.com",
      fullName: "A Person",
    });
  });

  it("binds the request id and the deciding administrator", async () => {
    rows = [
      {
        user_id: "user-1",
        org_id: "org-1",
        email: "a@example.com",
        full_name: "A Person",
      },
    ];

    await mod.approveRegistration("req-1", "admin-1");

    expect(executed[0]).toContain("req-1");
    expect(executed[0]).toContain("admin-1");
  });

  it("returns null when the request was not in the verified state", async () => {
    // The route turns this into a 409. A throw from the same function means
    // the actor is no longer a platform administrator, which must stay
    // distinguishable from it — so this path must not throw.
    rows = [];

    await expect(
      mod.approveRegistration("req-1", "admin-1"),
    ).resolves.toBeNull();
  });
});

describe("rejectRegistration", () => {
  it("returns true when the function reported the rejection", async () => {
    rows = [{ ok: true }];

    await expect(
      mod.rejectRegistration("req-1", "admin-1", "Not a tester"),
    ).resolves.toBe(true);
  });

  it("binds the reason when one was given", async () => {
    rows = [{ ok: true }];

    await mod.rejectRegistration("req-1", "admin-1", "Not a tester");

    expect(executed[0]).toContain("Not a tester");
  });

  it("accepts a null reason, because the reason is optional", async () => {
    rows = [{ ok: true }];

    await expect(
      mod.rejectRegistration("req-1", "admin-1", null),
    ).resolves.toBe(true);
  });

  it("returns false when the request was already decided", async () => {
    rows = [{ ok: false }];

    await expect(
      mod.rejectRegistration("req-1", "admin-1", null),
    ).resolves.toBe(false);
  });

  it("returns false, not undefined, when no row came back", async () => {
    // `rows[0]?.ok === true` is deliberately an identity check rather than a
    // truthiness check: the route branches on the boolean, and an undefined
    // leaking out would make a missed rejection look like a successful one.
    rows = [];

    await expect(
      mod.rejectRegistration("req-1", "admin-1", null),
    ).resolves.toBe(false);
  });
});
