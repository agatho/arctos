// [OP-398] What a GRC agent run observes, evaluates and recommends.
//
// POST /agents/[id]/run logged every run as "complete" with zero items,
// risk "low" and no recommendation, whatever the agent type and whatever
// the data: a monitoring dashboard that reports green without having looked.
// Three agent types now read the data they are named after; the compliance
// monitor has no data source for regulatory changes and is refused instead.

import { db, agentRecommendation } from "@grc/db";
import { and, eq, sql } from "drizzle-orm";

const MAX_RECOMMENDATIONS = 50;

interface Recommendation {
  severity: "critical" | "high" | "medium" | "low" | "info";
  title: string;
  reasoning: string;
  suggestedAction?: string;
  entityType?: string;
  entityId?: string;
}

interface AgentRunResult {
  observation: Record<string, unknown> & { itemCount: number };
  evaluation: {
    phase: "evaluate";
    significantFindings: number;
    riskLevel: "high" | "medium" | "low";
  };
  recommendations: Recommendation[];
}

/** Agent types that have a data source to observe. */
export function agentTypeIsObservable(agentType: string): boolean {
  return ["sla_monitor", "evidence_review", "vendor_signal"].includes(
    agentType,
  );
}

function num(
  config: Record<string, unknown>,
  key: string,
  fallback: number,
): number {
  const thresholds = (config.thresholds ?? {}) as Record<string, unknown>;
  const v = Number(thresholds[key]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

function riskLevel(high: number, any: number): "high" | "medium" | "low" {
  return high > 0 ? "high" : any > 0 ? "medium" : "low";
}

async function slaMonitor(orgId: string, config: Record<string, unknown>) {
  const lead = num(config, "leadTimeDays", 7);
  const critical = num(config, "criticalLeadTimeDays", 3);
  // due_date is a timestamptz; deadlines are compared by calendar day.
  const rows = (await db.execute(sql`
    SELECT id, title, due_date::date::text AS due_date,
           (due_date::date - current_date)::int AS days_left
    FROM task
    WHERE org_id = ${orgId} AND deleted_at IS NULL
      AND status NOT IN ('done', 'cancelled')
      AND due_date IS NOT NULL
      AND due_date::date <= current_date + ${lead}::int
    ORDER BY due_date, title
  `)) as unknown as Array<{
    id: string;
    title: string;
    due_date: string;
    days_left: number;
  }>;
  const overdue = rows.filter((r) => r.days_left < 0);
  const upcoming = rows.filter((r) => r.days_left >= 0);
  const recommendations: Recommendation[] = rows.map((r) => ({
    severity:
      r.days_left < 0 ? "high" : r.days_left <= critical ? "medium" : "low",
    title:
      r.days_left < 0
        ? `Overdue since ${r.due_date}: ${r.title}`
        : `Due ${r.due_date}: ${r.title}`,
    reasoning:
      r.days_left < 0
        ? `The task is ${-r.days_left} day(s) past its due date and still open.`
        : `The task is due in ${r.days_left} day(s), within the lead time of ${lead} day(s).`,
    suggestedAction: r.days_left < 0 ? "escalate" : "remind_assignee",
    entityType: "task",
    entityId: r.id,
  }));
  return {
    observation: {
      phase: "observe",
      itemCount: rows.length,
      overdueItems: overdue.map((r) => r.id),
      upcomingDeadlines: upcoming.map((r) => r.id),
    },
    highCount: overdue.length,
    recommendations,
  };
}

async function evidenceReview(orgId: string, config: Record<string, unknown>) {
  const ageDays = num(config, "evidenceAgeDays", 90);
  const rows = (await db.execute(sql`
    SELECT entity_type, entity_id,
           max(created_at)::text AS newest,
           (current_date - max(created_at)::date)::int AS age_days
    FROM evidence
    WHERE org_id = ${orgId} AND deleted_at IS NULL AND entity_id IS NOT NULL
    GROUP BY entity_type, entity_id
    HAVING max(created_at) < now() - make_interval(days => ${ageDays}::int)
    ORDER BY max(created_at)
  `)) as unknown as Array<{
    entity_type: string;
    entity_id: string;
    age_days: number;
  }>;
  const recommendations: Recommendation[] = rows.map((r) => ({
    severity: r.age_days > ageDays * 2 ? "high" : "medium",
    title: `Evidence for ${r.entity_type} is ${r.age_days} days old`,
    reasoning: `The newest evidence attached is older than the threshold of ${ageDays} days.`,
    suggestedAction: "request_new_evidence",
    entityType: r.entity_type,
    entityId: r.entity_id,
  }));
  return {
    observation: {
      phase: "observe",
      itemCount: rows.length,
      staleEvidence: rows.map((r) => ({
        entityType: r.entity_type,
        entityId: r.entity_id,
        ageDays: r.age_days,
      })),
    },
    highCount: recommendations.filter((r) => r.severity === "high").length,
    recommendations,
  };
}

async function vendorSignal(orgId: string, config: Record<string, unknown>) {
  // severityThreshold is a share of the CVSS scale (0.6 -> score 6.0).
  const minScore = Math.min(num(config, "severityThreshold", 0.6), 1) * 10;
  const rows = (await db.execute(sql`
    SELECT m.id, f.cve_id, f.title, f.cvss_score::float AS score,
           f.cvss_severity AS severity, a.name AS asset_name
    FROM cve_asset_match m
    JOIN cve_feed_item f ON f.id = m.cve_id
    LEFT JOIN asset a ON a.id = m.asset_id
    WHERE m.org_id = ${orgId} AND m.status = 'new'
      AND coalesce(f.cvss_score, 0) >= ${minScore}
    ORDER BY f.cvss_score DESC NULLS LAST, f.cve_id
  `)) as unknown as Array<{
    id: string;
    cve_id: string;
    title: string;
    score: number | null;
    severity: string | null;
    asset_name: string | null;
  }>;
  const recommendations: Recommendation[] = rows.map((r) => ({
    severity:
      r.severity === "critical"
        ? "critical"
        : r.severity === "high"
          ? "high"
          : "medium",
    title: `${r.cve_id} on ${r.asset_name ?? "an asset"}`,
    reasoning: `Unacknowledged CVE match with CVSS ${r.score ?? "n/a"}: ${r.title}`,
    suggestedAction: "acknowledge_and_assess",
    entityType: "cve_asset_match",
    entityId: r.id,
  }));
  return {
    observation: {
      phase: "observe",
      itemCount: rows.length,
      cveMatches: rows.map((r) => r.id),
    },
    highCount: recommendations.filter(
      (r) => r.severity === "critical" || r.severity === "high",
    ).length,
    recommendations,
  };
}

/**
 * Observes, evaluates and recommends for one agent. Recommendations for an
 * entity the agent already has an open (pending) recommendation for are not
 * repeated; at most 50 per run.
 */
export async function runAgentObservation(
  orgId: string,
  agent: { id: string; agentType: string; config: unknown },
): Promise<AgentRunResult> {
  const config = (agent.config ?? {}) as Record<string, unknown>;
  const run =
    agent.agentType === "sla_monitor"
      ? await slaMonitor(orgId, config)
      : agent.agentType === "evidence_review"
        ? await evidenceReview(orgId, config)
        : await vendorSignal(orgId, config);

  const open = await db
    .select({ entityId: agentRecommendation.entityId })
    .from(agentRecommendation)
    .where(
      and(
        eq(agentRecommendation.agentId, agent.id),
        eq(agentRecommendation.orgId, orgId),
        eq(agentRecommendation.status, "pending"),
      ),
    );
  const pending = new Set(open.map((o) => o.entityId));
  const recommendations = run.recommendations
    .filter((r) => !r.entityId || !pending.has(r.entityId))
    .slice(0, MAX_RECOMMENDATIONS);

  return {
    observation: run.observation,
    evaluation: {
      phase: "evaluate",
      significantFindings: run.observation.itemCount,
      riskLevel: riskLevel(run.highCount, run.observation.itemCount),
    },
    recommendations,
  };
}
