// [OP-347] Which budget, and which costs belong to it.
//
// The budget routes under api/v1/budget/[year] were written for one budget per
// year: each read `grc_budget WHERE org_id = … AND year = …` and took the first
// row, without ORDER BY. The product has since grown a hierarchy
// (parent_budget_id) and several budgets per year -- so which budget a route
// showed, updated or approved was decided by the database's storage order, and
// PUT and approve updated EVERY budget of the year at once. The cost side was
// worse: actual costs were summed over the whole organisation by category and
// attached to every plan line of that category. On the demo data the
// comparison picked the ERM budget and reported it 53 % over plan; ERM had
// spent 19 % of it.
//
// The rules now, in one place:
//   * a route works on ONE budget: the `budgetId` it is given, or else the
//     year's root budget (no parent) -- the oldest one, then by id, if a
//     year has several roots;
//   * that budget's figures include its child budgets, recursively: the
//     total budget's plan is the plan of the whole tree;
//   * a cost belongs to a budget through grc_cost_entry.budget_id, and its
//     GRC area is that budget's area. Costs booked against no budget belong
//     to none and are reported separately, not spread over the plan.

import { db, grcBudget } from "@grc/db";
import { and, asc, eq, isNull, sql } from "drizzle-orm";

export type YearBudget = typeof grcBudget.$inferSelect;

/**
 * The budget a year route works on, or null. An explicit `budgetId` must
 * belong to the organisation AND the year in the path; otherwise the year's
 * root budget is chosen deterministically.
 */
export async function resolveYearBudget(
  orgId: string,
  year: number,
  budgetId?: string | null,
): Promise<YearBudget | null> {
  if (budgetId) {
    const [b] = await db
      .select()
      .from(grcBudget)
      .where(
        and(
          eq(grcBudget.id, budgetId),
          eq(grcBudget.orgId, orgId),
          eq(grcBudget.year, year),
        ),
      );
    return b ?? null;
  }
  const [root] = await db
    .select()
    .from(grcBudget)
    .where(
      and(
        eq(grcBudget.orgId, orgId),
        eq(grcBudget.year, year),
        isNull(grcBudget.parentBudgetId),
      ),
    )
    .orderBy(asc(grcBudget.createdAt), asc(grcBudget.id))
    .limit(1);
  return root ?? null;
}

/** `?budgetId=` from a request URL, if it is a UUID. */
export function budgetIdParam(req: Request): string | null {
  const v = new URL(req.url).searchParams.get("budgetId");
  return v && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
}

/** The budget and all its descendants, as ids. */
export async function budgetTreeIds(
  orgId: string,
  rootId: string,
): Promise<string[]> {
  const rows = (await db.execute(sql`
    WITH RECURSIVE tree(id) AS (
      SELECT id FROM grc_budget WHERE id = ${rootId} AND org_id = ${orgId}
      UNION
      SELECT b.id FROM grc_budget b JOIN tree t ON b.parent_budget_id = t.id
      WHERE b.org_id = ${orgId}
    )
    SELECT id FROM tree`)) as unknown as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

const key = (area: string, category: string) => `${area}|${category}`;

/** Planned amounts of the given budgets' lines, per area and category. */
export async function plannedByAreaCategory(
  budgetIds: string[],
): Promise<Map<string, number>> {
  if (budgetIds.length === 0) return new Map();
  const rows = (await db.execute(sql`
    SELECT grc_area::text AS area, cost_category::text AS category,
           sum(planned_amount) AS amount
    FROM grc_budget_line
    WHERE budget_id IN (${sql.join(
      budgetIds.map((id) => sql`${id}`),
      sql`, `,
    )})
    GROUP BY 1, 2`)) as unknown as Array<{
    area: string;
    category: string;
    amount: string;
  }>;
  return new Map(rows.map((r) => [key(r.area, r.category), Number(r.amount)]));
}

/**
 * Costs of one type booked against the given budgets within the year, per
 * area (the booking budget's area) and category. A cost counts for the year
 * when its period lies inside it, as before.
 */
export async function costsByAreaCategory(
  orgId: string,
  budgetIds: string[],
  year: number,
  costType: "actual" | "forecast" | "planned",
): Promise<Map<string, number>> {
  if (budgetIds.length === 0) return new Map();
  const rows = (await db.execute(sql`
    SELECT b.grc_area::text AS area, c.cost_category::text AS category,
           sum(c.amount) AS amount
    FROM grc_cost_entry c
    JOIN grc_budget b ON b.id = c.budget_id
    WHERE c.org_id = ${orgId}
      AND c.cost_type = ${costType}
      AND c.budget_id IN (${sql.join(
        budgetIds.map((id) => sql`${id}`),
        sql`, `,
      )})
      AND c.period_start >= make_date(${year}, 1, 1)
      AND c.period_end <= make_date(${year}, 12, 31)
    GROUP BY 1, 2`)) as unknown as Array<{
    area: string;
    category: string;
    amount: string;
  }>;
  return new Map(rows.map((r) => [key(r.area, r.category), Number(r.amount)]));
}

/** Actual costs of the year booked against no budget at all. */
export async function unassignedActual(
  orgId: string,
  year: number,
): Promise<number> {
  const [r] = (await db.execute(sql`
    SELECT coalesce(sum(amount), 0) AS amount FROM grc_cost_entry
    WHERE org_id = ${orgId} AND cost_type = 'actual' AND budget_id IS NULL
      AND period_start >= make_date(${year}, 1, 1)
      AND period_end <= make_date(${year}, 12, 31)`)) as unknown as Array<{
    amount: string;
  }>;
  return Number(r?.amount ?? 0);
}

/**
 * Every area/category that has a plan OR a cost, with both figures. A cost
 * without a plan line is shown with planned 0 instead of disappearing, so
 * spending nobody planned for is visible.
 */
export function mergeAreaCategory(
  ...maps: Array<Map<string, number>>
): Array<{ grcArea: string; costCategory: string; values: number[] }> {
  const keys = new Set<string>();
  for (const m of maps) for (const k of m.keys()) keys.add(k);
  return [...keys].sort().map((k) => {
    const [grcArea = "", costCategory = ""] = k.split("|");
    return { grcArea, costCategory, values: maps.map((m) => m.get(k) ?? 0) };
  });
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Months of `year` counted as elapsed: the current month in the current
 * year, 12 otherwise (the rule of GET /budget/:year/forecast).
 */
export function monthsElapsedIn(year: number, now: Date = new Date()): number {
  const currentMonth = now.getFullYear() === year ? now.getMonth() + 1 : 12;
  return Math.max(1, currentMonth);
}

/**
 * [OP-471] Year-end projection of one area/category, shared by the forecast
 * route and the executive report: the actuals plus the known forecast
 * entries if there are any, otherwise the monthly run rate continued.
 */
export function projectYearEnd(
  actualToDate: number,
  knownForecast: number,
  monthsElapsed: number,
): number {
  const monthlyRate = actualToDate / monthsElapsed;
  return round2(
    knownForecast > 0
      ? actualToDate + knownForecast
      : actualToDate + monthlyRate * (12 - monthsElapsed),
  );
}
