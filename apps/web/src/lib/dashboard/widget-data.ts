// [OP-346] Data for the dashboard widgets whose catalogue data source had no
// route.
//
// Migration 0030 ships twenty widgets, each with a `dataSource` that
// api/v1/dashboards/[id]/data fetches literally. Fifteen of those paths did
// not exist, so the widgets never showed data -- and the data route reported
// the 404 as "Module not activated". The routes under the catalogue's own
// paths now exist and call the functions below. Implementing the paths
// instead of re-pointing the catalogue means no widget configuration has to
// be migrated: every dashboard already saved on an instance starts working.
//
// Each function returns exactly the shape its renderer reads
// (components/dashboard/widgets/*): a KPI reads { total } or { value }, a
// gauge { value, maxValue }, a line or bar chart an array of { name, value },
// a donut the same, a heatmap { cells: [{ row, col, value }] } and a table
// { data: rows }. Labels are raw keys or dates, never prose, so nothing here
// is tied to one language -- the widget title comes from the catalogue's own
// translated name.
//
// Every query is scoped to the organisation explicitly AND runs on the
// request-scoped connection, so RLS applies as well.

import {
  db,
  contract,
  dsr,
  finding,
  kri,
  kriMeasurement,
  risk,
  securityIncident,
  task,
} from "@grc/db";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  sql,
} from "drizzle-orm";

const OPEN_FINDING = ["identified", "in_remediation"] as const;

/** Rows of a raw query, typed. */
async function rows<T>(query: ReturnType<typeof sql>): Promise<T[]> {
  return (await db.execute(query)) as unknown as T[];
}

/** The last `n` calendar months as "YYYY-MM", oldest first. */
function lastMonths(n: number, now = new Date()): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1),
    );
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

/** Fills months without rows with zero, so a chart shows the gaps. */
function byMonth(
  months: string[],
  counts: Array<{ month: string; count: number | string }>,
): Array<{ name: string; value: number }> {
  const m = new Map(counts.map((c) => [c.month, Number(c.count)]));
  return months.map((month) => ({ name: month, value: m.get(month) ?? 0 }));
}

// ── KPIs ────────────────────────────────────────────────────────────────

/** kpi_risk_count: risks that are not closed. */
export async function riskCount(orgId: string) {
  const [r] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(risk)
    .where(
      and(
        eq(risk.orgId, orgId),
        isNull(risk.deletedAt),
        sql`${risk.status} <> 'closed'`,
      ),
    );
  return { total: r?.total ?? 0 };
}

/** kpi_open_findings: findings identified or in remediation. */
export async function openFindings(orgId: string) {
  const [r] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(finding)
    .where(
      and(
        eq(finding.orgId, orgId),
        isNull(finding.deletedAt),
        inArray(finding.status, [...OPEN_FINDING]),
      ),
    );
  return { total: r?.total ?? 0 };
}

/**
 * Share of items with a deadline that did not breach it: closed on time, or
 * still open and not yet due. "–" when nothing has a deadline -- a 100 % from
 * zero items would be a claim, not a measurement.
 */
function slaShare(total: number, breached: number) {
  if (total === 0) return { value: "–", unit: "%" };
  return { value: Math.round((100 * (total - breached)) / total), unit: "%" };
}

/** kpi_audit_sla: audit findings remediated within their due date. */
export async function auditSlaCompliance(orgId: string) {
  const [r] = await db
    .select({
      total: sql<number>`count(*)::int`,
      breached: sql<number>`count(*) filter (where
        (${finding.remediatedAt} is not null and ${finding.remediatedAt}::date > ${finding.remediationDueDate})
        or (${finding.remediatedAt} is null
            and ${finding.status} not in ('remediated','verified','accepted','closed')
            and ${finding.remediationDueDate} < current_date))::int`,
    })
    .from(finding)
    .where(
      and(
        eq(finding.orgId, orgId),
        isNull(finding.deletedAt),
        eq(finding.source, "audit"),
        sql`${finding.remediationDueDate} is not null`,
      ),
    );
  return slaShare(r?.total ?? 0, r?.breached ?? 0);
}

/** kpi_dsr_sla: data subject requests answered within their deadline. */
export async function dsrSlaCompliance(orgId: string) {
  const [r] = await db
    .select({
      total: sql<number>`count(*)::int`,
      breached: sql<number>`count(*) filter (where
        (${dsr.respondedAt} is not null and ${dsr.respondedAt} > ${dsr.deadline})
        or (${dsr.respondedAt} is null
            and ${dsr.status} not in ('closed','rejected')
            and ${dsr.deadline} < now()))::int`,
    })
    .from(dsr)
    .where(and(eq(dsr.orgId, orgId), sql`${dsr.deadline} is not null`));
  return slaShare(r?.total ?? 0, r?.breached ?? 0);
}

// ── Charts ──────────────────────────────────────────────────────────────

/** chart_risk_distribution: risks by status. */
export async function riskDistribution(orgId: string) {
  const r = await db
    .select({
      name: risk.status,
      value: sql<number>`count(*)::int`,
    })
    .from(risk)
    .where(and(eq(risk.orgId, orgId), isNull(risk.deletedAt)))
    .groupBy(risk.status)
    .orderBy(risk.status);
  return r.map((x) => ({ name: String(x.name), value: x.value }));
}

/**
 * chart_kri_trend: KRI measurements in the red zone per month, last twelve
 * months. Red follows the KRI's own direction (packages/shared kri schema):
 * "asc" means higher is worse, so red at value >= threshold_red; "desc" the
 * reverse. A KRI without a red threshold cannot be red.
 */
export async function kriTrend(orgId: string) {
  const months = lastMonths(12);
  const counts = await rows<{ month: string; count: number }>(sql`
    SELECT to_char(${kriMeasurement.measuredAt}, 'YYYY-MM') AS month,
           count(*)::int AS count
    FROM ${kriMeasurement}
    JOIN ${kri} ON ${kri.id} = ${kriMeasurement.kriId}
    WHERE ${kriMeasurement.orgId} = ${orgId}
      AND ${kri.deletedAt} IS NULL
      AND ${kri.thresholdRed} IS NOT NULL
      AND ${kriMeasurement.measuredAt} >= ${months[0] + "-01"}::date
      AND CASE ${kri.direction}
            WHEN 'asc' THEN ${kriMeasurement.value} >= ${kri.thresholdRed}
            ELSE ${kriMeasurement.value} <= ${kri.thresholdRed}
          END
    GROUP BY 1`);
  return byMonth(months, counts);
}

/**
 * chart_ces_trend: the organisation's average control effectiveness score
 * over the last ninety days, as the nightly posture snapshot recorded it
 * (security_posture_snapshot.factors.ces). control_effectiveness_score holds
 * only the current score per control, so the snapshots are the only history.
 */
export async function cesTrend(orgId: string) {
  const r = await rows<{ date: string; value: number }>(sql`
    SELECT to_char(snapshot_date, 'YYYY-MM-DD') AS date,
           (factors->>'ces')::numeric AS value
    FROM security_posture_snapshot
    WHERE org_id = ${orgId}
      AND snapshot_date >= current_date - 90
      AND factors ? 'ces'
    ORDER BY snapshot_date`);
  return r.map((x) => ({ name: x.date, value: Number(x.value) }));
}

/** chart_incident_monthly: security incidents detected per month. */
export async function incidentsMonthly(orgId: string) {
  const months = lastMonths(12);
  const counts = await rows<{ month: string; count: number }>(sql`
    SELECT to_char(coalesce(${securityIncident.detectedAt}, ${securityIncident.createdAt}), 'YYYY-MM') AS month,
           count(*)::int AS count
    FROM ${securityIncident}
    WHERE ${securityIncident.orgId} = ${orgId}
      AND ${securityIncident.deletedAt} IS NULL
      AND coalesce(${securityIncident.detectedAt}, ${securityIncident.createdAt}) >= ${months[0] + "-01"}::date
    GROUP BY 1`);
  return byMonth(months, counts);
}

/**
 * chart_finding_aging: open findings by age, in the same buckets as
 * api/v1/findings/analytics/aging (under 30, 30-60, 60-90, over 90 days).
 */
export async function findingAging(orgId: string) {
  const r = await rows<{ bucket: string; count: number }>(sql`
    SELECT CASE
             WHEN now() - ${finding.createdAt} < interval '30 days' THEN 'lt30'
             WHEN now() - ${finding.createdAt} < interval '60 days' THEN '30to60'
             WHEN now() - ${finding.createdAt} < interval '90 days' THEN '60to90'
             ELSE 'gt90'
           END AS bucket,
           count(*)::int AS count
    FROM ${finding}
    WHERE ${finding.orgId} = ${orgId}
      AND ${finding.deletedAt} IS NULL
      AND ${finding.status} IN ('identified', 'in_remediation')
    GROUP BY 1`);
  const m = new Map(r.map((x) => [x.bucket, Number(x.count)]));
  return ["lt30", "30to60", "60to90", "gt90"].map((b) => ({
    name: b,
    value: m.get(b) ?? 0,
  }));
}

// ── Specials ────────────────────────────────────────────────────────────

/**
 * special_risk_heatmap: residual 5x5 matrix, risk count per cell. Rows are
 * impact (5 at the top), columns likelihood -- the orientation of
 * api/v1/risks/heatmap, whose clamping to 1..5 is kept. Unscored risks are
 * not placed in any cell.
 */
export async function riskHeatmap(orgId: string) {
  const r = await db
    .select({
      l: risk.residualLikelihood,
      i: risk.residualImpact,
      n: sql<number>`count(*)::int`,
    })
    .from(risk)
    .where(
      and(
        eq(risk.orgId, orgId),
        isNull(risk.deletedAt),
        sql`${risk.residualLikelihood} is not null`,
        sql`${risk.residualImpact} is not null`,
      ),
    )
    .groupBy(risk.residualLikelihood, risk.residualImpact);
  const counts = new Map<string, number>();
  for (const x of r) {
    const l = Math.max(1, Math.min(5, Number(x.l)));
    const i = Math.max(1, Math.min(5, Number(x.i)));
    counts.set(`${i}:${l}`, (counts.get(`${i}:${l}`) ?? 0) + x.n);
  }
  const cells: Array<{ row: string; col: string; value: number }> = [];
  for (let i = 5; i >= 1; i -= 1) {
    for (let l = 1; l <= 5; l += 1) {
      cells.push({
        row: String(i),
        col: String(l),
        value: counts.get(`${i}:${l}`) ?? 0,
      });
    }
  }
  return { cells };
}

/**
 * special_budget_burnrate: actual costs of the current year against the
 * year's root budgets (no parent), as a percentage. Root budgets only: a
 * child's amount is part of its parent's, and counting both would halve the
 * rate.
 */
export async function budgetBurnRate(orgId: string) {
  const year = new Date().getUTCFullYear();
  const [r] = await rows<{ planned: string | null; actual: string | null }>(sql`
    SELECT
      (SELECT sum(total_amount) FROM grc_budget
        WHERE org_id = ${orgId} AND year = ${year} AND parent_budget_id IS NULL) AS planned,
      (SELECT sum(amount) FROM grc_cost_entry
        WHERE org_id = ${orgId} AND cost_type = 'actual'
          AND period_start >= make_date(${year}, 1, 1)
          AND period_end   <= make_date(${year}, 12, 31)) AS actual`);
  const planned = Number(r?.planned ?? 0);
  const actual = Number(r?.actual ?? 0);
  return {
    value: planned > 0 ? Math.round((1000 * actual) / planned) / 10 : 0,
    maxValue: 100,
    unit: "%",
  };
}

// ── Tables ──────────────────────────────────────────────────────────────

/** table_top_risks: the ten highest residual scores. */
export async function topRisks(orgId: string, limit = 10) {
  const data = await db
    .select({
      id: risk.id,
      title: risk.title,
      category: risk.riskCategory,
      status: risk.status,
      residualScore: risk.riskScoreResidual,
      reviewDate: risk.reviewDate,
    })
    .from(risk)
    .where(
      and(
        eq(risk.orgId, orgId),
        isNull(risk.deletedAt),
        sql`${risk.status} <> 'closed'`,
      ),
    )
    .orderBy(sql`${risk.riskScoreResidual} DESC NULLS LAST`, asc(risk.title))
    .limit(limit);
  return { data };
}

/** table_recent_findings: the ten newest findings. */
export async function recentFindings(orgId: string, limit = 10) {
  const data = await db
    .select({
      id: finding.id,
      title: finding.title,
      severity: finding.severity,
      status: finding.status,
      source: finding.source,
      dueDate: finding.remediationDueDate,
      createdAt: finding.createdAt,
    })
    .from(finding)
    .where(and(eq(finding.orgId, orgId), isNull(finding.deletedAt)))
    .orderBy(desc(finding.createdAt))
    .limit(limit);
  return { data };
}

/**
 * table_overdue_tasks: open tasks past their due date, oldest first. Same
 * visibility as api/v1/tasks: admin and risk_manager see every task of the
 * organisation, everyone else only the tasks assigned to them -- the route
 * passes `assigneeId` for the latter, so a widget cannot show more than the
 * task list would.
 */
export async function overdueTasks(
  orgId: string,
  opts: { assigneeId?: string } = {},
  limit = 10,
) {
  const data = await db
    .select({
      id: task.id,
      title: task.title,
      priority: task.priority,
      status: task.status,
      dueDate: task.dueDate,
    })
    .from(task)
    .where(
      and(
        eq(task.orgId, orgId),
        isNull(task.deletedAt),
        sql`${task.status} not in ('done', 'cancelled')`,
        lte(task.dueDate, sql`now()`),
        opts.assigneeId ? eq(task.assigneeId, opts.assigneeId) : undefined,
      ),
    )
    .orderBy(asc(task.dueDate))
    .limit(limit);
  return { data };
}

/**
 * table_expiring_contracts: active contracts (or in renewal) that expire
 * within the next ninety days, soonest first.
 */
export async function expiringContracts(orgId: string, limit = 10) {
  const data = await db
    .select({
      id: contract.id,
      title: contract.title,
      contractNumber: contract.contractNumber,
      status: contract.status,
      expirationDate: contract.expirationDate,
      noticePeriodDays: contract.noticePeriodDays,
    })
    .from(contract)
    .where(
      and(
        eq(contract.orgId, orgId),
        isNull(contract.deletedAt),
        inArray(contract.status, ["active", "renewal"]),
        gte(contract.expirationDate, sql`current_date`),
        lte(contract.expirationDate, sql`current_date + 90`),
      ),
    )
    .orderBy(asc(contract.expirationDate))
    .limit(limit);
  return { data };
}

export const _internal = { lastMonths, byMonth, slaShare };
