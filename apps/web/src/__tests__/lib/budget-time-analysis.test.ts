// [OP-471] Department analysis of recorded hours.

import { describe, it, expect, vi } from "vitest";

vi.mock("@grc/db", () => ({
  db: {},
  grcCostEntry: {},
  userOrganizationRole: {},
}));

import { buildDepartmentAnalysis } from "@/lib/budget/time-analysis";

describe("buildDepartmentAnalysis", () => {
  const rates = {
    byDepartment: new Map([["ISMS", 95]]),
    orgRate: 90,
  };

  it("sums hours per department and area and prices them", () => {
    const rows = buildDepartmentAnalysis(
      [
        { department: "ISMS", grcArea: "isms", hours: 6 },
        { department: "ISMS", grcArea: "audit", hours: 2 },
        { department: "Legal", grcArea: "dpms", hours: 3 },
      ],
      rates,
    );
    expect(rows[0]).toMatchObject({
      department: "ISMS",
      totalHours: 8,
      hourlyRate: 95,
      rateSource: "department",
      calculatedCost: 760,
    });
    expect(rows[0]?.areas.isms).toBe(6);
    expect(rows[0]?.areas.audit).toBe(2);
    expect(rows[0]?.areas.erm).toBe(0);
    // Legal books no rate of its own: the organisation's average applies.
    expect(rows[1]).toMatchObject({
      department: "Legal",
      hourlyRate: 90,
      rateSource: "organisation",
      calculatedCost: 270,
    });
  });

  it("keeps hours of users without a department in their own row", () => {
    const rows = buildDepartmentAnalysis(
      [
        { department: null, grcArea: "general", hours: 1 },
        { department: "  ", grcArea: "general", hours: 1 },
      ],
      rates,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ department: null, totalHours: 2 });
  });

  it("prices nothing when the organisation books no rates", () => {
    const rows = buildDepartmentAnalysis(
      [{ department: "ISMS", grcArea: "isms", hours: 4 }],
      { byDepartment: new Map(), orgRate: null },
    );
    expect(rows[0]).toMatchObject({
      hourlyRate: 0,
      rateSource: "none",
      calculatedCost: 0,
    });
  });
});
