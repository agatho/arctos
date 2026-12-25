// [OP-474] Consolidation group routes:
//   GET/POST /api/v1/financial-reporting/consolidation-groups
//   GET/PUT/DELETE …/consolidation-groups/:id
//   GET/POST …/consolidation-groups/:id/entries
//   PATCH/DELETE …/consolidation-groups/:id/entries/:entryId
// The entity scope comes from the organisation hierarchy (lib/org-subtree),
// whose reads go through the same mocked `db.select`.

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  chainable,
  makeMockDb,
  makeParams,
  makeRequest,
  type MockDb,
} from "./helpers/mock-context";

let mockDb: MockDb;
const h = vi.hoisted(() => ({
  withAuth: vi.fn(),
  requireModule: vi.fn(),
}));

vi.mock("@grc/db", () => {
  const table = () => new Proxy({}, { get: (_t, p) => String(p) });
  return {
    get db() {
      return mockDb;
    },
    consolidationGroup: table(),
    consolidationEntry: table(),
    organization: table(),
    toNumericInput: (v: unknown) =>
      v === null || v === undefined ? v : String(v),
  };
});
vi.mock("@grc/auth", () => ({ requireModule: h.requireModule }));
vi.mock("@/lib/api", () => ({
  // withErrorHandler checks thrown errors against this class.
  PaginationError: class PaginationError extends Error {},
  withAuth: h.withAuth,
  withAuditContext: async (_ctx: unknown, fn: (tx: MockDb) => unknown) =>
    fn(mockDb),
  paginate: (req: Request) => ({
    page: 1,
    limit: 20,
    offset: 0,
    searchParams: new URL(req.url).searchParams,
  }),
}));
vi.mock("drizzle-orm", () => {
  const noop = () => ({});
  return {
    and: noop,
    eq: noop,
    desc: noop,
    sql: noop,
    inArray: noop,
    isNull: noop,
  };
});

const AUTH = { orgId: "org-1", userId: "user-1", session: { user: {} } };
const GID = "11111111-1111-4111-8111-111111111111";
const SUB = "22222222-2222-4222-8222-222222222222";
const EID = "33333333-3333-4333-8333-333333333333";
const BASE = "http://localhost/api/v1/financial-reporting/consolidation-groups";
const GROUP = {
  id: GID,
  orgId: "org-1",
  name: "Group",
  parentEntityId: "org-1",
  consolidationMethod: "full",
  ownershipPct: "100.00",
  currency: "EUR",
  isActive: true,
};
const ROOT = { id: "org-1", name: "Holding", parentOrgId: null };
const CHILD = { id: SUB, name: "Subsidiary", parentOrgId: "org-1" };

/** org-subtree reads: root, then one level of children, then nothing. */
function subtree() {
  mockDb.select
    .mockReturnValueOnce(chainable([ROOT]))
    .mockReturnValueOnce(chainable([CHILD]))
    .mockReturnValueOnce(chainable([]));
}

const groups = () =>
  import("@/app/api/v1/financial-reporting/consolidation-groups/route");
const group = () =>
  import("@/app/api/v1/financial-reporting/consolidation-groups/[id]/route");
const entries = () =>
  import("@/app/api/v1/financial-reporting/consolidation-groups/[id]/entries/route");
const entry = () =>
  import("@/app/api/v1/financial-reporting/consolidation-groups/[id]/entries/[entryId]/route");

beforeEach(() => {
  mockDb = makeMockDb();
  h.withAuth.mockReset().mockResolvedValue(AUTH);
  h.requireModule.mockReset().mockResolvedValue(null);
});

describe("consolidation groups", () => {
  it("lists groups with method, ownership, status and entity count", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([GROUP]))
      .mockReturnValueOnce(chainable([{ total: 1 }]));
    subtree();
    const { GET } = await groups();
    const res = await GET(makeRequest(BASE));
    expect(res.status).toBe(200);
    expect((await res.json()).data[0]).toMatchObject({
      method: "full",
      ownershipPercentage: 100,
      status: "active",
      entityCount: 2,
    });
  });

  it("answers 404 when the module is disabled", async () => {
    h.requireModule.mockResolvedValue(new Response(null, { status: 404 }));
    const { GET } = await groups();
    expect((await GET(makeRequest(BASE))).status).toBe(404);
  });

  it("creates a group under a subsidiary of the active organisation", async () => {
    subtree(); // scope of the active org
    mockDb.select
      .mockReturnValueOnce(chainable([CHILD]))
      .mockReturnValueOnce(chainable([])); // subtree of the parent
    mockDb.insert.mockReturnValueOnce(
      chainable([{ ...GROUP, parentEntityId: SUB }]),
    );
    const { POST } = await groups();
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { name: "Sub group", parentEntityId: SUB },
      }),
    );
    expect(res.status).toBe(201);
    expect((await res.json()).data.entityCount).toBe(1);
  });

  it("refuses a parent outside the hierarchy", async () => {
    subtree();
    const { POST } = await groups();
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { name: "X", parentEntityId: EID },
      }),
    );
    expect(res.status).toBe(422);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("rejects an invalid currency with 422", async () => {
    const { POST } = await groups();
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { name: "X", currency: "euro" },
      }),
    );
    expect(res.status).toBe(422);
  });

  it("answers 404 for an unknown group", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const { GET } = await group();
    const res = await GET(makeRequest(`${BASE}/${GID}`), {
      params: makeParams({ id: GID }),
    });
    expect(res.status).toBe(404);
  });

  it("totals posted entries per period, eliminations subtracted", async () => {
    // Promise.all: the subtree's first read and the entry read are issued
    // before the subtree walks down a level.
    mockDb.select
      .mockReturnValueOnce(chainable([GROUP]))
      .mockReturnValueOnce(chainable([ROOT]));
    mockDb.select.mockReturnValueOnce(
      chainable([
        {
          entityId: "org-1",
          reportingPeriod: "2025",
          entryType: "reported",
          amountEur: "100.00",
          status: "posted",
        },
        {
          entityId: SUB,
          reportingPeriod: "2025",
          entryType: "reported",
          amountEur: "50.00",
          status: "posted",
        },
        {
          entityId: SUB,
          reportingPeriod: "2025",
          entryType: "eliminated",
          amountEur: "20.00",
          status: "posted",
        },
        {
          entityId: SUB,
          reportingPeriod: "2025",
          entryType: "reported",
          amountEur: "999.00",
          status: "draft",
        },
      ]),
    );
    mockDb.select
      .mockReturnValueOnce(chainable([CHILD]))
      .mockReturnValueOnce(chainable([]));
    const { GET } = await group();
    const res = await GET(makeRequest(`${BASE}/${GID}`), {
      params: makeParams({ id: GID }),
    });
    const body = (await res.json()).data;
    expect(body.totals).toEqual([
      {
        reportingPeriod: "2025",
        reported: 150,
        adjustments: 0,
        eliminations: 20,
        consolidated: 130,
      },
    ]);
    expect(
      body.entities.find((e: { id: string }) => e.id === SUB).entryCount,
    ).toBe(3);
  });

  it("archives a group", async () => {
    mockDb.select.mockReturnValueOnce(chainable([GROUP]));
    mockDb.update.mockReturnValueOnce(
      chainable([{ ...GROUP, isActive: false }]),
    );
    const { PUT } = await group();
    const res = await PUT(
      makeRequest(`${BASE}/${GID}`, {
        method: "PUT",
        body: { isActive: false },
      }),
      { params: makeParams({ id: GID }) },
    );
    expect(res.status).toBe(200);
  });

  it("refuses to delete a group with posted entries", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([GROUP]))
      .mockReturnValueOnce(chainable([{ id: EID }]));
    const { DELETE } = await group();
    const res = await DELETE(
      makeRequest(`${BASE}/${GID}`, { method: "DELETE" }),
      {
        params: makeParams({ id: GID }),
      },
    );
    expect(res.status).toBe(409);
    expect(mockDb.delete).not.toHaveBeenCalled();
  });
});

describe("consolidation entries", () => {
  it("books an entry of a group entity, converting to EUR", async () => {
    mockDb.select.mockReturnValueOnce(chainable([GROUP]));
    subtree();
    const inserted = chainable([{ id: EID, status: "draft" }]);
    mockDb.insert.mockReturnValueOnce(inserted);
    const { POST } = await entries();
    const res = await POST(
      makeRequest(`${BASE}/${GID}/entries`, {
        method: "POST",
        body: {
          entityId: SUB,
          reportingPeriod: "2025",
          amount: 1000,
          currency: "NOK",
          fxRate: 0.085,
        },
      }),
      { params: makeParams({ id: GID }) },
    );
    expect(res.status).toBe(201);
    const values = (inserted.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as { amountEur: string; status: string };
    expect(values.amountEur).toBe("85");
    expect(values.status).toBe("draft");
  });

  it("needs an exchange rate for a foreign currency", async () => {
    const { POST } = await entries();
    const res = await POST(
      makeRequest(`${BASE}/${GID}/entries`, {
        method: "POST",
        body: {
          entityId: SUB,
          reportingPeriod: "2025",
          amount: 1,
          currency: "USD",
        },
      }),
      { params: makeParams({ id: GID }) },
    );
    expect(res.status).toBe(422);
  });

  it("refuses an entity outside the group", async () => {
    mockDb.select.mockReturnValueOnce(chainable([GROUP]));
    subtree();
    const { POST } = await entries();
    const res = await POST(
      makeRequest(`${BASE}/${GID}/entries`, {
        method: "POST",
        body: { entityId: EID, reportingPeriod: "2025", amount: 1 },
      }),
      { params: makeParams({ id: GID }) },
    );
    expect(res.status).toBe(422);
  });

  it("refuses entries on an archived group", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...GROUP, isActive: false }]),
    );
    const { POST } = await entries();
    const res = await POST(
      makeRequest(`${BASE}/${GID}/entries`, {
        method: "POST",
        body: { entityId: SUB, reportingPeriod: "2025", amount: 1 },
      }),
      { params: makeParams({ id: GID }) },
    );
    expect(res.status).toBe(409);
  });

  it("lists entries with numeric amounts", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([GROUP]))
      .mockReturnValueOnce(
        chainable([
          { id: EID, amount: "10.50", fxRate: null, amountEur: "10.50" },
        ]),
      );
    const { GET } = await entries();
    const res = await GET(makeRequest(`${BASE}/${GID}/entries`), {
      params: makeParams({ id: GID }),
    });
    expect((await res.json()).data[0]).toMatchObject({
      amount: 10.5,
      amountEur: 10.5,
    });
  });

  it("posts a draft entry", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ id: EID, status: "draft" }]),
    );
    mockDb.update.mockReturnValueOnce(
      chainable([{ id: EID, status: "posted" }]),
    );
    const { PATCH } = await entry();
    const res = await PATCH(
      makeRequest(`${BASE}/${GID}/entries/${EID}`, {
        method: "PATCH",
        body: { status: "posted" },
      }),
      { params: makeParams({ id: GID, entryId: EID }) },
    );
    expect(res.status).toBe(200);
  });

  it("does not reopen a posted entry", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ id: EID, status: "posted" }]),
    );
    const { PATCH } = await entry();
    const res = await PATCH(
      makeRequest(`${BASE}/${GID}/entries/${EID}`, {
        method: "PATCH",
        body: { status: "draft" },
      }),
      { params: makeParams({ id: GID, entryId: EID }) },
    );
    expect(res.status).toBe(409);
  });

  it("does not delete a posted entry and 404s an unknown one", async () => {
    const { DELETE } = await entry();
    mockDb.select.mockReturnValueOnce(
      chainable([{ id: EID, status: "posted" }]),
    );
    const posted = await DELETE(
      makeRequest(`${BASE}/${GID}/entries/${EID}`, { method: "DELETE" }),
      { params: makeParams({ id: GID, entryId: EID }) },
    );
    expect(posted.status).toBe(409);
    mockDb.select.mockReturnValueOnce(chainable([]));
    const missing = await DELETE(
      makeRequest(`${BASE}/${GID}/entries/${EID}`, { method: "DELETE" }),
      { params: makeParams({ id: GID, entryId: EID }) },
    );
    expect(missing.status).toBe(404);
  });
});
