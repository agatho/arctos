import { db, grcBudgetLine, grcAreaEnum, costCategoryEnum } from "@grc/db";
import {
  createBudgetLineSchema,
  bulkCreateBudgetLinesSchema,
} from "@grc/shared";
import { eq, count } from "drizzle-orm";
import { budgetIdParam, resolveYearBudget } from "@/lib/budget/year-budget";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

function parseYear(year: string): number | null {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 2020 || y > 2099) return null;
  return y;
}

// POST /api/v1/budget/:year/lines — Add budget line(s)
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const { year: yearStr } = await params;
  const year = parseYear(yearStr);
  if (!year) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }

  // [OP-347] One budget: ?budgetId=, else the year's root budget.
  const budget = await resolveYearBudget(ctx.orgId, year, budgetIdParam(req));
  if (!budget) {
    return Response.json({ error: "Budget not found" }, { status: 404 });
  }

  if (budget.status === "approved") {
    return Response.json(
      { error: "Cannot add lines to an approved budget" },
      { status: 409 },
    );
  }

  const rawBody = await req.json();

  // Support both single line and bulk lines
  const isBulk = rawBody.lines !== undefined;
  const parsed = isBulk
    ? bulkCreateBudgetLinesSchema.safeParse(rawBody)
    : createBudgetLineSchema.safeParse(rawBody);

  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }

  const linesToCreate = isBulk
    ? (parsed.data as { lines: Array<Record<string, unknown>> }).lines
    : [parsed.data];

  const created = await withAuditContext(ctx, async (tx) => {
    const values = (linesToCreate as Array<Record<string, unknown>>).map(
      (line) => ({
        orgId: ctx.orgId,
        budgetId: budget.id,
        // [ARCTOS-FULL-2026-08-31 / Restarbeiten] `as string` passte auf keine
        // der beiden pgEnum-Spalten; die Werte sind durch das Zod-Schema
        // bereits auf genau diese Mengen eingeschraenkt.
        grcArea: line.grcArea as (typeof grcAreaEnum.enumValues)[number],
        costCategory:
          line.costCategory as (typeof costCategoryEnum.enumValues)[number],
        plannedAmount: String(line.plannedAmount),
        q1Amount: line.q1Amount != null ? String(line.q1Amount) : undefined,
        q2Amount: line.q2Amount != null ? String(line.q2Amount) : undefined,
        q3Amount: line.q3Amount != null ? String(line.q3Amount) : undefined,
        q4Amount: line.q4Amount != null ? String(line.q4Amount) : undefined,
        notes: (line.notes as string) ?? undefined,
      }),
    );

    const rows = await tx.insert(grcBudgetLine).values(values).returning();
    return rows;
  });

  return Response.json({ data: created }, { status: 201 });
});
// GET /api/v1/budget/:year/lines — List budget lines
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "auditor");
  if (ctx instanceof Response) return ctx;

  const { year: yearStr } = await params;
  const year = parseYear(yearStr);
  if (!year) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }

  // [OP-347] One budget: ?budgetId=, else the year's root budget.
  const budget = await resolveYearBudget(ctx.orgId, year, budgetIdParam(req));
  if (!budget) {
    return Response.json({ error: "Budget not found" }, { status: 404 });
  }

  const { page, limit, offset } = paginate(req);

  const conditions = eq(grcBudgetLine.budgetId, budget.id);

  const [items, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(grcBudgetLine)
      .where(conditions)
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(grcBudgetLine).where(conditions),
  ]);

  return paginatedResponse(items, total, page, limit);
});
