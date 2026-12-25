// [OP-473] /api/v1/esg/emissions (GET overview, POST activity data) and
// DELETE /api/v1/esg/emissions/[id].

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
  searchParamsToObject: (sp: URLSearchParams) =>
    Object.fromEntries([...sp.entries()].filter(([, v]) => v !== "")),
}));

vi.mock("drizzle-orm", () => {
  const op = (name: string) =>
    vi.fn((...args: unknown[]) => ({ op: name, args }));
  return {
    eq: op("eq"),
    and: op("and"),
    or: op("or"),
    gte: op("gte"),
    lte: op("lte"),
    isNull: op("isNull"),
    asc: op("asc"),
    desc: op("desc"),
    sql: (strings: TemplateStringsArray, ...vals: unknown[]) => ({
      sql: strings.raw,
      vals,
    }),
  };
});

const LIST_ROUTE = "../../app/api/v1/esg/emissions/route";
const ITEM_ROUTE = "../../app/api/v1/esg/emissions/[id]/route";
const SOURCE_ID = "a1b2c3d4-e5f6-4789-9abc-def012345678";
const FACTOR_ID = "c1b2c3d4-e5f6-4789-9abc-def012345678";
const ROW_ID = "d1b2c3d4-e5f6-4789-9abc-def012345678";
const BASE = "http://localhost/api/v1/esg/emissions";

beforeEach(() => {
  mockDb = makeMockDb();
  withAuthMock = vi.fn().mockResolvedValue({
    session: { user: { id: "u1", name: "User" } },
    orgId: "o1",
    userId: "u1",
  });
  withAuditCtxMock = vi.fn(async (_ctx, fn: (tx: MockDb) => Promise<unknown>) =>
    fn(mockDb),
  );
  requireModuleMock = vi.fn().mockResolvedValue(undefined);
});

function activityRow(over: Record<string, unknown>) {
  return {
    id: "row",
    sourceId: SOURCE_ID,
    scope: 1,
    scope3Category: null,
    sourceName: "Boiler house",
    facilityName: "Head office",
    periodStart: "2025-01-01",
    periodEnd: "2025-12-31",
    quantity: "1000.0000",
    unit: "kWh",
    dataQuality: "measured",
    evidenceReference: null,
    computationMethod: null,
    co2eTonnes: "0.2010",
    factorValue: "0.20100000",
    factorUnit: "kgCO2e/kWh",
    factorSource: "UBA_DE_2024",
    ...over,
  };
}

const activityBody = {
  sourceId: SOURCE_ID,
  reportingPeriodStart: "2025-01-01",
  reportingPeriodEnd: "2025-12-31",
  quantity: 1000,
  unit: "kWh",
  dataQuality: "measured",
};

describe("GET /api/v1/esg/emissions", () => {
  it("splits the year into scopes and totals, with the previous year", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([
        activityRow({ id: "s1" }),
        activityRow({
          id: "s2l",
          scope: 2,
          computationMethod: "location_based",
          co2eTonnes: "3.8000",
        }),
        activityRow({
          id: "s2m",
          scope: 2,
          computationMethod: "market_based",
          co2eTonnes: "1.0000",
        }),
        activityRow({
          id: "s3",
          scope: 3,
          scope3Category: 6,
          sourceName: "Business travel",
          co2eTonnes: null,
          factorValue: null,
          factorUnit: null,
        }),
        activityRow({ id: "prev", periodStart: "2024-01-01", co2eTonnes: "5" }),
      ]),
    );
    const { GET } = await import(LIST_ROUTE);
    const res = await GET(makeRequest(`${BASE}?year=2025`));
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.year).toBe(2025);
    expect(data.scope1.map((e: { id: string }) => e.id)).toEqual(["s1"]);
    expect(data.scope2Location[0].id).toBe("s2l");
    expect(data.scope2Market[0].id).toBe("s2m");
    expect(data.scope3[0].category).toBe("C6 · Business travel");
    expect(data.scope3[0].hasFactor).toBe(false);
    expect(data.entriesWithoutFactor).toBe(1);
    expect(data.summary).toMatchObject({
      scope1Total: 0.201,
      scope2Total: 3.8,
      scope2MarketTotal: 1,
      scope3Total: 0,
      previousYear: { scope1Total: 5 },
    });
    expect(data.scope1[0]).toMatchObject({
      activityData: 1000,
      activityUnit: "kWh",
      emissionFactor: 0.201,
      emissionFactorUnit: "kgCO2e/kWh",
      source: "Head office",
    });
  });

  it("omits previousYear when the previous year has no data", async () => {
    mockDb.select.mockReturnValueOnce(chainable([activityRow({})]));
    const { GET } = await import(LIST_ROUTE);
    const res = await GET(makeRequest(`${BASE}?year=2025`));
    const { data } = await res.json();
    expect(data.summary.previousYear).toBeUndefined();
  });

  it("rejects an invalid year with 422", async () => {
    const { GET } = await import(LIST_ROUTE);
    const res = await GET(makeRequest(`${BASE}?year=abc`));
    expect(res.status).toBe(422);
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it("answers 404 when the module is disabled", async () => {
    requireModuleMock.mockResolvedValueOnce(
      Response.json({ error: "Module not enabled" }, { status: 404 }),
    );
    const { GET } = await import(LIST_ROUTE);
    const res = await GET(makeRequest(BASE));
    expect(res.status).toBe(404);
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/esg/emissions", () => {
  const source = {
    id: SOURCE_ID,
    orgId: "o1",
    scope: 1,
    sourceType: "stationary_combustion",
    fuelType: "natural_gas",
    isActive: true,
  };

  it("records activity data with an automatically resolved factor", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([source]))
      .mockReturnValueOnce(chainable([{ countryCode: "de" }]))
      .mockReturnValueOnce(
        chainable([
          {
            id: FACTOR_ID,
            factorSource: "UBA_DE_2024",
            unit: "kgCO2e/kWh",
            co2eFactor: "0.20100000",
            validYear: 2024,
            country: "DE",
          },
        ]),
      );
    const insertChain = chainable([
      { id: ROW_ID, emissionFactorId: FACTOR_ID, computedCo2eTonnes: "0.2010" },
    ]);
    mockDb.insert.mockReturnValueOnce(insertChain);

    const { POST } = await import(LIST_ROUTE);
    const res = await POST(
      makeRequest(BASE, { method: "POST", body: activityBody }),
    );
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.factorResolved).toBe(true);
    expect(data.emissionFactor.id).toBe(FACTOR_ID);
    const values = (insertChain.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(values).toMatchObject({
      orgId: "o1",
      sourceId: SOURCE_ID,
      quantity: "1000",
      emissionFactorId: FACTOR_ID,
      computationMethod: null,
      createdBy: "u1",
    });
  });

  it("stores the row without CO2e when no factor matches", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([{ ...source, scope: 2 }]))
      .mockReturnValueOnce(chainable([{ countryCode: null }]))
      .mockReturnValueOnce(chainable([]));
    const insertChain = chainable([{ id: ROW_ID, emissionFactorId: null }]);
    mockDb.insert.mockReturnValueOnce(insertChain);
    const { POST } = await import(LIST_ROUTE);
    const res = await POST(
      makeRequest(BASE, { method: "POST", body: activityBody }),
    );
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.factorResolved).toBe(false);
    const values = (insertChain.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    // Scope 2 defaults to location-based accounting.
    expect(values.computationMethod).toBe("location_based");
    expect(values.emissionFactorId).toBeNull();
  });

  it("rejects an invalid body with 422", async () => {
    const { POST } = await import(LIST_ROUTE);
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { ...activityBody, unit: "barrels" },
      }),
    );
    expect(res.status).toBe(422);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("rejects a period that ends before it starts", async () => {
    const { POST } = await import(LIST_ROUTE);
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { ...activityBody, reportingPeriodEnd: "2024-12-31" },
      }),
    );
    expect(res.status).toBe(422);
  });

  it("answers 404 for a source of another org", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const { POST } = await import(LIST_ROUTE);
    const res = await POST(
      makeRequest(BASE, { method: "POST", body: activityBody }),
    );
    expect(res.status).toBe(404);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("refuses market-based accounting outside scope 2", async () => {
    mockDb.select.mockReturnValueOnce(chainable([source]));
    const { POST } = await import(LIST_ROUTE);
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { ...activityBody, computationMethod: "market_based" },
      }),
    );
    expect(res.status).toBe(422);
  });

  it("refuses an explicit factor that is not visible to the org", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([source]))
      .mockReturnValueOnce(chainable([]));
    const { POST } = await import(LIST_ROUTE);
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { ...activityBody, emissionFactorId: FACTOR_ID },
      }),
    );
    expect(res.status).toBe(422);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("passes the role refusal of withAuth through", async () => {
    withAuthMock.mockResolvedValueOnce(
      Response.json({ error: "Forbidden" }, { status: 403 }),
    );
    const { POST } = await import(LIST_ROUTE);
    const res = await POST(
      makeRequest(BASE, { method: "POST", body: activityBody }),
    );
    expect(res.status).toBe(403);
    expect(withAuthMock).toHaveBeenCalledWith(
      "admin",
      "risk_manager",
      "esg_manager",
      "esg_contributor",
    );
  });
});

describe("DELETE /api/v1/esg/emissions/[id]", () => {
  it("deletes a row of the org", async () => {
    mockDb.delete.mockReturnValueOnce(chainable([{ id: ROW_ID }]));
    const { DELETE } = await import(ITEM_ROUTE);
    const res = await DELETE(
      makeRequest(`${BASE}/${ROW_ID}`, { method: "DELETE" }),
      { params: makeParams({ id: ROW_ID }) },
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ id: ROW_ID, deleted: true });
  });

  it("answers 404 when nothing was deleted", async () => {
    mockDb.delete.mockReturnValueOnce(chainable([]));
    const { DELETE } = await import(ITEM_ROUTE);
    const res = await DELETE(
      makeRequest(`${BASE}/${ROW_ID}`, { method: "DELETE" }),
      { params: makeParams({ id: ROW_ID }) },
    );
    expect(res.status).toBe(404);
  });

  it("rejects a malformed id with 422", async () => {
    const { DELETE } = await import(ITEM_ROUTE);
    const res = await DELETE(
      makeRequest(`${BASE}/nope`, { method: "DELETE" }),
      { params: makeParams({ id: "nope" }) },
    );
    expect(res.status).toBe(422);
    expect(mockDb.delete).not.toHaveBeenCalled();
  });
});
