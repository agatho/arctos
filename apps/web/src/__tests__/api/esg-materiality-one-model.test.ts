// [OP-536] The materiality list and its create dialog wrote
// materiality_assessment, while the detail page, the topics, votes, finalize
// and the dashboard read esg_materiality_assessment: a year created in the UI
// showed in the list and answered 404 on its detail page. These tests pin the
// list, the create flow and the detail on one table, and the status
// transitions of PUT /esg/materiality/[year].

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

// One distinguishable stub per table, so a test can tell which table a
// query ran against.
const tables = new Map<string, Record<string, unknown>>();
function tableStub(name: string): Record<string, unknown> {
  let t = tables.get(name);
  if (!t) {
    t = new Proxy(
      { __table: name },
      {
        get: (target, p) =>
          p === "__table"
            ? target.__table
            : typeof p === "symbol"
              ? undefined
              : `${name}.${String(p)}`,
      },
    );
    tables.set(name, t);
  }
  return t;
}

vi.mock(
  "@grc/db",
  () =>
    new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "db") return mockDb;
          if (prop === "__esModule") return true;
          if (typeof prop === "symbol") return undefined;
          return tableStub(String(prop));
        },
        has: (_t, prop) => typeof prop === "string",
      },
    ),
);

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
  paginate: () => ({ page: 1, limit: 50, offset: 0 }),
  paginatedResponse: (
    data: unknown[],
    total: number,
    page: number,
    limit: number,
  ) => Response.json({ data, pagination: { total, page, limit } }),
}));

vi.mock("drizzle-orm", () => {
  const op = (name: string) =>
    vi.fn((...args: unknown[]) => ({ op: name, args }));
  return {
    eq: op("eq"),
    and: op("and"),
    desc: op("desc"),
    count: op("count"),
  };
});

const LIST_ROUTE = "../../app/api/v1/esg/materiality/route";
const YEAR_ROUTE = "../../app/api/v1/esg/materiality/[year]/route";
const BASE = "http://localhost/api/v1/esg/materiality";

/** The table a chainable's `from()` was called with. */
function fromTable(chain: ReturnType<typeof chainable>): string | undefined {
  const from = chain.from as ReturnType<typeof vi.fn>;
  const arg = from.mock.calls[0]?.[0] as { __table?: string } | undefined;
  return arg?.__table;
}

beforeEach(() => {
  mockDb = makeMockDb();
  withAuthMock = vi.fn().mockResolvedValue({
    session: { user: { id: "u1", name: "Dana Doe" } },
    orgId: "o1",
    userId: "u1",
  });
  withAuditCtxMock = vi.fn(
    async (_ctx: unknown, fn: (tx: MockDb) => Promise<unknown>) => fn(mockDb),
  );
  requireModuleMock = vi.fn().mockResolvedValue(undefined);
});

describe("GET /esg/materiality (list)", () => {
  it("lists esg_materiality_assessment, the table the detail page reads", async () => {
    const rows = chainable([
      { id: "a1", reportingYear: 2026, status: "draft" },
    ]);
    const total = chainable([{ total: 1 }]);
    mockDb.select.mockReturnValueOnce(rows).mockReturnValueOnce(total);
    const { GET } = await import(LIST_ROUTE);
    const res = (await GET(makeRequest(BASE))) as Response;
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0].reportingYear).toBe(2026);
    expect(fromTable(rows)).toBe("esgMaterialityAssessment");
    expect(fromTable(total)).toBe("esgMaterialityAssessment");
  });

  it("answers 404 when the module is disabled", async () => {
    requireModuleMock.mockResolvedValueOnce(
      Response.json({ error: "Module not enabled" }, { status: 404 }),
    );
    const { GET } = await import(LIST_ROUTE);
    const res = (await GET(makeRequest(BASE))) as Response;
    expect(res.status).toBe(404);
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});

describe("POST /esg/materiality (create)", () => {
  async function post(body: unknown) {
    const { POST } = await import(LIST_ROUTE);
    return (await POST(
      makeRequest(BASE, { method: "POST", body }),
    )) as Response;
  }

  it("creates the year in esg_materiality_assessment as a draft", async () => {
    const existing = chainable([]);
    mockDb.select.mockReturnValueOnce(existing);
    const insertChain = chainable([
      { id: "a1", orgId: "o1", reportingYear: 2026, status: "draft" },
    ]);
    mockDb.insert.mockReturnValueOnce(insertChain);

    const res = await post({ reportingYear: 2026 });
    expect(res.status).toBe(201);
    expect((await res.json()).data.reportingYear).toBe(2026);

    expect(fromTable(existing)).toBe("esgMaterialityAssessment");
    const target = mockDb.insert.mock.calls[0][0] as { __table: string };
    expect(target.__table).toBe("esgMaterialityAssessment");
    const values = (insertChain.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(values).toEqual({
      orgId: "o1",
      reportingYear: 2026,
      status: "draft",
      createdBy: "u1",
    });
    expect(withAuditCtxMock).toHaveBeenCalledTimes(1);
  });

  it("answers 409 for a year that already exists, without inserting", async () => {
    mockDb.select.mockReturnValueOnce(chainable([{ id: "a1" }]));
    const res = await post({ reportingYear: 2026 });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("materiality_year_exists");
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("rejects a body without a valid reporting year with 422", async () => {
    const res = await post({ reportingPeriodYear: 2026 });
    expect(res.status).toBe(422);
    expect(mockDb.select).not.toHaveBeenCalled();
    expect(mockDb.insert).not.toHaveBeenCalled();
  });
});

describe("GET /esg/materiality/[year] (detail)", () => {
  it("finds a year created through POST, in the same table", async () => {
    const assessment = chainable([
      { id: "a1", orgId: "o1", reportingYear: 2026, status: "draft" },
    ]);
    const topics = chainable([]);
    mockDb.select.mockReturnValueOnce(assessment).mockReturnValueOnce(topics);
    const { GET } = await import(YEAR_ROUTE);
    const res = (await GET(makeRequest(`${BASE}/2026`), {
      params: makeParams({ year: "2026" }),
    })) as Response;
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      reportingYear: 2026,
      topics: [],
    });
    expect(fromTable(assessment)).toBe("esgMaterialityAssessment");
    expect(fromTable(topics)).toBe("esgMaterialityTopic");
  });
});

describe("PUT /esg/materiality/[year] (status transitions)", () => {
  async function put(status: string, current?: string) {
    if (current !== undefined) {
      mockDb.select.mockReturnValueOnce(
        chainable([{ id: "a1", status: current }]),
      );
    } else {
      mockDb.select.mockReturnValueOnce(chainable([]));
    }
    const { PUT } = await import(YEAR_ROUTE);
    return (await PUT(
      makeRequest(`${BASE}/2026`, { method: "PUT", body: { status } }),
      { params: makeParams({ year: "2026" }) },
    )) as Response;
  }

  it("starts a draft: draft -> in_progress", async () => {
    const upd = chainable([{ id: "a1", status: "in_progress" }]);
    mockDb.update.mockReturnValueOnce(upd);
    const res = await put("in_progress", "draft");
    expect(res.status).toBe(200);
    const set = (upd.set as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(set.status).toBe("in_progress");
    expect(set.startedAt).toBeInstanceOf(Date);
  });

  it("returns a running assessment to draft: in_progress -> draft", async () => {
    mockDb.update.mockReturnValueOnce(
      chainable([{ id: "a1", status: "draft" }]),
    );
    const res = await put("draft", "in_progress");
    expect(res.status).toBe(200);
  });

  it("does not accept `completed`: only finalize computes and sets it", async () => {
    const res = await put("completed", "in_progress");
    expect(res.status).toBe(422);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("does not reopen a completed assessment", async () => {
    const res = await put("in_progress", "completed");
    expect(res.status).toBe(422);
    expect((await res.json()).error).toContain("Invalid status transition");
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("does not re-start a running assessment", async () => {
    const res = await put("in_progress", "in_progress");
    expect(res.status).toBe(422);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("answers 404 for a year without an assessment", async () => {
    const res = await put("in_progress");
    expect(res.status).toBe(404);
    expect(mockDb.update).not.toHaveBeenCalled();
  });
});
