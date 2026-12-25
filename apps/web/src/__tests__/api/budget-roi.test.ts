/**
 * [OP-471] GET /budget/roi and POST /budget/roi/scenario — the ROI/RONI page
 * of the budget section.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeRequest } from "./helpers/mock-context";

const withAuthMock = vi.fn();
const roiDashboardMock = vi.fn();
const latestMock = vi.fn();
const titlesMock = vi.fn();
const currentRoniMock = vi.fn();

vi.mock("@grc/db", () => ({
  db: {},
  control: {},
  grcBudget: {},
  grcCostEntry: {},
  grcRoiCalculation: {},
  risk: {},
  riskTreatment: {},
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  PaginationError: class PaginationError extends Error {},
}));

vi.mock("@/lib/budget/roi-figures", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/budget/roi-figures")
  >("@/lib/budget/roi-figures");
  return {
    ...actual,
    get roiDashboard() {
      return roiDashboardMock;
    },
    get latestRoiCalculations() {
      return latestMock;
    },
    get entityTitles() {
      return titlesMock;
    },
    get currentOrgRoni() {
      return currentRoniMock;
    },
  };
});

const AUTH = {
  session: { user: { id: "u1", email: "u1@example.com", name: "U" } },
  orgId: "org-1",
  userId: "u1",
};

beforeEach(() => {
  vi.clearAllMocks();
  withAuthMock.mockResolvedValue(AUTH);
});

describe("GET /budget/roi", () => {
  it("serves the dashboard of the caller's organisation", async () => {
    roiDashboardMock.mockResolvedValue({ topRoi: [], totalRoni: 42 });
    const { GET } = await import("@/app/api/v1/budget/roi/route");
    const res = (await GET(
      makeRequest("http://localhost/api/v1/budget/roi"),
    )) as Response;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { topRoi: [], totalRoni: 42 } });
    expect(roiDashboardMock).toHaveBeenCalledWith("org-1");
  });

  it("passes the withAuth response through", async () => {
    withAuthMock.mockResolvedValue(new Response(null, { status: 401 }));
    const { GET } = await import("@/app/api/v1/budget/roi/route");
    const res = (await GET(
      makeRequest("http://localhost/api/v1/budget/roi"),
    )) as Response;
    expect(res.status).toBe(401);
    expect(roiDashboardMock).not.toHaveBeenCalled();
  });
});

describe("POST /budget/roi/scenario", () => {
  async function post(body: unknown) {
    const { POST } = await import("@/app/api/v1/budget/roi/scenario/route");
    return (await POST(
      makeRequest("http://localhost/api/v1/budget/roi/scenario", {
        method: "POST",
        body,
      }),
    )) as Response;
  }

  it("drops the lowest-ROI investments and reports the RONI increase", async () => {
    latestMock.mockResolvedValue([
      {
        entityType: "control",
        entityId: "c-high",
        investmentCost: 1000,
        riskReductionValue: 4000,
        roiPercent: 300,
        roniCfo: 5000,
        roniCiso: 5000,
        inherentAle: 5000,
        residualAle: 1000,
        calculationMethod: "ale_reduction",
      },
      {
        entityType: "control",
        entityId: "c-low",
        investmentCost: 1000,
        riskReductionValue: 1100,
        roiPercent: 10,
        roniCfo: 2000,
        roniCiso: 2000,
        inherentAle: 2000,
        residualAle: 900,
        calculationMethod: "ale_reduction",
      },
    ]);
    titlesMock.mockResolvedValue(new Map([["control:c-low", "Backup"]]));
    // [OP-481] The accepted-risk exposure, not the treatments' RONI sum.
    currentRoniMock.mockResolvedValue(7000);

    const res = await post({ cutPercent: 25 });
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as {
      data: {
        cutAmount: number;
        droppedTreatments: Array<{ entityId: string; entityTitle: string }>;
        currentRoni: number;
        newRoni: number;
        deltaRoni: number;
      };
    };
    expect(data.cutAmount).toBe(500);
    expect(data.droppedTreatments).toEqual([
      expect.objectContaining({ entityId: "c-low", entityTitle: "Backup" }),
    ]);
    expect(data.deltaRoni).toBe(1100);
    expect(data.currentRoni).toBe(7000);
    expect(data.newRoni).toBe(8100);
  });

  it("rejects a cut of 0 % with 422", async () => {
    const res = await post({ cutPercent: 0 });
    expect(res.status).toBe(422);
    expect(latestMock).not.toHaveBeenCalled();
  });
});
