/**
 * [OP-471] GET /budget/costs, GET+POST /budget/time and
 * GET /budget/time/department-analysis — the cost list and time tracking
 * pages of the budget section. [OP-477] PATCH/DELETE /budget/time/:id.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeRequest } from "./helpers/mock-context";

const withAuthMock = vi.fn();
const departmentOfMock = vi.fn();
const hourlyRatesMock = vi.fn();
const selectResults: unknown[][] = [];
const whereArgs: unknown[] = [];
const insertedValues: unknown[] = [];
const setValues: unknown[] = [];

function chain(result: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of [
    "from",
    "leftJoin",
    "orderBy",
    "limit",
    "offset",
    "groupBy",
    "returning",
  ]) {
    c[m] = vi.fn(() => c);
  }
  c.where = vi.fn((w: unknown) => {
    whereArgs.push(w);
    return c;
  });
  c.values = vi.fn((v: unknown) => {
    insertedValues.push(v);
    return c;
  });
  c.set = vi.fn((v: unknown) => {
    setValues.push(v);
    return c;
  });
  (c as { then: unknown }).then = (resolve: (v: unknown) => void) =>
    resolve(result);
  return c;
}

const dbMock = {
  select: vi.fn(() => chain(selectResults.shift() ?? [])),
  insert: vi.fn(() => chain(selectResults.shift() ?? [])),
  update: vi.fn(() => chain(selectResults.shift() ?? [])),
  delete: vi.fn(() => chain(selectResults.shift() ?? [])),
};

vi.mock("@grc/db", () => ({
  get db() {
    return dbMock;
  },
  grcBudget: { id: "b.id", name: "b.name", grcArea: "b.grc_area" },
  grcCostEntry: new Proxy({}, { get: (_t, p) => `ce.${String(p)}` }),
  grcTimeEntry: new Proxy({}, { get: (_t, p) => `te.${String(p)}` }),
  user: { id: "u.id", name: "u.name" },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  withAuditContext: vi.fn(
    async (_ctx: unknown, fn: (t: typeof dbMock) => Promise<unknown>) =>
      fn(dbMock),
  ),
  paginate: vi.fn((req: Request) => ({
    page: 1,
    limit: 20,
    offset: 0,
    searchParams: new URL(req.url).searchParams,
  })),
  paginatedResponse: vi.fn(
    (data: unknown[], total: number, page: number, limit: number) =>
      Response.json({ data, pagination: { page, limit, total } }),
  ),
  searchParamsToObject: (sp: URLSearchParams) => Object.fromEntries(sp),
  PaginationError: class PaginationError extends Error {},
}));

vi.mock("@/lib/budget/time-analysis", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/budget/time-analysis")
  >("@/lib/budget/time-analysis");
  return {
    ...actual,
    get departmentOf() {
      return departmentOfMock;
    },
    get hourlyRates() {
      return hourlyRatesMock;
    },
  };
});

const ctxWith = (roles: string[]) => ({
  session: { user: { id: "u1", email: "u1@example.com", name: "U" } },
  orgId: "org-1",
  userId: "u1",
  roles,
});

const json = async (res: Response) =>
  (await res.json()) as Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  selectResults.length = 0;
  whereArgs.length = 0;
  insertedValues.length = 0;
  setValues.length = 0;
  withAuthMock.mockResolvedValue(ctxWith(["admin"]));
});

describe("GET /budget/costs", () => {
  async function get(qs = "") {
    const { GET } = await import("@/app/api/v1/budget/costs/route");
    return (await GET(
      makeRequest(`http://localhost/api/v1/budget/costs${qs}`),
    )) as Response;
  }

  it("lists the cost entries with their budget's area and the total", async () => {
    selectResults.push(
      [{ id: "c1", grcArea: "isms", amount: "100.00" }],
      [{ value: 7 }],
    );
    const res = await get("?area=isms&category=tools&type=actual");
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.data).toEqual([
      { id: "c1", grcArea: "isms", amount: "100.00" },
    ]);
    expect(body.pagination).toMatchObject({ total: 7 });
    expect(withAuthMock).toHaveBeenCalledWith(
      "admin",
      "risk_manager",
      "auditor",
    );
  });

  it("rejects an unknown area with 422", async () => {
    const res = await get("?area=hr");
    expect(res.status).toBe(422);
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("passes the withAuth response through", async () => {
    withAuthMock.mockResolvedValue(new Response(null, { status: 401 }));
    expect((await get()).status).toBe(401);
  });
});

describe("POST /budget/time", () => {
  async function post(body: unknown) {
    const { POST } = await import("@/app/api/v1/budget/time/route");
    return (await POST(
      makeRequest("http://localhost/api/v1/budget/time", {
        method: "POST",
        body,
      }),
    )) as Response;
  }

  it("records the page's string hours with the caller's department", async () => {
    departmentOfMock.mockResolvedValue("ISMS");
    selectResults.push([{ id: "t1" }]);
    const res = await post({
      date: "2026-10-01",
      hours: "1.5",
      grcArea: "isms",
      description: "Risk workshop",
    });
    expect(res.status).toBe(201);
    expect(departmentOfMock).toHaveBeenCalledWith("org-1", "u1");
    expect(insertedValues[0]).toMatchObject({
      orgId: "org-1",
      userId: "u1",
      grcArea: "isms",
      department: "ISMS",
      hours: "1.5",
      date: "2026-10-01",
    });
  });

  it("keeps an explicitly given department", async () => {
    selectResults.push([{ id: "t1" }]);
    await post({
      date: "2026-10-01",
      hours: 2,
      grcArea: "audit",
      department: "Internal Audit",
    });
    expect(departmentOfMock).not.toHaveBeenCalled();
    expect(insertedValues[0]).toMatchObject({ department: "Internal Audit" });
  });

  it("rejects 30 hours with 422", async () => {
    const res = await post({
      date: "2026-10-01",
      hours: "30",
      grcArea: "isms",
    });
    expect(res.status).toBe(422);
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("refuses a viewer (role list excludes it)", async () => {
    withAuthMock.mockResolvedValue(new Response(null, { status: 403 }));
    const res = await post({ date: "2026-10-01", hours: 1, grcArea: "isms" });
    expect(res.status).toBe(403);
    const roles = withAuthMock.mock.calls[0] as string[];
    expect(roles).toContain("control_owner");
    expect(roles).not.toContain("viewer");
  });
});

describe("GET /budget/time", () => {
  async function get(qs = "") {
    const { GET } = await import("@/app/api/v1/budget/time/route");
    return (await GET(
      makeRequest(`http://localhost/api/v1/budget/time${qs}`),
    )) as Response;
  }

  it("lists entries with the total", async () => {
    selectResults.push([{ id: "t1", hours: "2.00" }], [{ value: 1 }]);
    const res = await get();
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.data).toEqual([{ id: "t1", hours: "2.00" }]);
  });

  it("restricts a non-owner role to its own entries", async () => {
    withAuthMock.mockResolvedValue(ctxWith(["control_owner"]));
    selectResults.push([], [{ value: 0 }]);
    await get();
    expect(JSON.stringify(whereArgs[0])).toContain("u1");
  });

  it("does not restrict the budget owner", async () => {
    selectResults.push([], [{ value: 0 }]);
    await get();
    expect(JSON.stringify(whereArgs[0])).not.toContain("u1");
  });

  it("rejects a reversed date range with 422", async () => {
    const res = await get("?from=2026-05-01&to=2026-01-01");
    expect(res.status).toBe(422);
  });
});

describe("GET /budget/time/department-analysis", () => {
  async function get(qs = "") {
    const { GET } =
      await import("@/app/api/v1/budget/time/department-analysis/route");
    return (await GET(
      makeRequest(
        `http://localhost/api/v1/budget/time/department-analysis${qs}`,
      ),
    )) as Response;
  }

  it("prices the hours per department", async () => {
    hourlyRatesMock.mockResolvedValue({
      byDepartment: new Map([["ISMS", 100]]),
      orgRate: 80,
    });
    selectResults.push([
      { department: "ISMS", grcArea: "isms", hours: "10" },
      { department: null, grcArea: "general", hours: "2" },
    ]);
    const res = await get();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: Array<{ department: string | null; calculatedCost: number }>;
    };
    expect(body.data).toEqual([
      expect.objectContaining({ department: "ISMS", calculatedCost: 1000 }),
      expect.objectContaining({ department: null, calculatedCost: 160 }),
    ]);
    expect(withAuthMock).toHaveBeenCalledWith(
      "admin",
      "risk_manager",
      "auditor",
    );
  });

  it("rejects an invalid date with 422", async () => {
    const res = await get("?from=yesterday");
    expect(res.status).toBe(422);
  });
});

describe("[OP-477] PATCH/DELETE /budget/time/:id", () => {
  const ID = "6a1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const params = { params: Promise.resolve({ id: ID }) };

  async function patch(body: unknown) {
    const { PATCH } = await import("@/app/api/v1/budget/time/[id]/route");
    return (await PATCH(
      makeRequest(`http://localhost/api/v1/budget/time/${ID}`, {
        method: "PATCH",
        body,
      }),
      params,
    )) as Response;
  }

  async function del() {
    const { DELETE } = await import("@/app/api/v1/budget/time/[id]/route");
    return (await DELETE(
      makeRequest(`http://localhost/api/v1/budget/time/${ID}`, {
        method: "DELETE",
      }),
      params,
    )) as Response;
  }

  it("lets the recording person correct hours, date and description", async () => {
    withAuthMock.mockResolvedValue(ctxWith(["control_owner"]));
    selectResults.push([{ id: ID, userId: "u1" }], [{ id: ID, hours: "3" }]);
    const res = await patch({
      hours: "3",
      date: "2026-10-02",
      description: "",
    });
    expect(res.status).toBe(200);
    expect(setValues[0]).toEqual({
      hours: "3",
      date: "2026-10-02",
      description: null,
    });
  });

  it("lets a budget owner correct the entry of another person", async () => {
    selectResults.push([{ id: ID, userId: "u2" }], [{ id: ID }]);
    const res = await patch({ grcArea: "audit" });
    expect(res.status).toBe(200);
    expect(setValues[0]).toEqual({ grcArea: "audit" });
  });

  it("hides the entry of another person from a recording role (404)", async () => {
    withAuthMock.mockResolvedValue(ctxWith(["control_owner"]));
    selectResults.push([{ id: ID, userId: "u2" }]);
    const res = await patch({ hours: 1 });
    expect(res.status).toBe(404);
    expect(dbMock.update).not.toHaveBeenCalled();
  });

  it("refuses an auditor, who sees every entry but changes none (403)", async () => {
    withAuthMock.mockResolvedValue(ctxWith(["auditor"]));
    selectResults.push([{ id: ID, userId: "u2" }]);
    const res = await del();
    expect(res.status).toBe(403);
    expect(dbMock.delete).not.toHaveBeenCalled();
  });

  it("rejects an empty change and an unknown field with 422", async () => {
    expect((await patch({})).status).toBe(422);
    expect((await patch({ userId: "u2" })).status).toBe(422);
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown entry", async () => {
    selectResults.push([]);
    expect((await del()).status).toBe(404);
  });

  it("deletes the own entry of the caller", async () => {
    withAuthMock.mockResolvedValue(ctxWith(["dpo"]));
    selectResults.push([{ id: ID, userId: "u1" }], []);
    const res = await del();
    expect(res.status).toBe(200);
    expect(dbMock.delete).toHaveBeenCalledTimes(1);
  });
});
