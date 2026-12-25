// [OP-385] Architecture health score, computed in one place.
//
// GET /api/v1/eam/health-score and the architecture-health-snapshot job each
// computed it themselves, both with the constant 80 for integration
// complexity and single points of failure (30 % of the weight), and with
// 100 for every factor that had no data. The job also stored spof_count = 0,
// "no single point of failure", which nothing had determined.
//
// Here no factor is invented: a factor without data is null, the two
// factors nothing computes are always null, and the overall score is the
// weighted mean over the measured factors, weights renormalised. With no
// measured factor the overall score is null.

import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { applicationPortfolio, architectureRuleViolation } from "./schema/eam";
import { dataFlow, technologyEntry } from "./schema/eam-advanced";

const WEIGHTS = {
  portfolioAge: 0.2,
  techCurrency: 0.2,
  integrationComplexity: 0.15,
  spofScore: 0.15,
  ruleCompliance: 0.15,
  dataFlowCompliance: 0.15,
} as const;

type Factor = keyof typeof WEIGHTS;

export async function computeArchitectureHealth(
  database: Pick<PostgresJsDatabase, "select">,
  orgId: string,
): Promise<
  Record<Factor, number | null> & {
    overall: number | null;
    measuredWeight: number;
    ruleViolations: number;
  }
> {
  const [appStats] = await database
    .select({
      total: sql<number>`count(*)::int`,
      healthy: sql<number>`count(*) filter (where lifecycle_status not in ('end_of_life', 'retired'))::int`,
    })
    .from(applicationPortfolio)
    .where(eq(applicationPortfolio.orgId, orgId));

  const [techStats] = await database
    .select({
      total: sql<number>`count(*)::int`,
      current: sql<number>`count(*) filter (where ring in ('adopt', 'trial'))::int`,
    })
    .from(technologyEntry)
    .where(eq(technologyEntry.orgId, orgId));

  const [violStats] = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(architectureRuleViolation)
    .where(
      and(
        eq(architectureRuleViolation.orgId, orgId),
        eq(architectureRuleViolation.status, "open"),
      ),
    );

  const [flowStats] = await database
    .select({
      personalTotal: sql<number>`count(*) filter (where contains_personal_data = true)::int`,
      compliant: sql<number>`count(*) filter (where contains_personal_data = true and (crosses_eu_border = false or schrems_ii_safeguard != 'none'))::int`,
    })
    .from(dataFlow)
    .where(eq(dataFlow.orgId, orgId));

  const apps = appStats?.total ?? 0;
  const ruleViolations = violStats?.count ?? 0;
  const factors: Record<Factor, number | null> = {
    portfolioAge: apps
      ? Math.round(((appStats?.healthy ?? 0) / apps) * 100)
      : null,
    techCurrency: techStats?.total
      ? Math.round((techStats.current / techStats.total) * 100)
      : null,
    integrationComplexity: null,
    spofScore: null,
    // The rule check only says something once there are applications.
    ruleCompliance: apps ? Math.max(0, 100 - ruleViolations * 5) : null,
    dataFlowCompliance: flowStats?.personalTotal
      ? Math.round((flowStats.compliant / flowStats.personalTotal) * 100)
      : null,
  };

  let weighted = 0;
  let measured = 0;
  for (const key of Object.keys(WEIGHTS) as Factor[]) {
    const value = factors[key];
    if (value === null) continue;
    weighted += value * WEIGHTS[key];
    measured += WEIGHTS[key];
  }

  return {
    ...factors,
    overall: measured > 0 ? Math.round(weighted / measured) : null,
    measuredWeight: Math.round(measured * 100),
    ruleViolations,
  };
}
