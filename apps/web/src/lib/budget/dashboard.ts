// [OP-347] The data of GET /api/v1/budget/:year/dashboard, for one budget
// and its children (see year-budget.ts for the rules). Kept out of the route
// so it can be exercised against a database without an authenticated
// request; the route only authenticates, resolves the budget and returns this.
//
//   trafficLight       plan and actual per GRC area, percent used
//   burnRate           per month: cumulative plan (from the quarterly
//                      amounts), cumulative actual, and from the current
//                      month on the actual run rate continued
//   categoryBreakdown  plan vs actual per area and category
//   topVariances       the ten controls and treatments whose booked costs
//                      deviate most from their own planned cost fields

import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import {
  budgetTreeIds,
  costsByAreaCategory,
  mergeAreaCategory,
  plannedByAreaCategory,
  round2,
  type YearBudget,
} from "./year-budget";

export async function budgetDashboard(
  orgId: string,
  year: number,
  budget: YearBudget,
  now: Date = new Date(),
) {
  const ids = await budgetTreeIds(orgId, budget.id);
  const idList = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );

  // ── category breakdown and traffic light ────────────────────────────────
  const [planned, actual] = await Promise.all([
    plannedByAreaCategory(ids),
    costsByAreaCategory(orgId, ids, year, "actual"),
  ]);
  const categoryBreakdown = mergeAreaCategory(planned, actual).map((r) => {
    const [p = 0, a = 0] = r.values;
    return {
      grcArea: r.grcArea,
      costCategory: r.costCategory,
      planned: p,
      actual: a,
      variance: round2(p - a),
      variancePercent: p > 0 ? round2(((p - a) / p) * 100) : 0,
    };
  });

  const byArea = new Map<string, { planned: number; actual: number }>();
  for (const c of categoryBreakdown) {
    const e = byArea.get(c.grcArea) ?? { planned: 0, actual: 0 };
    e.planned += c.planned;
    e.actual += c.actual;
    byArea.set(c.grcArea, e);
  }
  const trafficLight = [...byArea].map(([grcArea, v]) => ({
    grcArea,
    planned: v.planned,
    actual: v.actual,
    // Spending without any plan in an area counts as fully used (100 %),
    // which the page shows amber -- not as 0 %, which it would show green.
    percent:
      v.planned > 0
        ? round2((v.actual / v.planned) * 100)
        : v.actual > 0
          ? 100
          : 0,
  }));

  // ── burn rate ───────────────────────────────────────────────────────────
  const [quarters] = (await db.execute(sql`
    SELECT coalesce(sum(q1_amount), 0) AS q1, coalesce(sum(q2_amount), 0) AS q2,
           coalesce(sum(q3_amount), 0) AS q3, coalesce(sum(q4_amount), 0) AS q4
    FROM grc_budget_line WHERE budget_id IN (${idList})`)) as unknown as Array<
    Record<"q1" | "q2" | "q3" | "q4", string>
  >;
  const q = [quarters?.q1, quarters?.q2, quarters?.q3, quarters?.q4].map(
    Number,
  );

  const monthly = (await db.execute(sql`
    SELECT extract(month FROM period_start)::int AS month, sum(amount) AS amount
    FROM grc_cost_entry
    WHERE org_id = ${orgId} AND cost_type = 'actual'
      AND budget_id IN (${idList})
      AND period_start >= make_date(${year}, 1, 1)
      AND period_end <= make_date(${year}, 12, 31)
    GROUP BY 1`)) as unknown as Array<{ month: number; amount: string }>;
  const actualByMonth = new Map(
    monthly.map((m) => [m.month, Number(m.amount)]),
  );

  const currentMonth =
    now.getFullYear() === year
      ? now.getMonth() + 1
      : now.getFullYear() > year
        ? 12
        : 0;
  const actualToDate = [...actualByMonth]
    .filter(([m]) => m <= currentMonth)
    .reduce((s, [, v]) => s + v, 0);
  const runRate = currentMonth > 0 ? actualToDate / currentMonth : 0;

  let cumPlan = 0;
  let cumActual = 0;
  const burnRate = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    // the quarter's amount spread evenly over its three months
    cumPlan += (q[Math.floor(i / 3)] ?? 0) / 3;
    if (month <= currentMonth) cumActual += actualByMonth.get(month) ?? 0;
    const forecast =
      month <= currentMonth
        ? cumActual
        : actualToDate + runRate * (month - currentMonth);
    return {
      month: `${year}-${String(month).padStart(2, "0")}`,
      budget: round2(cumPlan),
      actual: round2(month <= currentMonth ? cumActual : 0),
      forecast: round2(forecast),
    };
  });

  // ── top variances per control / treatment ───────────────────────────────
  const entities = (await db.execute(sql`
    SELECT c.entity_type, c.entity_id::text AS entity_id,
           min(b.grc_area::text) AS grc_area, sum(c.amount) AS actual
    FROM grc_cost_entry c
    JOIN grc_budget b ON b.id = c.budget_id
    WHERE c.org_id = ${orgId} AND c.cost_type = 'actual'
      AND c.budget_id IN (${idList})
      AND c.entity_type IN ('control', 'risk_treatment')
      AND c.period_start >= make_date(${year}, 1, 1)
      AND c.period_end <= make_date(${year}, 12, 31)
    GROUP BY 1, 2`)) as unknown as Array<{
    entity_type: string;
    entity_id: string;
    grc_area: string;
    actual: string;
  }>;

  const plannedOf = new Map<string, { title: string; planned: number }>();
  const controlIds = entities
    .filter((e) => e.entity_type === "control")
    .map((e) => e.entity_id);
  const treatmentIds = entities
    .filter((e) => e.entity_type === "risk_treatment")
    .map((e) => e.entity_id);
  if (controlIds.length > 0) {
    const rows = (await db.execute(sql`
      SELECT id::text AS id, title,
             coalesce(cost_onetime, 0) + coalesce(cost_annual, 0) AS planned
      FROM control
      WHERE org_id = ${orgId}
        AND id IN (${sql.join(
          controlIds.map((id) => sql`${id}`),
          sql`, `,
        )})`)) as unknown as Array<{
      id: string;
      title: string;
      planned: string;
    }>;
    for (const r of rows)
      plannedOf.set(`control:${r.id}`, {
        title: r.title,
        planned: Number(r.planned),
      });
  }
  if (treatmentIds.length > 0) {
    const rows = (await db.execute(sql`
      SELECT id::text AS id, left(coalesce(description, ''), 120) AS title,
             coalesce(cost_estimate, 0) + coalesce(cost_annual, 0) AS planned
      FROM risk_treatment
      WHERE org_id = ${orgId}
        AND id IN (${sql.join(
          treatmentIds.map((id) => sql`${id}`),
          sql`, `,
        )})`)) as unknown as Array<{
      id: string;
      title: string;
      planned: string;
    }>;
    for (const r of rows)
      plannedOf.set(`risk_treatment:${r.id}`, {
        title: r.title,
        planned: Number(r.planned),
      });
  }

  const topVariances = entities
    .map((e) => {
      const p = plannedOf.get(`${e.entity_type}:${e.entity_id}`);
      const plannedVal = p?.planned ?? 0;
      const actualVal = Number(e.actual);
      return {
        entityType: e.entity_type,
        entityId: e.entity_id,
        entityTitle: p?.title || e.entity_id,
        grcArea: e.grc_area,
        planned: plannedVal,
        actual: actualVal,
        variance: round2(plannedVal - actualVal),
      };
    })
    .sort((a, b) => Math.abs(b.variance) - Math.abs(a.variance))
    .slice(0, 10);

  return {
    year,
    budgetId: budget.id,
    budgetName: budget.name,
    budgetCount: ids.length,
    trafficLight,
    burnRate,
    categoryBreakdown,
    topVariances,
  };
}
