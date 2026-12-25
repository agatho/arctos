// [OP-473] ESG annual report under /api/v1/esg/report/[year]/…:
// workflow actions (submit, approve, revert, publish), the gap list, the
// per-standard completeness and the PDF export.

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
let loadCompletenessMock: ReturnType<typeof vi.fn>;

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

vi.mock("@/lib/esg-report-completeness", () => ({
  get loadEsrsCompleteness() {
    return loadCompletenessMock;
  },
}));

vi.mock("drizzle-orm", () => {
  const op = (name: string) =>
    vi.fn((...args: unknown[]) => ({ op: name, args }));
  return {
    eq: op("eq"),
    and: op("and"),
    gte: op("gte"),
    lte: op("lte"),
  };
});

const BASE = "http://localhost/api/v1/esg/report/2025";
const ROUTE_DIR = "../../app/api/v1/esg/report/[year]";

const COMPLETENESS = {
  reportingYear: 2025,
  materialityComplete: true,
  materialTopics: ["E1"],
  totalMandatory: 4,
  covered: 3,
  completenessPercent: 75,
  byStandard: [
    {
      standard: "E1",
      totalDatapoints: 4,
      coveredDatapoints: 3,
      percentage: 75,
    },
  ],
  gaps: [
    {
      datapointId: "dp4",
      datapointCode: "E1-6-02",
      datapointName: "Scope 2 emissions",
      datapointNameEn: "Scope 2 emissions",
      datapointNameDe: "Scope-2-Emissionen",
      standard: "E1",
      issue: "no_value",
    },
  ],
};

function report(status: string, over: Record<string, unknown> = {}) {
  return {
    id: "r1",
    orgId: "o1",
    reportingYear: 2025,
    status,
    completenessPercent: 50,
    approvedBy: null,
    approvedAt: null,
    ...over,
  };
}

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
  loadCompletenessMock = vi.fn().mockResolvedValue(COMPLETENESS);
});

async function action(name: string, year = "2025") {
  const { POST } = await import(`${ROUTE_DIR}/${name}/route`);
  return (await POST(makeRequest(`${BASE}/${name}`, { method: "POST" }), {
    params: makeParams({ year }),
  })) as Response;
}

describe("POST /esg/report/:year/submit", () => {
  it("creates the draft row and moves it to in_review when none exists", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const insertChain = chainable([report("in_review")]);
    mockDb.insert.mockReturnValueOnce(insertChain);
    const res = await action("submit");
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe("in_review");
    const values = (insertChain.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(values).toMatchObject({
      orgId: "o1",
      reportingYear: 2025,
      status: "in_review",
      completenessPercent: 75,
    });
  });

  it("moves an existing draft to in_review and records completeness", async () => {
    mockDb.select.mockReturnValueOnce(chainable([report("draft")]));
    const updateChain = chainable([report("in_review")]);
    mockDb.update.mockReturnValueOnce(updateChain);
    const res = await action("submit");
    expect(res.status).toBe(200);
    const set = (updateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(set).toMatchObject({
      status: "in_review",
      completenessPercent: 75,
      approvedBy: null,
    });
  });

  it("is open to ESG contributors but not to viewers", async () => {
    mockDb.select.mockReturnValueOnce(chainable([report("draft")]));
    mockDb.update.mockReturnValueOnce(chainable([report("in_review")]));
    await action("submit");
    expect(withAuthMock).toHaveBeenCalledWith(
      "admin",
      "esg_manager",
      "esg_contributor",
      "risk_manager",
    );
  });

  it("refuses to submit a report that is already in review", async () => {
    mockDb.select.mockReturnValueOnce(chainable([report("in_review")]));
    const res = await action("submit");
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe("Invalid status transition");
    expect(body.from).toBe("in_review");
    expect(mockDb.update).not.toHaveBeenCalled();
  });
});

describe("POST /esg/report/:year/approve", () => {
  it("approves a report in review and records the approver", async () => {
    mockDb.select.mockReturnValueOnce(chainable([report("in_review")]));
    const updateChain = chainable([report("approved", { approvedBy: "u1" })]);
    mockDb.update.mockReturnValueOnce(updateChain);
    const res = await action("approve");
    expect(res.status).toBe(200);
    const set = (updateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(set.status).toBe("approved");
    expect(set.approvedBy).toBe("u1");
    expect(set.approvedAt).toBeInstanceOf(Date);
    // Approval does not recompute completeness.
    expect(loadCompletenessMock).not.toHaveBeenCalled();
  });

  it("requires the ESG manager or admin role", async () => {
    withAuthMock.mockResolvedValueOnce(
      Response.json({ error: "Forbidden" }, { status: 403 }),
    );
    const res = await action("approve");
    expect(res.status).toBe(403);
    expect(withAuthMock).toHaveBeenCalledWith("admin", "esg_manager");
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it("answers 404 when the year has no report", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const res = await action("approve");
    expect(res.status).toBe(404);
  });

  it("refuses to approve a draft", async () => {
    mockDb.select.mockReturnValueOnce(chainable([report("draft")]));
    const res = await action("approve");
    expect(res.status).toBe(422);
  });

  it("answers 409 when the status changed concurrently", async () => {
    mockDb.select.mockReturnValueOnce(chainable([report("in_review")]));
    mockDb.update.mockReturnValueOnce(chainable([]));
    const res = await action("approve");
    expect(res.status).toBe(409);
  });
});

describe("POST /esg/report/:year/revert and /publish", () => {
  it("reverts an approved report to draft and clears the approval", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([report("approved", { approvedBy: "u2" })]),
    );
    const updateChain = chainable([report("draft")]);
    mockDb.update.mockReturnValueOnce(updateChain);
    const res = await action("revert");
    expect(res.status).toBe(200);
    const set = (updateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(set).toMatchObject({
      status: "draft",
      approvedBy: null,
      approvedAt: null,
    });
  });

  it("publishes an approved report and freezes the completeness", async () => {
    mockDb.select.mockReturnValueOnce(chainable([report("approved")]));
    const updateChain = chainable([report("published")]);
    mockDb.update.mockReturnValueOnce(updateChain);
    const res = await action("publish");
    expect(res.status).toBe(200);
    const set = (updateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(set).toMatchObject({ status: "published", completenessPercent: 75 });
  });

  it("does not reopen a published report", async () => {
    mockDb.select.mockReturnValueOnce(chainable([report("published")]));
    const res = await action("revert");
    expect(res.status).toBe(422);
  });

  it("rejects an invalid year with 422", async () => {
    const res = await action("publish", "20x5");
    expect(res.status).toBe(422);
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it("answers 404 when the module is disabled", async () => {
    requireModuleMock.mockResolvedValueOnce(
      Response.json({ error: "Module not enabled" }, { status: 404 }),
    );
    const res = await action("publish");
    expect(res.status).toBe(404);
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});

describe("GET /esg/report/:year/gaps", () => {
  async function gaps(year = "2025") {
    const { GET } = await import(`${ROUTE_DIR}/gaps/route`);
    return (await GET(makeRequest(`${BASE}/gaps`), {
      params: makeParams({ year }),
    })) as Response;
  }

  it("returns the gap list and what it was measured against", async () => {
    const res = await gaps();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual(COMPLETENESS.gaps);
    expect(body.meta).toMatchObject({
      materialTopics: ["E1"],
      totalMandatoryDatapoints: 4,
      coveredDatapoints: 3,
      completenessPercent: 75,
    });
    expect(loadCompletenessMock).toHaveBeenCalledWith("o1", 2025);
  });

  it("rejects an invalid year with 422", async () => {
    const res = await gaps("abc");
    expect(res.status).toBe(422);
    expect(loadCompletenessMock).not.toHaveBeenCalled();
  });

  it("answers 404 when the module is disabled", async () => {
    requireModuleMock.mockResolvedValueOnce(
      Response.json({ error: "Module not enabled" }, { status: 404 }),
    );
    const res = await gaps();
    expect(res.status).toBe(404);
  });
});

describe("GET /esg/report/:year/completeness", () => {
  async function completeness() {
    const { GET } = await import(`${ROUTE_DIR}/completeness/route`);
    return (await GET(makeRequest(`${BASE}/completeness`), {
      params: makeParams({ year: "2025" }),
    })) as Response;
  }

  it("returns the per-standard breakdown and stores the percentage", async () => {
    mockDb.select.mockReturnValueOnce(chainable([report("draft")]));
    const updateChain = chainable([]);
    mockDb.update.mockReturnValueOnce(updateChain);
    const res = await completeness();
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.byStandard).toEqual(COMPLETENESS.byStandard);
    expect(data.completenessPercent).toBe(75);
    expect(data.report.id).toBe("r1");
    expect(
      (updateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0],
    ).toEqual({ completenessPercent: 75 });
  });

  it("keeps the figure a published report was disclosed with", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([report("published", { completenessPercent: 60 })]),
    );
    const res = await completeness();
    const { data } = await res.json();
    expect(data.completenessPercent).toBe(60);
    expect(mockDb.update).not.toHaveBeenCalled();
  });
});

describe("GET /esg/report/:year/export?format=pdf", () => {
  async function exportReport(query: string) {
    const { GET } = await import(`${ROUTE_DIR}/export/route`);
    return (await GET(makeRequest(`${BASE}/export${query}`), {
      params: makeParams({ year: "2025" }),
    })) as Response;
  }

  function queueExportReads() {
    mockDb.select
      // assessment
      .mockReturnValueOnce(chainable([{ id: "a1", status: "completed" }]))
      // topics
      .mockReturnValueOnce(
        chainable([
          {
            id: "t1",
            esrsStandard: "E1",
            topicName: "Climate change",
            impactScore: "8.00",
            financialScore: "7.00",
            isMaterial: true,
          },
        ]),
      )
      // metrics
      .mockReturnValueOnce(
        chainable([
          {
            id: "m1",
            name: "Scope 1",
            unit: "tCO2e",
            datapointCode: "E1-6-01",
            esrsStandard: "E1",
          },
        ]),
      )
      // measurements
      .mockReturnValueOnce(
        chainable([
          {
            id: "x1",
            metricId: "m1",
            periodStart: "2025-01-01",
            periodEnd: "2025-12-31",
            value: "120.5000",
            unit: "tCO2e",
            dataQuality: "measured",
            verifiedAt: null,
          },
        ]),
      )
      // targets
      .mockReturnValueOnce(chainable([]))
      // annual report row inside the audit context
      .mockReturnValueOnce(chainable([report("approved")]))
      // organization name (pdf only)
      .mockReturnValueOnce(chainable([{ name: "Example Holding" }]));
  }

  it("renders a real PDF", async () => {
    queueExportReads();
    const res = await exportReport("?format=pdf&lang=en");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain(
      "esrs-report-2025.pdf",
    );
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });

  it("keeps JSON as the default format", async () => {
    queueExportReads();
    const res = await exportReport("");
    expect(res.headers.get("content-type")).toContain("application/json");
    const { data } = await res.json();
    expect(data.meta.kind).toBe("preview");
    expect(data.measurements).toHaveLength(1);
  });

  it("rejects an unknown format with 422", async () => {
    const res = await exportReport("?format=docx");
    expect(res.status).toBe(422);
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});
