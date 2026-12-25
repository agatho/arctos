// [OP-472] Continuous-control-monitoring dashboard aggregation.
//
// Pure function over what the route loads from `ccm_connector` and
// `ccm_evidence`: the latest evidence per control, the scores of the trend
// window and the connector configuration. Kept out of the route so the
// rules (stale, overdue, trend) are tested without a database.

import type { CCMDashboardData } from "../types/ics-advanced";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Expected collection interval per connector schedule. */
export const CCM_SCHEDULE_MS: Record<string, number> = {
  hourly: HOUR_MS,
  daily: DAY_MS,
  weekly: 7 * DAY_MS,
};

/**
 * [OP-483] Whether the collector cron (every 15 minutes) runs a connector:
 * never run yet, or its schedule's interval has passed. One cron period of
 * slack, so a run that started a few minutes late does not push the next
 * one out by a whole period.
 */
export function isCcmConnectorDue(
  connector: { schedule: string; lastRunAt: Date | null },
  now: Date,
): boolean {
  if (!connector.lastRunAt) return true;
  const interval = CCM_SCHEDULE_MS[connector.schedule] ?? DAY_MS;
  return (
    now.getTime() - connector.lastRunAt.getTime() >= interval - 15 * 60_000
  );
}

/** Score change (points) that counts as a trend rather than noise. */
export const CCM_TREND_THRESHOLD = 5;

/** Last-run statuses that mean the connector run failed. */
const FAILING_RUN_STATUSES = new Set(["error", "failure", "failed", "fail"]);

interface CcmLatestEvidence {
  controlId: string;
  connectorId: string;
  evaluationResult: string;
  score: number | null;
  collectedAt: Date;
}

interface CcmScorePoint {
  controlId: string;
  score: number | null;
  collectedAt: Date;
}

interface CcmConnectorState {
  id: string;
  isActive: boolean;
  schedule: string;
  lastRunAt: Date | null;
  lastRunStatus: string | null;
  targetControlIds: unknown;
}

function intervalFor(schedule: string | undefined): number {
  return CCM_SCHEDULE_MS[schedule ?? "daily"] ?? DAY_MS;
}

function targetIds(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === "string")
    : [];
}

export function summarizeCcmDashboard(input: {
  latest: CcmLatestEvidence[];
  history: CcmScorePoint[];
  connectors: CcmConnectorState[];
  controlTitles: Map<string, string>;
  now: Date;
}): CCMDashboardData {
  const { latest, history, connectors, controlTitles, now } = input;
  const connectorById = new Map(connectors.map((c) => [c.id, c]));

  // Trend baseline: the window's scores BEFORE the latest evidence.
  const latestAt = new Map(
    latest.map((r) => [r.controlId, r.collectedAt.getTime()]),
  );
  const historyByControl = new Map<string, number[]>();
  for (const point of history) {
    if (point.score === null) continue;
    const cutoff = latestAt.get(point.controlId);
    if (cutoff !== undefined && point.collectedAt.getTime() >= cutoff) continue;
    const list = historyByControl.get(point.controlId) ?? [];
    list.push(point.score);
    historyByControl.set(point.controlId, list);
  }

  let passCount = 0;
  let failCount = 0;
  let degradedCount = 0;
  let errorCount = 0;
  let staleCount = 0;

  const controls: CCMDashboardData["controls"] = latest.map((row) => {
    const score = row.score ?? 0;
    switch (row.evaluationResult) {
      case "pass":
        passCount++;
        break;
      case "fail":
        failCount++;
        break;
      case "degraded":
        degradedCount++;
        break;
      default:
        errorCount++;
    }
    const prior = historyByControl.get(row.controlId) ?? [];
    let trendDirection: "improving" | "stable" | "declining" = "stable";
    if (prior.length > 0 && row.score !== null) {
      const avg = prior.reduce((s, v) => s + v, 0) / prior.length;
      if (row.score - avg >= CCM_TREND_THRESHOLD) trendDirection = "improving";
      else if (avg - row.score >= CCM_TREND_THRESHOLD)
        trendDirection = "declining";
    }
    const schedule = connectorById.get(row.connectorId)?.schedule;
    const isStale =
      now.getTime() - row.collectedAt.getTime() > 2 * intervalFor(schedule);
    if (isStale) staleCount++;
    return {
      controlId: row.controlId,
      controlTitle: controlTitles.get(row.controlId) ?? row.controlId,
      latestResult: row.evaluationResult,
      latestScore: score,
      trendDirection,
      collectedAt: row.collectedAt.toISOString(),
      isStale,
    };
  });

  // Controls an active connector is supposed to monitor, without evidence.
  const withEvidence = new Set(latest.map((r) => r.controlId));
  const pending = new Set<string>();
  for (const c of connectors) {
    if (!c.isActive) continue;
    for (const id of targetIds(c.targetControlIds)) {
      if (!withEvidence.has(id) && controlTitles.has(id)) pending.add(id);
    }
  }
  for (const id of pending) {
    controls.push({
      controlId: id,
      controlTitle: controlTitles.get(id) ?? id,
      latestResult: "pending",
      latestScore: 0,
      trendDirection: "stable",
      collectedAt: null,
      isStale: false,
    });
  }

  // Failing first, then degraded, error, pending, pass; then by title.
  const order: Record<string, number> = {
    fail: 0,
    degraded: 1,
    error: 2,
    pending: 3,
    pass: 4,
  };
  controls.sort(
    (a, b) =>
      (order[a.latestResult] ?? 2) - (order[b.latestResult] ?? 2) ||
      a.controlTitle.localeCompare(b.controlTitle),
  );

  const active = connectors.filter((c) => c.isActive);
  return {
    totalMonitored: controls.length,
    passCount,
    failCount,
    degradedCount,
    errorCount,
    pendingCount: pending.size,
    staleCount,
    connectors: {
      total: connectors.length,
      active: active.length,
      failing: connectors.filter(
        (c) =>
          c.lastRunStatus !== null &&
          FAILING_RUN_STATUSES.has(c.lastRunStatus.toLowerCase()),
      ).length,
      overdue: active.filter(
        (c) =>
          c.lastRunAt === null ||
          now.getTime() - c.lastRunAt.getTime() > 2 * intervalFor(c.schedule),
      ).length,
    },
    controls,
  };
}
