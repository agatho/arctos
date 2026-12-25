// [OP-474] Board report routes:
//   GET/POST /api/v1/financial-reporting/board-reports
//   GET/PUT/DELETE …/board-reports/:id
//   POST …/board-reports/:id/status
// Gateway (auth, module, roles), validation, not-found and the server-side
// status machine including the four-eyes rule on approval.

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
    boardReport: table(),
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
  return { and: noop, eq: noop, desc: noop, sql: noop };
});

const AUTH = { orgId: "org-1", userId: "user-1", session: { user: {} } };
const ID = "11111111-1111-4111-8111-111111111111";
const BASE = "http://localhost/api/v1/financial-reporting/board-reports";
const REPORT = {
  id: ID,
  orgId: "org-1",
  title: "Q3 2026",
  reportType: "quarterly",
  reportingPeriod: "2026-Q3",
  sections: [{ title: "Risks", content: "Three above appetite." }],
  status: "draft",
  createdBy: "user-2",
};

const list = () =>
  import("@/app/api/v1/financial-reporting/board-reports/route");
const item = () =>
  import("@/app/api/v1/financial-reporting/board-reports/[id]/route");
const status = () =>
  import("@/app/api/v1/financial-reporting/board-reports/[id]/status/route");

beforeEach(() => {
  mockDb = makeMockDb();
  h.withAuth.mockReset().mockResolvedValue(AUTH);
  h.requireModule.mockReset().mockResolvedValue(null);
});

describe("board reports — list and create", () => {
  it("lists reports with type and section count", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([REPORT]))
      .mockReturnValueOnce(chainable([{ total: 1 }]));
    const { GET } = await list();
    const res = await GET(makeRequest(BASE));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0]).toMatchObject({
      id: ID,
      type: "quarterly",
      sectionCount: 1,
    });
    expect(body.pagination.total).toBe(1);
    expect(h.requireModule).toHaveBeenCalledWith("reporting", "org-1", "GET");
  });

  it("answers 404 when the reporting module is disabled", async () => {
    h.requireModule.mockResolvedValue(new Response(null, { status: 404 }));
    const { GET } = await list();
    const res = await GET(makeRequest(BASE));
    expect(res.status).toBe(404);
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it("rejects an unknown status filter with 422", async () => {
    const { GET } = await list();
    const res = await GET(makeRequest(`${BASE}?status=secret`));
    expect(res.status).toBe(422);
  });

  it("creates a draft", async () => {
    mockDb.insert.mockReturnValueOnce(chainable([{ ...REPORT, sections: [] }]));
    const { POST } = await list();
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: {
          title: "Q4 2026",
          reportType: "quarterly",
          reportingPeriod: "2026-Q4",
        },
      }),
    );
    expect(res.status).toBe(201);
    expect(h.withAuth).toHaveBeenCalledWith(
      "admin",
      "risk_manager",
      "compliance_officer",
    );
  });

  it("passes a 403 from the role gate through", async () => {
    h.withAuth.mockResolvedValue(new Response(null, { status: 403 }));
    const { POST } = await list();
    const res = await POST(makeRequest(BASE, { method: "POST", body: {} }));
    expect(res.status).toBe(403);
  });

  it("rejects an invalid body with 422", async () => {
    const { POST } = await list();
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { title: "", reportingPeriod: "next quarter" },
      }),
    );
    expect(res.status).toBe(422);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });
});

describe("board reports — detail, edit, delete", () => {
  it("returns 404 for a report of another organisation", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const { GET } = await item();
    const res = await GET(makeRequest(`${BASE}/${ID}`), {
      params: makeParams({ id: ID }),
    });
    expect(res.status).toBe(404);
  });

  it("rejects a malformed id with 422", async () => {
    const { GET } = await item();
    const res = await GET(makeRequest(`${BASE}/x`), {
      params: makeParams({ id: "x" }),
    });
    expect(res.status).toBe(422);
  });

  it("edits a draft", async () => {
    mockDb.select.mockReturnValueOnce(chainable([REPORT]));
    mockDb.update.mockReturnValueOnce(chainable([{ ...REPORT, title: "New" }]));
    const { PUT } = await item();
    const res = await PUT(
      makeRequest(`${BASE}/${ID}`, { method: "PUT", body: { title: "New" } }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.title).toBe("New");
  });

  it("refuses to edit a report that left draft", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...REPORT, status: "approved" }]),
    );
    const { PUT } = await item();
    const res = await PUT(
      makeRequest(`${BASE}/${ID}`, { method: "PUT", body: { title: "New" } }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(409);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("refuses to delete a presented report", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...REPORT, status: "presented" }]),
    );
    const { DELETE } = await item();
    const res = await DELETE(
      makeRequest(`${BASE}/${ID}`, { method: "DELETE" }),
      {
        params: makeParams({ id: ID }),
      },
    );
    expect(res.status).toBe(409);
  });

  it("deletes a draft", async () => {
    mockDb.select.mockReturnValueOnce(chainable([REPORT]));
    const { DELETE } = await item();
    const res = await DELETE(
      makeRequest(`${BASE}/${ID}`, { method: "DELETE" }),
      {
        params: makeParams({ id: ID }),
      },
    );
    expect(res.status).toBe(200);
    expect(mockDb.delete).toHaveBeenCalled();
  });
});

describe("board reports — status machine", () => {
  const post = async (body: unknown, row: unknown = REPORT) => {
    mockDb.select.mockReturnValueOnce(chainable(row ? [row] : []));
    mockDb.update.mockReturnValueOnce(
      chainable([{ ...REPORT, ...(body as object) }]),
    );
    const { POST } = await status();
    return POST(makeRequest(`${BASE}/${ID}/status`, { method: "POST", body }), {
      params: makeParams({ id: ID }),
    });
  };

  it("submits a draft for review", async () => {
    const res = await post({ status: "in_review" });
    expect(res.status).toBe(200);
  });

  it("refuses to review a report without sections", async () => {
    const res = await post(
      { status: "in_review" },
      { ...REPORT, sections: [] },
    );
    expect(res.status).toBe(409);
  });

  it("refuses to skip review", async () => {
    const res = await post({ status: "approved" });
    expect(res.status).toBe(409);
  });

  it("does not let the author approve", async () => {
    const res = await post(
      { status: "approved" },
      { ...REPORT, status: "in_review", createdBy: "user-1" },
    );
    expect(res.status).toBe(409);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("lets a second person approve", async () => {
    const res = await post(
      { status: "approved" },
      { ...REPORT, status: "in_review" },
    );
    expect(res.status).toBe(200);
  });

  it("needs presentedTo to record a presentation", async () => {
    const res = await post(
      { status: "presented" },
      { ...REPORT, status: "approved" },
    );
    expect(res.status).toBe(422);
  });

  it("answers 404 for an unknown report", async () => {
    const res = await post({ status: "in_review" }, null);
    expect(res.status).toBe(404);
  });
});
