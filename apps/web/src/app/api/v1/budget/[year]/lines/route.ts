import {
  db,
  grcBudget,
  grcBudgetLine,
  grcAreaEnum,
  costCategoryEnum,
} from "@grc/db";
import {
  createBudgetLineSchema,
  bulkCreateBudgetLinesSchema,
  replaceBudgetLinesSchema,
} from "@grc/shared";
import { asc, eq, count, inArray } from "drizzle-orm";
import { planLineReplacement } from "@/lib/budget/line-replacement";
import { problem } from "@/lib/api-errors";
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
        // [ARCTOS-FULL-2026-08-31 / Remaining work] `as string` matched neither
        // of the two pgEnum columns; the values are already restricted to
        // exactly these sets by the Zod schema.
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

type GrcAreaValue = (typeof grcAreaEnum.enumValues)[number];
type CostCategoryValue = (typeof costCategoryEnum.enumValues)[number];

class BudgetNotEditable extends Error {
  constructor(readonly status: string) {
    super(status);
  }
}

// PUT /api/v1/budget/:year/lines[?budgetId=] — Replace the budget's plan
//
// [OP-471] The matrix page saves the whole matrix with PUT; the route had
// only GET and POST, and POST only inserts. This replaces the budget's lines
// with the saved cells in ONE transaction (lib/budget/line-replacement:
// update in place, insert, delete), so a failure leaves the old plan intact
// and the audit trigger records each changed line.
//
// Only a draft budget's plan can be replaced. A submitted budget is under
// review and an approved or closed one is fixed: overwriting either would
// change what the approver signed off. The status is re-read under a row
// lock inside the transaction, so a concurrent submit/approve cannot slip in
// between the check and the write.
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const requestId = req.headers.get("x-request-id") ?? "";

  const { year: yearStr } = await params;
  const year = parseYear(yearStr);
  if (!year) {
    return problem.validation({
      requestId,
      instance: req.url,
      detail: "Invalid year",
      errors: [{ path: "year", message: "must be an integer 2020-2099" }],
    });
  }

  const parsed = replaceBudgetLinesSchema.safeParse(
    await req.json().catch(() => null),
  );
  if (!parsed.success) {
    return problem.validation({
      requestId,
      instance: req.url,
      errors: parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
  }

  const budget = await resolveYearBudget(ctx.orgId, year, budgetIdParam(req));
  if (!budget) {
    return problem.notFound({
      requestId,
      instance: req.url,
      detail: "Budget not found",
    });
  }

  const conflict = (status: string) =>
    problem.conflict({
      requestId,
      instance: req.url,
      detail: `The budget is ${status}; only a draft budget's lines can be replaced. Return it to draft first.`,
    });
  if (budget.status !== "draft") return conflict(budget.status);

  try {
    const result = await withAuditContext(ctx, async (tx) => {
      const [locked] = await tx
        .select({ status: grcBudget.status })
        .from(grcBudget)
        .where(eq(grcBudget.id, budget.id))
        .for("update");
      if (!locked) throw new BudgetNotEditable("deleted");
      if (locked.status !== "draft") throw new BudgetNotEditable(locked.status);

      const existing = await tx
        .select()
        .from(grcBudgetLine)
        .where(eq(grcBudgetLine.budgetId, budget.id));
      const plan = planLineReplacement(existing, parsed.data.lines);

      if (plan.deletes.length > 0) {
        await tx
          .delete(grcBudgetLine)
          .where(inArray(grcBudgetLine.id, plan.deletes));
      }
      for (const u of plan.updates) {
        await tx
          .update(grcBudgetLine)
          .set(u.values)
          .where(eq(grcBudgetLine.id, u.id));
      }
      if (plan.inserts.length > 0) {
        await tx.insert(grcBudgetLine).values(
          plan.inserts.map((i) => ({
            ...i,
            orgId: ctx.orgId,
            budgetId: budget.id,
            grcArea: i.grcArea as GrcAreaValue,
            costCategory: i.costCategory as CostCategoryValue,
          })),
        );
      }

      const lines = await tx
        .select()
        .from(grcBudgetLine)
        .where(eq(grcBudgetLine.budgetId, budget.id))
        .orderBy(asc(grcBudgetLine.grcArea), asc(grcBudgetLine.costCategory));
      return {
        lines,
        changes: {
          inserted: plan.inserts.length,
          updated: plan.updates.length,
          deleted: plan.deletes.length,
          unchanged: plan.unchanged,
        },
      };
    });
    return Response.json({ data: result.lines, changes: result.changes });
  } catch (err) {
    if (err instanceof BudgetNotEditable) {
      if (err.status === "deleted") {
        return problem.notFound({
          requestId,
          instance: req.url,
          detail: "Budget not found",
        });
      }
      return conflict(err.status);
    }
    throw err;
  }
});
