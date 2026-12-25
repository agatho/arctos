import { db, grcBudget, grcCostEntry } from "@grc/db";
import { budgetCostListQuerySchema } from "@grc/shared";
import { and, count, desc, eq, type SQL } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
import { problem } from "@/lib/api-errors";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the other budget routes).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/budget/costs?area=&category=&type=&budgetId=&page=&limit=
//
// [OP-471] The central cost list of the budget section. The path used to fall
// through to budget/[year] and answer "Invalid year". Each entry carries the
// GRC area of the budget it is booked against (lib/budget/year-budget: a
// cost's area IS its budget's area); an entry booked against no budget has
// no area and is excluded only when an area filter is set.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "auditor");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req, {
    allowedParams: ["area", "category", "type", "budgetId"],
  });
  const parsed = budgetCostListQuerySchema.safeParse({
    area: searchParams.get("area") ?? undefined,
    category: searchParams.get("category") ?? undefined,
    type: searchParams.get("type") ?? undefined,
    budgetId: searchParams.get("budgetId") ?? undefined,
  });
  if (!parsed.success) {
    return problem.validation({
      requestId: req.headers.get("x-request-id") ?? "",
      instance: req.url,
      errors: parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
  }
  const q = parsed.data;

  const conditions: SQL[] = [eq(grcCostEntry.orgId, ctx.orgId)];
  if (q.area) conditions.push(eq(grcBudget.grcArea, q.area));
  if (q.category) conditions.push(eq(grcCostEntry.costCategory, q.category));
  if (q.type) conditions.push(eq(grcCostEntry.costType, q.type));
  if (q.budgetId) conditions.push(eq(grcCostEntry.budgetId, q.budgetId));
  const where = and(...conditions);

  const [items, [{ value: total }]] = await Promise.all([
    db
      .select({
        id: grcCostEntry.id,
        orgId: grcCostEntry.orgId,
        entityType: grcCostEntry.entityType,
        entityId: grcCostEntry.entityId,
        costCategory: grcCostEntry.costCategory,
        costType: grcCostEntry.costType,
        amount: grcCostEntry.amount,
        currency: grcCostEntry.currency,
        periodStart: grcCostEntry.periodStart,
        periodEnd: grcCostEntry.periodEnd,
        department: grcCostEntry.department,
        hours: grcCostEntry.hours,
        hourlyRate: grcCostEntry.hourlyRate,
        description: grcCostEntry.description,
        budgetId: grcCostEntry.budgetId,
        budgetName: grcBudget.name,
        grcArea: grcBudget.grcArea,
        invoiceRef: grcCostEntry.invoiceRef,
        createdBy: grcCostEntry.createdBy,
        createdAt: grcCostEntry.createdAt,
      })
      .from(grcCostEntry)
      .leftJoin(grcBudget, eq(grcBudget.id, grcCostEntry.budgetId))
      .where(where)
      .orderBy(desc(grcCostEntry.periodStart), desc(grcCostEntry.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ value: count() })
      .from(grcCostEntry)
      .leftJoin(grcBudget, eq(grcBudget.id, grcCostEntry.budgetId))
      .where(where),
  ]);

  return paginatedResponse(items, total, page, limit);
});
