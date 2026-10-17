import { describe, it, expect } from "vitest";
import {
  budgetIdParam,
  mergeAreaCategory,
  round2,
} from "@/lib/budget/year-budget";

/**
 * [OP-347] The pure parts of the budget rules. The database parts
 * (resolveYearBudget, budgetTreeIds, the two aggregations) were verified
 * against the demo data when the defect was fixed -- see the register entry.
 */

describe("mergeAreaCategory", () => {
  it("keeps a cost that has no plan line instead of dropping it", () => {
    const planned = new Map([["isms|tools", 90000]]);
    const actual = new Map([
      ["isms|tools", 28200],
      ["isms|external", 12500],
    ]);
    expect(mergeAreaCategory(planned, actual)).toEqual([
      { grcArea: "isms", costCategory: "external", values: [0, 12500] },
      { grcArea: "isms", costCategory: "tools", values: [90000, 28200] },
    ]);
  });

  it("keeps a plan line nobody has spent against yet", () => {
    const planned = new Map([["erm|personnel", 90000]]);
    expect(mergeAreaCategory(planned, new Map())).toEqual([
      { grcArea: "erm", costCategory: "personnel", values: [90000, 0] },
    ]);
  });

  it("does not mix areas that plan the same category", () => {
    // The old comparison attached one category total to every area that
    // planned that category, so the same euro counted once per area.
    const planned = new Map([
      ["isms|personnel", 220000],
      ["erm|personnel", 90000],
    ]);
    const actual = new Map([["erm|personnel", 3600]]);
    const rows = mergeAreaCategory(planned, actual);
    expect(rows.find((r) => r.grcArea === "isms")?.values).toEqual([220000, 0]);
    expect(rows.find((r) => r.grcArea === "erm")?.values).toEqual([
      90000, 3600,
    ]);
  });
});

describe("budgetIdParam", () => {
  const req = (q: string) =>
    new Request(`http://x/api/v1/budget/2026/vs-actual${q}`);

  it("reads a UUID", () => {
    expect(
      budgetIdParam(req("?budgetId=d0000000-0000-0000-0000-000000000004")),
    ).toBe("d0000000-0000-0000-0000-000000000004");
  });

  it("ignores anything that is not a UUID", () => {
    expect(budgetIdParam(req("?budgetId=1%20OR%201=1"))).toBeNull();
    expect(budgetIdParam(req(""))).toBeNull();
  });
});

describe("round2", () => {
  it("rounds to cents", () => {
    expect(round2(13.946)).toBe(13.95);
    expect(round2(1234.567)).toBe(1234.57);
  });
});
