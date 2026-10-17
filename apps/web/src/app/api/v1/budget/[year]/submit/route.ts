import { grcBudget } from "@grc/db";
import { eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { budgetIdParam, resolveYearBudget } from "@/lib/budget/year-budget";

// POST /api/v1/budget/:year/submit[?budgetId=] — Submit a draft for approval
//
// [OP-347] The budget page has a "submit" button that posts here, and the
// route did not exist: the 404 was swallowed by the page, so a draft could
// never reach "submitted" -- and approve refuses a draft. The whole approval
// workflow was unreachable from the interface.
//
// draft -> submitted only, by the same roles that may edit the budget
// (PUT /api/v1/budget/:year); approve stays admin-only.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const { year: yearStr } = await params;
  const year = Number(yearStr);
  if (!Number.isInteger(year) || year < 2020 || year > 2099) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }

  const budget = await resolveYearBudget(ctx.orgId, year, budgetIdParam(req));
  if (!budget) {
    return Response.json({ error: "Budget not found" }, { status: 404 });
  }
  if (budget.status !== "draft") {
    return Response.json(
      { error: `Only a draft can be submitted (status: ${budget.status})` },
      { status: 409 },
    );
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(grcBudget)
      .set({ status: "submitted", updatedAt: new Date() })
      .where(eq(grcBudget.id, budget.id))
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});
