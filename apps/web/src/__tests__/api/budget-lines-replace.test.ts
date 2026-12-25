/**
 * [OP-471] PUT /api/v1/budget/:year/lines — the matrix page saves the whole
 * plan; the route replaces the budget's lines in one transaction and refuses
 * to touch a budget that is no longer a draft.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeRequest, makeParams } from "./helpers/mock-context";

const withAuthMock = vi.fn();
const resolveYearBudgetMock = vi.fn();
const selectResults: unknown[][] = [];
const calls = {
  delete: vi.fn(),
  update: vi.fn(),
  insert: vi.fn(),
};

function chain(result: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of [
    "from",
    "where",
    "orderBy",
    "limit",
    "offset",
    "for",
    "set",
    "values",
    "returning",
  ]) {
    c[m] = vi.fn(() => c);
  }
  (c as { then: unknown }).then = (resolve: (v: unknown) => void) =>
    resolve(result);
  return c;
}

const tx = {
  select: vi.fn(() => chain(selectResults.shift() ?? [])),
  delete: vi.fn((t: unknown) => {
    calls.delete(t);
    return chain([]);
  }),
  update: vi.fn(() => {
    const c = chain([]);
    c.set = vi.fn((v: unknown) => {
      calls.update(v);
      return c;
    });
    return c;
  }),
  insert: vi.fn(() => {
    const c = chain([]);
    c.values = vi.fn((v: unknown) => {
      calls.insert(v);
      return c;
    });
    return c;
  }),
};

vi.mock("@grc/db", () => ({
  db: {},
  grcBudget: { id: "grc_budget.id", status: "grc_budget.status" },
  grcBudgetLine: {
    id: "grc_budget_line.id",
    budgetId: "grc_budget_line.budget_id",
    grcArea: "grc_budget_line.grc_area",
    costCategory: "grc_budget_line.cost_category",
  },
  grcAreaEnum: { enumValues: [] },
  costCategoryEnum: { enumValues: [] },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  withAuditContext: vi.fn(
    async (_ctx: unknown, fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  ),
  paginate: vi.fn(),
  paginatedResponse: vi.fn(),
  PaginationError: class PaginationError extends Error {},
}));

vi.mock("@/lib/budget/year-budget", () => ({
  get resolveYearBudget() {
    return resolveYearBudgetMock;
  },
  budgetIdParam: () => null,
}));

const AUTH = {
  session: { user: { id: "u1", email: "u1@example.com", name: "U" } },
  orgId: "org-1",
  userId: "u1",
};
const BUDGET = { id: "b1", status: "draft", parentBudgetId: null };

const cell = (
  grcArea: string,
  costCategory: string,
  plannedAmount: string,
) => ({
  grcArea,
  costCategory,
  plannedAmount,
  q1Amount: "0",
  q2Amount: "0",
  q3Amount: "0",
  q4Amount: "0",
});

async function put(body: unknown, year = "2026") {
  const { PUT } = await import("@/app/api/v1/budget/[year]/lines/route");
  return (await PUT(
    makeRequest(`http://localhost/api/v1/budget/${year}/lines`, {
      method: "PUT",
      body,
    }),
    { params: makeParams({ year }) },
  )) as Response;
}

describe("PUT /budget/:year/lines", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectResults.length = 0;
    withAuthMock.mockResolvedValue(AUTH);
    resolveYearBudgetMock.mockResolvedValue(BUDGET);
  });

  it("passes the withAuth response through", async () => {
    withAuthMock.mockResolvedValue(new Response(null, { status: 403 }));
    const res = await put({ lines: [] });
    expect(res.status).toBe(403);
    expect(resolveYearBudgetMock).not.toHaveBeenCalled();
  });

  it("asks for the budget roles", async () => {
    await put({ lines: [] });
    expect(withAuthMock).toHaveBeenCalledWith("admin", "risk_manager");
  });

  it("rejects an invalid year with 422", async () => {
    const res = await put({ lines: [] }, "1999");
    expect(res.status).toBe(422);
  });

  it("rejects a negative amount with 422", async () => {
    const res = await put({ lines: [cell("isms", "tools", "-5")] });
    expect(res.status).toBe(422);
    expect(tx.select).not.toHaveBeenCalled();
  });

  it("answers 404 without a budget for the year", async () => {
    resolveYearBudgetMock.mockResolvedValue(null);
    const res = await put({ lines: [] });
    expect(res.status).toBe(404);
  });

  it("refuses to overwrite an approved budget with 409", async () => {
    resolveYearBudgetMock.mockResolvedValue({ ...BUDGET, status: "approved" });
    const res = await put({ lines: [cell("isms", "tools", "10")] });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { detail: string };
    expect(body.detail).toMatch(/approved/);
    expect(tx.select).not.toHaveBeenCalled();
  });

  it("re-checks the status under the row lock (409 on a concurrent submit)", async () => {
    selectResults.push([{ status: "submitted" }]);
    const res = await put({ lines: [cell("isms", "tools", "10")] });
    expect(res.status).toBe(409);
    expect(calls.insert).not.toHaveBeenCalled();
    expect(calls.delete).not.toHaveBeenCalled();
  });

  it("updates, inserts and deletes so the plan equals the matrix", async () => {
    selectResults.push(
      [{ status: "draft" }],
      [
        {
          id: "keep",
          grcArea: "isms",
          costCategory: "tools",
          plannedAmount: "100.00",
          q1Amount: null,
          q2Amount: null,
          q3Amount: null,
          q4Amount: null,
          createdAt: new Date("2026-01-01"),
        },
        {
          id: "gone",
          grcArea: "erm",
          costCategory: "training",
          plannedAmount: "50.00",
          q1Amount: null,
          q2Amount: null,
          q3Amount: null,
          q4Amount: null,
          createdAt: new Date("2026-01-01"),
        },
      ],
      [{ id: "keep" }, { id: "new" }],
    );

    const res = await put({
      lines: [
        cell("isms", "tools", "250"),
        cell("erm", "training", ""),
        cell("bcms", "external", "1000.5"),
      ],
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: unknown[];
      changes: Record<string, number>;
    };
    expect(body.data).toHaveLength(2);
    expect(body.changes).toEqual({
      inserted: 1,
      updated: 1,
      deleted: 1,
      unchanged: 0,
    });
    expect(calls.update).toHaveBeenCalledWith(
      expect.objectContaining({ plannedAmount: "250.00" }),
    );
    expect(calls.insert).toHaveBeenCalledWith([
      expect.objectContaining({
        orgId: "org-1",
        budgetId: "b1",
        grcArea: "bcms",
        costCategory: "external",
        plannedAmount: "1000.50",
      }),
    ]);
    expect(calls.delete).toHaveBeenCalledTimes(1);
  });
});
