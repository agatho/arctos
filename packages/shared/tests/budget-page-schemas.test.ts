// [OP-471] Schemas of the budget pages: matrix save, cost list, time
// tracking, report export and send.

import { describe, it, expect } from "vitest";
import {
  replaceBudgetLinesSchema,
  budgetCostListQuerySchema,
  recordBudgetTimeEntrySchema,
  budgetTimeQuerySchema,
  budgetReportExportQuerySchema,
  budgetReportSendSchema,
} from "../src/schemas";

const cell = (over: Record<string, unknown> = {}) => ({
  grcArea: "isms",
  costCategory: "tools",
  plannedAmount: "1200.50",
  q1Amount: "300",
  q2Amount: "300",
  q3Amount: "300",
  q4Amount: "300.5",
  ...over,
});

describe("replaceBudgetLinesSchema", () => {
  it("coerces the matrix page's string amounts to numbers", () => {
    const r = replaceBudgetLinesSchema.parse({ lines: [cell()] });
    expect(r.lines[0]?.plannedAmount).toBe(1200.5);
    expect(r.lines[0]?.q4Amount).toBe(300.5);
  });

  it("reads a cleared cell as 0", () => {
    const r = replaceBudgetLinesSchema.parse({
      lines: [cell({ plannedAmount: "", q1Amount: "" })],
    });
    expect(r.lines[0]?.plannedAmount).toBe(0);
    expect(r.lines[0]?.q1Amount).toBe(0);
  });

  it("accepts an empty matrix (clears the plan)", () => {
    expect(replaceBudgetLinesSchema.safeParse({ lines: [] }).success).toBe(
      true,
    );
  });

  it("rejects negative, non-numeric and oversized amounts", () => {
    for (const v of ["-1", "abc", "99999999999999"]) {
      expect(
        replaceBudgetLinesSchema.safeParse({
          lines: [cell({ plannedAmount: v })],
        }).success,
        v,
      ).toBe(false);
    }
  });

  it("rejects an unknown area or category", () => {
    expect(
      replaceBudgetLinesSchema.safeParse({ lines: [cell({ grcArea: "hr" })] })
        .success,
    ).toBe(false);
    expect(
      replaceBudgetLinesSchema.safeParse({
        lines: [cell({ costCategory: "travel" })],
      }).success,
    ).toBe(false);
  });

  it("rejects the same cell twice", () => {
    const r = replaceBudgetLinesSchema.safeParse({ lines: [cell(), cell()] });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toMatch(/Duplicate cell isms\/tools/);
  });

  it("caps the matrix at 100 cells", () => {
    const lines = Array.from({ length: 101 }, () => cell());
    expect(replaceBudgetLinesSchema.safeParse({ lines }).success).toBe(false);
  });
});

describe("budgetCostListQuerySchema", () => {
  it("accepts the page's filters and rejects unknown values", () => {
    expect(
      budgetCostListQuerySchema.safeParse({
        area: "erm",
        category: "external",
        type: "actual",
      }).success,
    ).toBe(true);
    expect(budgetCostListQuerySchema.safeParse({ area: "x" }).success).toBe(
      false,
    );
    expect(budgetCostListQuerySchema.safeParse({ type: "x" }).success).toBe(
      false,
    );
  });
});

describe("recordBudgetTimeEntrySchema", () => {
  it("coerces the time page's string hours", () => {
    const r = recordBudgetTimeEntrySchema.parse({
      date: "2026-10-01",
      hours: "1.5",
      grcArea: "general",
    });
    expect(r.hours).toBe(1.5);
  });

  it("rejects zero, more than 24 and non-numeric hours", () => {
    for (const hours of ["0", "25", "", "x"]) {
      expect(
        recordBudgetTimeEntrySchema.safeParse({
          date: "2026-10-01",
          hours,
          grcArea: "general",
        }).success,
        hours,
      ).toBe(false);
    }
  });
});

describe("budgetTimeQuerySchema", () => {
  it("rejects a range that ends before it starts", () => {
    expect(
      budgetTimeQuerySchema.safeParse({ from: "2026-02-01", to: "2026-01-01" })
        .success,
    ).toBe(false);
    expect(
      budgetTimeQuerySchema.safeParse({ from: "2026-01-01", to: "2026-02-01" })
        .success,
    ).toBe(true);
  });
});

describe("budgetReportExportQuerySchema", () => {
  it("defaults to PDF and accepts XLSX", () => {
    expect(budgetReportExportQuerySchema.parse({}).format).toBe("pdf");
    expect(budgetReportExportQuerySchema.parse({ format: "xlsx" }).format).toBe(
      "xlsx",
    );
    expect(
      budgetReportExportQuerySchema.safeParse({ format: "pptx" }).success,
    ).toBe(false);
  });
});

describe("budgetReportSendSchema", () => {
  it("accepts no recipients (send to the requester) and valid addresses", () => {
    expect(budgetReportSendSchema.safeParse({}).success).toBe(true);
    expect(
      budgetReportSendSchema.safeParse({ recipients: ["cfo@example.com"] })
        .success,
    ).toBe(true);
  });

  it("rejects invalid addresses, an empty list and more than 20", () => {
    expect(
      budgetReportSendSchema.safeParse({ recipients: ["nope"] }).success,
    ).toBe(false);
    expect(budgetReportSendSchema.safeParse({ recipients: [] }).success).toBe(
      false,
    );
    const many = Array.from({ length: 21 }, (_, i) => `u${i}@example.com`);
    expect(budgetReportSendSchema.safeParse({ recipients: many }).success).toBe(
      false,
    );
  });
});
