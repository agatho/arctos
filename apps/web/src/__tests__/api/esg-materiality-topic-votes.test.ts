// [OP-473] GET /api/v1/esg/materiality/topics/[id]/votes

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  makeMockDb,
  chainable,
  type MockDb,
  makeRequest,
  makeParams,
} from "./helpers/mock-context";

let mockDb: MockDb;
let withAuthMock: ReturnType<typeof vi.fn>;
let requireModuleMock: ReturnType<typeof vi.fn>;

vi.mock("@grc/db", () => {
  const tableStub = new Proxy(
    {},
    {
      get: (_t, p) => (typeof p === "symbol" ? undefined : `col_${String(p)}`),
    },
  );
  return new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "db") return mockDb;
        if (prop === "__esModule") return true;
        if (typeof prop === "symbol") return undefined;
        return tableStub;
      },
      has: (_t, prop) => typeof prop === "string",
    },
  );
});

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
}));

vi.mock("@/lib/api", () => ({
  PaginationError: class PaginationError extends Error {},
  get withAuth() {
    return withAuthMock;
  },
}));

vi.mock("drizzle-orm", () => {
  const op = (name: string) =>
    vi.fn((...args: unknown[]) => ({ op: name, args }));
  return { eq: op("eq"), and: op("and"), desc: op("desc") };
});

const ROUTE = "../../app/api/v1/esg/materiality/topics/[id]/votes/route";
const TOPIC_ID = "a1b2c3d4-e5f6-4789-9abc-def012345678";
const URL_BASE = `http://localhost/api/v1/esg/materiality/topics/${TOPIC_ID}/votes`;

beforeEach(() => {
  mockDb = makeMockDb();
  withAuthMock = vi.fn().mockResolvedValue({
    session: { user: { id: "u1" } },
    orgId: "o1",
    userId: "u1",
  });
  requireModuleMock = vi.fn().mockResolvedValue(undefined);
});

async function call(id = TOPIC_ID) {
  const { GET } = await import(ROUTE);
  return (await GET(makeRequest(URL_BASE), {
    params: makeParams({ id }),
  })) as Response;
}

const topic = {
  id: TOPIC_ID,
  assessmentId: "b1",
  esrsStandard: "E1",
  topicName: "Climate change",
  reportingYear: 2025,
};

describe("GET /esg/materiality/topics/:id/votes", () => {
  it("returns the votes with voter names and aggregated scores", async () => {
    mockDb.select.mockReturnValueOnce(chainable([topic])).mockReturnValueOnce(
      chainable([
        {
          id: "v1",
          topicId: TOPIC_ID,
          voterId: "u2",
          voterName: null,
          voterUserName: "Dana Doe",
          voterType: "internal",
          impactScore: "8.00",
          financialScore: "6.00",
          comment: null,
          votedAt: "2025-03-01T10:00:00Z",
        },
        {
          id: "v2",
          topicId: TOPIC_ID,
          voterId: null,
          voterName: "Investor panel",
          voterUserName: null,
          voterType: "investor",
          impactScore: "5.00",
          financialScore: "9.00",
          comment: "Material for capital allocation",
          votedAt: "2025-02-01T10:00:00Z",
        },
        {
          id: "v3",
          topicId: TOPIC_ID,
          voterId: "u3",
          voterName: "Override name",
          voterUserName: "Account name",
          voterType: "internal",
          impactScore: "6.00",
          financialScore: "4.00",
          comment: null,
          votedAt: "2025-01-01T10:00:00Z",
        },
      ]),
    );

    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(3);
    expect(body.data[0]).toMatchObject({
      voterName: "Dana Doe",
      impactScore: 8,
      financialScore: 6,
    });
    // An explicit voter name on the vote wins over the account name.
    expect(body.data[2].voterName).toBe("Override name");
    expect(body.summary).toMatchObject({
      topic: { id: TOPIC_ID, esrsStandard: "E1" },
      voteCount: 3,
      avgImpactScore: 6.33,
      avgFinancialScore: 6.33,
    });
    expect(body.summary.byVoterType).toEqual([
      {
        voterType: "internal",
        voteCount: 2,
        avgImpactScore: 7,
        avgFinancialScore: 5,
      },
      {
        voterType: "investor",
        voteCount: 1,
        avgImpactScore: 5,
        avgFinancialScore: 9,
      },
    ]);
  });

  it("returns an empty list with null averages for a topic without votes", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([topic]))
      .mockReturnValueOnce(chainable([]));
    const res = await call();
    const body = await res.json();
    expect(body.data).toEqual([]);
    expect(body.summary.voteCount).toBe(0);
    expect(body.summary.avgImpactScore).toBeNull();
  });

  it("answers 404 for a topic outside the org", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const res = await call();
    expect(res.status).toBe(404);
    expect(mockDb.select).toHaveBeenCalledTimes(1);
  });

  it("rejects a malformed id with 422", async () => {
    const res = await call("not-a-uuid");
    expect(res.status).toBe(422);
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it("answers 404 when the module is disabled", async () => {
    requireModuleMock.mockResolvedValueOnce(
      Response.json({ error: "Module not enabled" }, { status: 404 }),
    );
    const res = await call();
    expect(res.status).toBe(404);
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it("passes an authentication failure through", async () => {
    withAuthMock.mockResolvedValueOnce(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    const res = await call();
    expect(res.status).toBe(401);
  });
});
