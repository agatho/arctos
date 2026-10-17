import { grcBudget } from "@grc/db";
import { eq } from "drizzle-orm";
import { budgetIdParam, resolveYearBudget } from "@/lib/budget/year-budget";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// PUT|POST /api/v1/budget/:year/approve[?budgetId=] — Approve budget
//
// [OP-347] POST as well: the budget page has always sent POST and got 405,
// which it swallowed -- the approve button did nothing.
async function approve(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { year: yearStr } = await params;
  const year = Number(yearStr);
  if (!Number.isInteger(year) || year < 2020 || year > 2099) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }

  // [OP-347] One budget: ?budgetId=, else the year's root budget.
  const budget = await resolveYearBudget(ctx.orgId, year, budgetIdParam(req));

  if (!budget) {
    return Response.json({ error: "Budget not found" }, { status: 404 });
  }

  if (budget.status === "approved") {
    return Response.json(
      { error: "Budget is already approved" },
      { status: 409 },
    );
  }

  // Budget must be submitted before approval
  if (budget.status === "draft") {
    return Response.json(
      { error: "Budget must be submitted before approval" },
      { status: 422 },
    );
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(grcBudget)
      .set({
        status: "approved",
        approvedBy: ctx.userId,
        approvedAt: new Date(),
        updatedAt: new Date(),
      })
      // [OP-347] This budget only, not every budget of the year.
      .where(eq(grcBudget.id, budget.id))
      .returning();
    return row;
  });

  return Response.json({ data: updated });
}

export const PUT = withErrorHandler(approve);
export const POST = withErrorHandler(approve);
