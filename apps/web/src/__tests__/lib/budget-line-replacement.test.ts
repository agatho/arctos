// [OP-471] Replacing a budget's plan with the saved matrix.

import { describe, it, expect } from "vitest";
import { planLineReplacement } from "@/lib/budget/line-replacement";

const line = (
  id: string,
  grcArea: string,
  costCategory: string,
  plannedAmount: string,
  createdAt = "2026-01-01T00:00:00Z",
) => ({
  id,
  grcArea,
  costCategory,
  plannedAmount,
  q1Amount: null,
  q2Amount: null,
  q3Amount: null,
  q4Amount: null,
  createdAt,
});

const cell = (
  grcArea: string,
  costCategory: string,
  plannedAmount: number,
) => ({
  grcArea,
  costCategory,
  plannedAmount,
  q1Amount: 0,
  q2Amount: 0,
  q3Amount: 0,
  q4Amount: 0,
});

describe("planLineReplacement", () => {
  it("inserts a line for a new non-zero cell", () => {
    const plan = planLineReplacement([], [cell("isms", "tools", 1000)]);
    expect(plan.inserts).toEqual([
      {
        grcArea: "isms",
        costCategory: "tools",
        plannedAmount: "1000.00",
        q1Amount: "0.00",
        q2Amount: "0.00",
        q3Amount: "0.00",
        q4Amount: "0.00",
      },
    ]);
    expect(plan.updates).toEqual([]);
    expect(plan.deletes).toEqual([]);
  });

  it("updates the existing line in place when the amount changed", () => {
    const plan = planLineReplacement(
      [line("a", "isms", "tools", "500.00")],
      [cell("isms", "tools", 750.5)],
    );
    expect(plan.updates).toEqual([
      {
        id: "a",
        values: expect.objectContaining({ plannedAmount: "750.50" }),
      },
    ]);
    expect(plan.inserts).toEqual([]);
  });

  it("leaves an unchanged line alone", () => {
    const plan = planLineReplacement(
      [line("a", "isms", "tools", "500.00")],
      [cell("isms", "tools", 500)],
    );
    expect(plan).toMatchObject({
      inserts: [],
      updates: [],
      deletes: [],
      unchanged: 1,
    });
  });

  it("deletes a line whose cell was zeroed", () => {
    const plan = planLineReplacement(
      [line("a", "isms", "tools", "500.00")],
      [cell("isms", "tools", 0)],
    );
    expect(plan.deletes).toEqual(["a"]);
    expect(plan.inserts).toEqual([]);
  });

  it("deletes lines of cells the matrix no longer contains", () => {
    const plan = planLineReplacement(
      [line("a", "isms", "tools", "500.00"), line("b", "erm", "training", "1")],
      [cell("isms", "tools", 500)],
    );
    expect(plan.deletes).toEqual(["b"]);
  });

  it("keeps the oldest of duplicate lines and deletes the rest", () => {
    const plan = planLineReplacement(
      [
        line("new", "isms", "tools", "100", "2026-03-01T00:00:00Z"),
        line("old", "isms", "tools", "200", "2026-01-01T00:00:00Z"),
      ],
      [cell("isms", "tools", 300)],
    );
    expect(plan.updates.map((u) => u.id)).toEqual(["old"]);
    expect(plan.deletes).toEqual(["new"]);
  });

  it("does not insert all-zero cells", () => {
    const plan = planLineReplacement([], [cell("esg", "measures", 0)]);
    expect(plan.inserts).toEqual([]);
  });
});
