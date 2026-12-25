/**
 * [OP-471] The executive budget report: GET /budget/report/:year, its export
 * as a real PDF/XLSX file, and sending it by mail through the outbox.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeRequest, makeParams } from "./helpers/mock-context";

const withAuthMock = vi.fn();
const buildReportMock = vi.fn();
const enqueueEmailMock = vi.fn();
const selectResults: unknown[][] = [];

function chain(result: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ["from", "where", "limit", "orderBy"]) {
    c[m] = vi.fn(() => c);
  }
  (c as { then: unknown }).then = (resolve: (v: unknown) => void) =>
    resolve(result);
  return c;
}

const dbMock = { select: vi.fn(() => chain(selectResults.shift() ?? [])) };

vi.mock("@grc/db", () => ({
  get db() {
    return dbMock;
  },
  user: { id: "u.id", email: "u.email", name: "u.name", language: "u.lang" },
  organization: { id: "o.id", name: "o.name" },
  control: {},
  grcBudget: {},
  grcCostEntry: {},
  grcRoiCalculation: {},
  risk: {},
  riskTreatment: {},
  orgBranding: {},
}));

vi.mock("@grc/mail", () => ({
  get enqueueEmail() {
    return enqueueEmailMock;
  },
  MAIL_PRIORITY: { operational: 30 },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  searchParamsToObject: (sp: URLSearchParams) => Object.fromEntries(sp),
  PaginationError: class PaginationError extends Error {},
}));

vi.mock("@/lib/reporting", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/reporting")>("@/lib/reporting");
  return {
    ...actual,
    loadReportBranding: vi.fn(async () => ({
      orgName: "Example Org",
      primaryColor: "#1e3a5f",
      confidentialityNotice: null,
      logoFilePath: null,
    })),
  };
});

vi.mock("@/lib/budget/year-report", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/budget/year-report")
  >("@/lib/budget/year-report");
  return {
    ...actual,
    get buildBudgetYearReport() {
      return buildReportMock;
    },
  };
});

const AUTH = {
  session: {
    user: { id: "u1", email: "owner@example.com", name: "Owner" },
  },
  orgId: "org-1",
  userId: "u1",
};

const REPORT = {
  year: 2026,
  generatedAt: "2026-10-01T00:00:00.000Z",
  budgetId: "b1",
  budgetName: "GRC Budget 2026",
  budgetStatus: "approved",
  budgetCount: 3,
  currency: "EUR",
  totalBudget: 500000,
  totalActual: 310000,
  totalForecast: 520000,
  delta: 20000,
  deltaPercent: 4,
  unassignedActual: 1200,
  topInvestments: [
    {
      entityType: "control",
      entityId: "c1",
      entityTitle: "Backup",
      investmentCost: 18400,
      roiPercent: 100,
      method: "penalty_avoidance",
    },
  ],
  roniHighlight: {
    totalAle: 90000,
    topRisks: [{ title: "Ransomware", ale: 90000 }],
  },
  decisionMatrix: [
    {
      entityTitle: "Backup",
      cost: 18400,
      expectedBenefit: 36800,
      roniIfDeferred: 36800,
    },
    // [OP-481] A control: its risk reduction is not quantified.
    {
      entityTitle: "Firewall",
      cost: 900,
      expectedBenefit: null,
      roniIfDeferred: null,
    },
  ],
  costPerEmployee: 310,
  costAsRevenuePercent: 0.31,
  previousYear: { totalBudget: 450000, totalActual: 430000 },
};

beforeEach(() => {
  vi.clearAllMocks();
  selectResults.length = 0;
  withAuthMock.mockResolvedValue(AUTH);
  buildReportMock.mockResolvedValue(REPORT);
  enqueueEmailMock.mockResolvedValue({ enqueued: true, id: "d1" });
});

describe("GET /budget/report/:year", () => {
  async function get(year = "2026") {
    const { GET } = await import("@/app/api/v1/budget/report/[year]/route");
    return (await GET(
      makeRequest(`http://localhost/api/v1/budget/report/${year}`),
      { params: makeParams({ year }) },
    )) as Response;
  }

  it("serves the report in the page's shape", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: REPORT });
    expect(buildReportMock).toHaveBeenCalledWith("org-1", 2026, null);
  });

  it("answers 404 for a year without a budget", async () => {
    buildReportMock.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
  });

  it("rejects a year that is not one with 422", async () => {
    expect((await get("costs")).status).toBe(422);
    expect(buildReportMock).not.toHaveBeenCalled();
  });
});

describe("budgetReportDefinition", () => {
  it("states an unquantified benefit as not available, not as 0", async () => {
    const { budgetReportDefinition } = await import("@/lib/budget/year-report");
    const def = budgetReportDefinition(
      REPORT as Parameters<typeof budgetReportDefinition>[0],
      "de",
      {} as never,
    );
    const matrix = def.sections.find(
      (sec) =>
        sec.kind === "table" && sec.table.rows.some((r) => r[0] === "Firewall"),
    );
    expect(
      matrix && matrix.kind === "table" ? matrix.table.rows : [],
    ).toContainEqual(["Firewall", 900, "nicht verfügbar", "nicht verfügbar"]);
  });
});

describe("GET /budget/report/:year/export", () => {
  async function get(qs: string) {
    const { GET } =
      await import("@/app/api/v1/budget/report/[year]/export/route");
    return (await GET(
      makeRequest(`http://localhost/api/v1/budget/report/2026/export${qs}`),
      { params: makeParams({ year: "2026" }) },
    )) as Response;
  }

  it("renders a real PDF", async () => {
    const res = await get("?format=pdf&lang=en");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain(
      "grc-budget-report-2026.pdf",
    );
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });

  it("renders a real XLSX in the user's language when no lang is given", async () => {
    selectResults.push([{ language: "de" }]);
    const res = await get("?format=xlsx");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
    const bytes = new Uint8Array(await res.arrayBuffer());
    // XLSX is a zip archive.
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]);
    expect(dbMock.select).toHaveBeenCalledTimes(1);
  });

  it("rejects an unknown format with 422", async () => {
    expect((await get("?format=pptx")).status).toBe(422);
  });
});

describe("POST /budget/report/:year/send", () => {
  async function post(body?: unknown) {
    const { POST } =
      await import("@/app/api/v1/budget/report/[year]/send/route");
    return (await POST(
      makeRequest("http://localhost/api/v1/budget/report/2026/send", {
        method: "POST",
        body,
      }),
      { params: makeParams({ year: "2026" }) },
    )) as Response;
  }

  it("without recipients queues the report to the requesting user", async () => {
    // users by address, sender, organisation
    selectResults.push(
      [{ email: "owner@example.com", language: "en" }],
      [{ name: "Owner", language: "en" }],
      [{ name: "Example Org" }],
    );
    const res = await post();
    expect(res.status).toBe(202);
    expect(enqueueEmailMock).toHaveBeenCalledTimes(1);
    const params = enqueueEmailMock.mock.calls[0]?.[0] as {
      to: string;
      templateKey: string;
      locale: string;
      orgId: string;
      idempotencyKey: string;
      data: {
        bodyKey: string;
        bodyParams: Record<string, string | number>;
        actionUrl: string;
      };
    };
    expect(params).toMatchObject({
      to: "owner@example.com",
      templateKey: "budget_report_shared",
      locale: "en",
      orgId: "org-1",
    });
    expect(params.data.bodyKey).toBe("budget_report_shared");
    expect(params.data.bodyParams).toMatchObject({
      year: 2026,
      budgetName: "GRC Budget 2026",
      senderName: "Owner",
      totalBudget: "500,000.00 EUR",
      delta: "+20,000.00 EUR",
    });
    expect(params.data.actionUrl).toMatch(/\/budget\/report\/2026$/);
    const body = (await res.json()) as { data: { queued: number } };
    expect(body.data.queued).toBe(1);
  });

  it("formats each recipient's mail in their own language", async () => {
    selectResults.push(
      [{ email: "cfo@example.com", language: "de" }],
      [{ name: "Owner", language: "en" }],
      [{ name: "Example Org" }],
    );
    await post({ recipients: ["cfo@example.com", "board@example.org"] });
    const locales = enqueueEmailMock.mock.calls.map(
      (c) => (c[0] as { locale: string }).locale,
    );
    expect(locales).toEqual(["de", "en"]);
    const de = enqueueEmailMock.mock.calls[0]?.[0] as {
      data: { bodyParams: { totalBudget: string } };
    };
    expect(de.data.bodyParams.totalBudget).toBe("500.000,00 EUR");
    // Every send is its own message, never a duplicate of the last one.
    const keys = enqueueEmailMock.mock.calls.map(
      (c) => (c[0] as { idempotencyKey: string }).idempotencyKey,
    );
    expect(new Set(keys).size).toBe(2);
  });

  it("reports a suppressed address instead of claiming it was sent", async () => {
    selectResults.push([], [{ name: "Owner", language: "de" }], [{}]);
    enqueueEmailMock.mockResolvedValue({
      enqueued: false,
      reason: "suppressed",
    });
    const res = await post({ recipients: ["x@example.com"] });
    const body = (await res.json()) as {
      data: { queued: number; recipients: Array<{ status: string }> };
    };
    expect(body.data.queued).toBe(0);
    expect(body.data.recipients[0]?.status).toBe("suppressed");
  });

  it("rejects an invalid address with 422", async () => {
    const res = await post({ recipients: ["not-an-address"] });
    expect(res.status).toBe(422);
    expect(enqueueEmailMock).not.toHaveBeenCalled();
  });

  it("answers 404 for a year without a budget", async () => {
    buildReportMock.mockResolvedValue(null);
    expect((await post()).status).toBe(404);
    expect(enqueueEmailMock).not.toHaveBeenCalled();
  });

  it("requires a budget role", async () => {
    withAuthMock.mockResolvedValue(new Response(null, { status: 403 }));
    expect((await post()).status).toBe(403);
    expect(withAuthMock).toHaveBeenCalledWith("admin", "risk_manager");
  });
});
