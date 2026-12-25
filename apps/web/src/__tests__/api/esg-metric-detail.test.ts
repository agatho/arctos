// [OP-473] GET + PUT /api/v1/esg/metrics/[id]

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
let withAuditCtxMock: ReturnType<typeof vi.fn>;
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
  get withAuditContext() {
    return withAuditCtxMock;
  },
}));

vi.mock("drizzle-orm", () => {
  const op = (name: string) =>
    vi.fn((...args: unknown[]) => ({ op: name, args }));
  return { eq: op("eq"), and: op("and"), isNull: op("isNull") };
});

const ROUTE = "../../app/api/v1/esg/metrics/[id]/route";
const METRIC_ID = "a1b2c3d4-e5f6-4789-9abc-def012345678";
const USER_ID = "b1b2c3d4-e5f6-4789-9abc-def012345678";
const URL_BASE = `http://localhost/api/v1/esg/metrics/${METRIC_ID}`;

const metric = {
  id: METRIC_ID,
  orgId: "o1",
  datapointId: "dp1",
  datapointCode: "E1-5-01",
  esrsStandard: "E1",
  name: "Total energy consumption",
  unit: "MWh",
  frequency: "annual",
  isActive: true,
};

beforeEach(() => {
  mockDb = makeMockDb();
  withAuthMock = vi.fn().mockResolvedValue({
    session: { user: { id: "u1" } },
    orgId: "o1",
    userId: "u1",
  });
  withAuditCtxMock = vi.fn(async (_ctx, fn: (tx: MockDb) => Promise<unknown>) =>
    fn(mockDb),
  );
  requireModuleMock = vi.fn().mockResolvedValue(undefined);
});

describe("GET /esg/metrics/:id", () => {
  it("returns the metric with its datapoint", async () => {
    mockDb.select.mockReturnValueOnce(chainable([metric]));
    const { GET } = await import(ROUTE);
    const res = await GET(makeRequest(URL_BASE), {
      params: makeParams({ id: METRIC_ID }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      id: METRIC_ID,
      datapointCode: "E1-5-01",
      unit: "MWh",
    });
  });

  it("answers 404 for a metric outside the org", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const { GET } = await import(ROUTE);
    const res = await GET(makeRequest(URL_BASE), {
      params: makeParams({ id: METRIC_ID }),
    });
    expect(res.status).toBe(404);
  });

  it("rejects a malformed id with 422", async () => {
    const { GET } = await import(ROUTE);
    const res = await GET(makeRequest(URL_BASE), {
      params: makeParams({ id: "abc" }),
    });
    expect(res.status).toBe(422);
  });

  it("answers 404 when the module is disabled", async () => {
    requireModuleMock.mockResolvedValueOnce(
      Response.json({ error: "Module not enabled" }, { status: 404 }),
    );
    const { GET } = await import(ROUTE);
    const res = await GET(makeRequest(URL_BASE), {
      params: makeParams({ id: METRIC_ID }),
    });
    expect(res.status).toBe(404);
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});

describe("PUT /esg/metrics/:id", () => {
  async function put(body: unknown, id = METRIC_ID) {
    const { PUT } = await import(ROUTE);
    return (await PUT(makeRequest(URL_BASE, { method: "PUT", body }), {
      params: makeParams({ id }),
    })) as Response;
  }

  it("updates only the fields sent and returns the reloaded metric", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([{ id: METRIC_ID }]))
      .mockReturnValueOnce(chainable([{ userId: USER_ID }]))
      .mockReturnValueOnce(
        chainable([{ ...metric, name: "Energy", responsibleUserId: USER_ID }]),
      );
    const updateChain = chainable([]);
    mockDb.update.mockReturnValueOnce(updateChain);

    const res = await put({ name: "Energy", responsibleUserId: USER_ID });
    expect(res.status).toBe(200);
    expect((await res.json()).data.name).toBe("Energy");
    const set = (updateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(set).toMatchObject({ name: "Energy", responsibleUserId: USER_ID });
    expect(set.updatedAt).toBeInstanceOf(Date);
    expect(set).not.toHaveProperty("frequency");
    expect(withAuditCtxMock).toHaveBeenCalledTimes(1);
  });

  it("rejects an empty or unknown-field body with 422", async () => {
    expect((await put({})).status).toBe(422);
    expect((await put({ datapointId: USER_ID })).status).toBe(422);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("answers 404 for a metric outside the org", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const res = await put({ isActive: false });
    expect(res.status).toBe(404);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("refuses a responsible user who is not a member of the org", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([{ id: METRIC_ID }]))
      .mockReturnValueOnce(chainable([]));
    const res = await put({ responsibleUserId: USER_ID });
    expect(res.status).toBe(422);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("requires a writing ESG role", async () => {
    withAuthMock.mockResolvedValueOnce(
      Response.json({ error: "Forbidden" }, { status: 403 }),
    );
    const res = await put({ isActive: false });
    expect(res.status).toBe(403);
    expect(withAuthMock).toHaveBeenCalledWith(
      "admin",
      "risk_manager",
      "esg_manager",
      "esg_contributor",
    );
  });
});
