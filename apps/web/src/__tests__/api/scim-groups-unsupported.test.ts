// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-079]
//
// The four SCIM group handlers rest entirely on a table `user_group` that
// does not exist. Re-measured on 2026-09-04 against the running database
// `grc_v4c` (617 tables):
//
//     psql> select id from user_group limit 1;
//     ERROR:  relation "user_group" does not exist        (SQLSTATE 42P01)
//
// and in the repository across all `*.sql` and `*.ts`, except the two route
// files: no match. No migration, no Drizzle schema.
//
// The effect was not "one error" but FOUR different untruths:
//
//   GET  /Groups      → 200, `totalResults: 0`  (a `catch` that translated
//                       the schema error into an inventory statement —
//                       Entra ID and Okta read that as "this tenant has
//                       no groups", not as "does not work")
//   GET  /Groups/:id  → 404 "Group not found"   (the same `catch`)
//   POST /Groups      → 500 with `relation "user_group" does not exist`
//   PATCH /Groups/:id → 500 with the same text
//
// This test feeds the handlers exactly the SQLSTATE that the measurement
// above produced, and pins down what must come out as a result: 501 for all
// four, no 200 with an empty list, no invented 404, no driver text.

import { describe, it, expect, vi, beforeEach } from "vitest";

const validateScimToken = vi.fn();
const execute = vi.fn();

vi.mock("@grc/auth/scim", () => ({
  validateScimToken: (...a: unknown[]) => validateScimToken(...a),
  buildScimError: (detail: string, status: number) => ({
    schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
    detail,
    status: String(status),
  }),
}));

vi.mock("@grc/db", () => ({
  db: {
    get execute() {
      return execute;
    },
    insert: () => ({ values: async () => undefined }),
  },
  scimSyncLog: {},
  // The org context is not what is under test here — the frame is passed
  // through so that the handler runs inside it as in production.
  runWithRequestContext: async (_ctx: unknown, fn: () => Promise<unknown>) =>
    fn(),
}));

vi.mock("drizzle-orm", () => ({
  sql: (strings: TemplateStringsArray) => strings.raw.join(""),
}));

vi.mock("@/lib/logger", () => {
  const noop = vi.fn();
  return {
    log: {
      withContext: () => ({ error: noop, warn: noop, info: noop }),
      error: noop,
      warn: noop,
      info: noop,
    },
  };
});

/** Verbatim what Postgres returned on 2026-09-04 against `grc_v4c`. */
const undefinedTable = () =>
  Object.assign(new Error('relation "user_group" does not exist'), {
    code: "42P01",
  });

const get = (url = "http://localhost/api/v1/scim/v2/Groups") =>
  new Request(url, { headers: { authorization: "Bearer t" } });

const send = (url: string, method: string, body: unknown) =>
  new Request(url, {
    method,
    headers: { authorization: "Bearer t", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("[OP-079] SCIM groups: 501 instead of an invented inventory answer", () => {
  beforeEach(() => {
    validateScimToken.mockReset();
    execute.mockReset();
    validateScimToken.mockResolvedValue({ orgId: "org-1", tokenId: "tok-1" });
    execute.mockRejectedValue(undefinedTable());
  });

  it("GET /Groups reports 501 — and NOT 200 with totalResults: 0", async () => {
    const { GET } = await import("../../app/api/v1/scim/v2/Groups/route");
    const res = await GET(get());
    expect(res.status).toBe(501);
    expect(res.headers.get("Content-Type")).toBe("application/scim+json");
    const raw = await res.text();
    expect(raw).not.toContain("totalResults");
    expect(raw).not.toContain("user_group");
    expect(JSON.parse(raw).status).toBe("501");
  });

  it("POST /Groups reports 501 and no driver text", async () => {
    const { POST } = await import("../../app/api/v1/scim/v2/Groups/route");
    const res = await POST(
      send("http://localhost/api/v1/scim/v2/Groups", "POST", {
        schemas: ["urn:ietf:params:scim:schemas:core:2.0:Group"],
        displayName: "Compliance",
      }),
    );
    expect(res.status).toBe(501);
    expect(await res.text()).not.toContain("user_group");
  });

  it("GET /Groups/:id reports 501 instead of an invented 404", async () => {
    const { GET } = await import("../../app/api/v1/scim/v2/Groups/[id]/route");
    const res = await GET(get("http://localhost/api/v1/scim/v2/Groups/g1"), {
      params: Promise.resolve({ id: "g1" }),
    });
    expect(res.status).toBe(501);
    expect(await res.text()).not.toContain("not found");
  });

  it("PATCH /Groups/:id reports 501", async () => {
    const { PATCH } =
      await import("../../app/api/v1/scim/v2/Groups/[id]/route");
    const res = await PATCH(
      send("http://localhost/api/v1/scim/v2/Groups/g1", "PATCH", {
        schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
        Operations: [{ op: "replace", path: "displayName", value: "x" }],
      }),
      { params: Promise.resolve({ id: "g1" }) },
    );
    expect(res.status).toBe(501);
    expect(await res.text()).not.toContain("user_group");
  });

  it("[OP-462] no handler queries the database: the group tables do not exist", async () => {
    // The handlers used to send SQL against `user_group` and translate the
    // resulting 42P01 into 501. Since OP-462 they answer 501 directly, so a
    // database error of any kind can no longer reach them.
    const routes = await import("../../app/api/v1/scim/v2/Groups/route");
    const byId = await import("../../app/api/v1/scim/v2/Groups/[id]/route");
    const params = { params: Promise.resolve({ id: "g1" }) };
    const url = "http://localhost/api/v1/scim/v2/Groups/g1";
    const responses = [
      await routes.GET(get()),
      await routes.POST(
        send("http://localhost/api/v1/scim/v2/Groups", "POST", {
          displayName: "Compliance",
        }),
      ),
      await byId.GET(get(url), params),
      await byId.PATCH(send(url, "PATCH", { Operations: [] }), params),
    ];
    expect(responses.map((r) => r.status)).toEqual([501, 501, 501, 501]);
    expect(execute).not.toHaveBeenCalled();
  });

  it("without a valid token: 401 before anything about the service is revealed", async () => {
    validateScimToken.mockResolvedValue(null);
    const { GET } = await import("../../app/api/v1/scim/v2/Groups/route");
    const res = await GET(get());
    expect(res.status).toBe(401);
    expect(await res.text()).not.toContain("not supported");
  });
});
