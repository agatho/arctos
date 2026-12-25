// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-116 / S04-09]
//
// The flow at a real route, not just at the helper. `GET /api/v1/events`
// read `?from=` and `?to=` raw and passed `new Date(from)` on as the
// comparison bound. Measured on 2026-09-04 via this repository's `postgres`
// driver against `grc_v4c`:
//
//     sql`select 1 from audit_log where created_at >= ${new Date("garbage")}`
//     → RangeError: Invalid time value        (e.code === undefined)
//
// `withErrorHandler` maps by SQLSTATE. A `RangeError` has none — so the
// call fell into the generic branch and the caller got
// **500 Internal Server Error** for a typo in a filter. The event log
// endpoint is admin-only and exactly the one you call when investigating
// an incident.
//
// Let it be stated precisely what this test checks and what it does NOT
// check: it checks that an unreadable date ends as a 422 naming the
// parameter and never reaches the database. It cannot show the 500 of the
// old state — the `drizzle-orm` mock here serialises nothing, so nothing
// throws, and against the old state this test answered 200. The 500 is the
// measurement against the real driver quoted above, not the claim of this
// test.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { chainable, makeMockDb, type MockDb } from "./helpers/mock-context";

let mockDb: MockDb;
const withAuth = vi.fn();

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
  eventLog: {
    orgId: "org_id",
    entityType: "entity_type",
    eventType: "event_type",
    entityId: "entity_id",
    userId: "user_id",
    emittedAt: "emitted_at",
  },
}));

vi.mock("drizzle-orm", () => ({
  eq: (...a: unknown[]) => ({ op: "eq", a }),
  and: (...a: unknown[]) => ({ op: "and", a }),
  desc: (a: unknown) => ({ op: "desc", a }),
  gte: (...a: unknown[]) => ({ op: "gte", a }),
  lte: (...a: unknown[]) => ({ op: "lte", a }),
  sql: Object.assign((strings: TemplateStringsArray) => strings.raw.join(""), {
    raw: (s: string) => s,
  }),
}));

// Full mock instead of `importOriginal`: `@/lib/api` pulls in next-auth via
// `auth.ts`, which does not resolve under Vitest without the full Next
// runtime. `PaginationError` must be included — `api-wrapper.ts` imports
// the class when the module loads, for its `instanceof` branch.
vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuth;
  },
  paginate: (req: Request) => {
    const searchParams = new URL(req.url).searchParams;
    return { page: 1, limit: 50, offset: 0, searchParams };
  },
  paginatedResponse: (data: unknown, total: number) =>
    Response.json({ data, total }),
  PaginationError: class PaginationError extends Error {},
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

const url = (qs: string) => new Request(`http://localhost/api/v1/events?${qs}`);

describe("[OP-116] GET /api/v1/events — an unreadable date yields 422, not 500", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    // First the rows, then the count query — this is the order in which
    // the handler calls `select()`.
    mockDb.select
      .mockReturnValueOnce(chainable([]))
      .mockReturnValueOnce(chainable([{ count: 0 }]));
    withAuth.mockReset();
    withAuth.mockResolvedValue({ orgId: "org-1", userId: "user-1" });
  });

  it.each(["from", "to"])(
    "?%s=garbage → 422 and the database is not touched",
    async (param) => {
      const { GET } = await import("../../app/api/v1/events/route");
      const res = await GET(url(`${param}=garbage`));
      expect(res.status).toBe(422);
      expect(res.headers.get("content-type")).toContain("problem+json");
      const body = (await res.json()) as { errors: Array<{ path: string }> };
      expect(body.errors[0]!.path).toBe(param);
      expect(mockDb.select).not.toHaveBeenCalled();
    },
  );

  it("a readable date gets through", async () => {
    const { GET } = await import("../../app/api/v1/events/route");
    const res = await GET(url("from=2026-01-01&to=2026-09-04"));
    expect(res.status).toBe(200);
    expect(mockDb.select).toHaveBeenCalled();
  });
});
