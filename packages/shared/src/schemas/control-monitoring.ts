import { z } from "zod";

// [OP-472] Control monitoring rules (tables `control_monitoring_rule` and
// `control_monitoring_result`, migration 0080). A rule watches ONE control
// and is evaluated by the worker job `control-monitoring-evaluator` at its
// check frequency. Everything a rule can observe already exists in the
// database: CCM evidence (`ccm_evidence`), control tests (`control_test`),
// uploaded evidence (`evidence`) and findings (`finding`).
//
// Result levels are stored as documented on the table: ok | warning |
// critical | error. `error` means the rule could not be evaluated (no data).

export const MONITORING_RULE_TYPES = [
  "threshold",
  "time_since",
  "trend",
  "anomaly",
  "ratio",
] as const;

export const MONITORING_FREQUENCIES = [
  "hourly",
  "daily",
  "weekly",
  "monthly",
] as const;
type MonitoringFrequency = (typeof MONITORING_FREQUENCIES)[number];

export const MONITORING_RESULT_LEVELS = [
  "ok",
  "warning",
  "critical",
  "error",
] as const;
type MonitoringResultLevel = (typeof MONITORING_RESULT_LEVELS)[number];

export const MONITORING_THRESHOLD_METRICS = [
  /** Score (0..100) of the latest CCM evidence for the control. */
  "ccm_score_latest",
  /** Share (percent) of completed tests in the window rated effective. */
  "test_effectiveness_rate",
  /** Number of findings on the control that are not yet resolved. */
  "open_findings",
] as const;
type MonitoringThresholdMetric = (typeof MONITORING_THRESHOLD_METRICS)[number];

export const MONITORING_TIME_SINCE_EVENTS = [
  "control_test",
  "evidence",
  "ccm_evidence",
] as const;
type MonitoringTimeSinceEvent = (typeof MONITORING_TIME_SINCE_EVENTS)[number];

const operator = z.enum(["gte", "gt", "lte", "lt"]);
const windowDays = z.number().int().min(1).max(365);

const thresholdConfig = z.object({
  metric: z.enum(MONITORING_THRESHOLD_METRICS),
  operator,
  /** The condition `metric <operator> value` must hold, else critical. */
  value: z.number(),
  /** Optional earlier bound: failing it (but not `value`) is a warning. */
  warningValue: z.number().optional(),
  windowDays: windowDays.default(90),
});

const timeSinceConfig = z
  .object({
    event: z.enum(MONITORING_TIME_SINCE_EVENTS),
    maxDays: z.number().int().min(1).max(3650),
    warningDays: z.number().int().min(1).max(3650).optional(),
  })
  .refine((c) => c.warningDays === undefined || c.warningDays < c.maxDays, {
    message: "warningDays must be below maxDays",
    path: ["warningDays"],
  });

const trendConfig = z
  .object({
    windowDays: windowDays.default(30),
    /** Largest tolerated drop of the mean CCM score (points). */
    maxDecline: z.number().min(0).max(100),
    warningDecline: z.number().min(0).max(100).optional(),
  })
  .refine(
    (c) => c.warningDecline === undefined || c.warningDecline < c.maxDecline,
    {
      message: "warningDecline must be below maxDecline",
      path: ["warningDecline"],
    },
  );

const anomalyConfig = z.object({
  windowDays: windowDays.default(30),
  /** Standard deviations from the window mean that count as an anomaly. */
  zScore: z.number().min(0.5).max(10).default(3),
  minObservations: z.number().int().min(3).max(1000).default(5),
});

const ratioConfig = z
  .object({
    windowDays: windowDays.default(30),
    /** Minimum share (percent) of passing CCM checks in the window. */
    minRatio: z.number().min(0).max(100),
    warningRatio: z.number().min(0).max(100).optional(),
  })
  .refine((c) => c.warningRatio === undefined || c.warningRatio > c.minRatio, {
    message: "warningRatio must be above minRatio",
    path: ["warningRatio"],
  });

/** `ruleType` and its `configuration` always travel together. */
export const monitoringRuleDefinitionSchema = z.discriminatedUnion("ruleType", [
  z.object({
    ruleType: z.literal("threshold"),
    configuration: thresholdConfig,
  }),
  z.object({
    ruleType: z.literal("time_since"),
    configuration: timeSinceConfig,
  }),
  z.object({ ruleType: z.literal("trend"), configuration: trendConfig }),
  z.object({ ruleType: z.literal("anomaly"), configuration: anomalyConfig }),
  z.object({ ruleType: z.literal("ratio"), configuration: ratioConfig }),
]);
export type MonitoringRuleDefinition = z.infer<
  typeof monitoringRuleDefinitionSchema
>;

const ruleBase = z.object({
  controlId: z.string().guid(),
  name: z.string().trim().min(1).max(255),
  description: z.string().max(5000).optional(),
  checkFrequency: z.enum(MONITORING_FREQUENCIES).default("daily"),
  /** Consecutive non-ok results after which the owners are alerted. */
  alertThreshold: z.number().int().min(1).max(100).default(3),
  isActive: z.boolean().default(true),
});

export const createMonitoringRuleSchema = z.intersection(
  ruleBase,
  monitoringRuleDefinitionSchema,
);

export const updateMonitoringRuleSchema = z
  .object({
    controlId: z.string().guid().optional(),
    name: z.string().trim().min(1).max(255).optional(),
    description: z.string().max(5000).nullable().optional(),
    checkFrequency: z.enum(MONITORING_FREQUENCIES).optional(),
    alertThreshold: z.number().int().min(1).max(100).optional(),
    ruleType: z.enum(MONITORING_RULE_TYPES).optional(),
    /** Validated against `ruleType` (the new or the stored one). */
    configuration: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "At least one field must be provided",
  })
  .refine((v) => v.ruleType === undefined || v.configuration !== undefined, {
    message: "Changing ruleType requires a configuration for the new type",
    path: ["configuration"],
  });

export const MONITORING_RULE_STATUSES = ["active", "paused"] as const;

export const monitoringRuleStatusSchema = z.object({
  status: z.enum(MONITORING_RULE_STATUSES),
});

// ─── Scheduling ─────────────────────────────────────────────

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const MONITORING_FREQUENCY_MS: Record<MonitoringFrequency, number> = {
  hourly: HOUR_MS,
  daily: DAY_MS,
  weekly: 7 * DAY_MS,
  monthly: 30 * DAY_MS,
};

/**
 * A rule is due when it never ran or its interval has elapsed. Five minutes
 * of slack keep an hourly job from skipping a rule whose previous check
 * finished a few seconds after the hour.
 */
export function isMonitoringRuleDue(
  frequency: string,
  lastCheckedAt: Date | null,
  now: Date,
): boolean {
  if (!lastCheckedAt) return true;
  const interval =
    MONITORING_FREQUENCY_MS[frequency as MonitoringFrequency] ?? DAY_MS;
  return now.getTime() - lastCheckedAt.getTime() >= interval - 5 * 60 * 1000;
}

// ─── Evaluation ─────────────────────────────────────────────

interface CcmObservation {
  score: number | null;
  /** pass | fail | degraded | error */
  result: string;
  collectedAt: Date;
}

/** What the evaluator needs; the caller loads exactly this. */
export interface MonitoringObservations {
  /** CCM evidence of the control inside the window, any order. */
  ccm?: CcmObservation[];
  /** Latest CCM evidence regardless of the window. */
  latestCcm?: CcmObservation | null;
  /** time_since: timestamp of the latest event, null if there never was one. */
  lastEventAt?: Date | null;
  /** threshold/test_effectiveness_rate: percent, null without completed tests. */
  testEffectivenessRate?: number | null;
  /** threshold/open_findings */
  openFindings?: number;
}

export interface MonitoringEvaluation {
  result: MonitoringResultLevel;
  value: number | null;
  expectedValue: number | null;
  deviation: number | null;
  details: Record<string, unknown>;
}

/** Data a rule needs, so the caller can load only that. */
export function monitoringDataNeeds(def: MonitoringRuleDefinition): {
  ccmWindowDays?: number;
  latestCcm?: boolean;
  event?: MonitoringTimeSinceEvent;
  metric?: MonitoringThresholdMetric;
  metricWindowDays?: number;
} {
  switch (def.ruleType) {
    case "threshold":
      return def.configuration.metric === "ccm_score_latest"
        ? { latestCcm: true }
        : {
            metric: def.configuration.metric,
            metricWindowDays: def.configuration.windowDays,
          };
    case "time_since":
      return { event: def.configuration.event };
    default:
      return { ccmWindowDays: def.configuration.windowDays };
  }
}

function holds(op: "gte" | "gt" | "lte" | "lt", v: number, bound: number) {
  switch (op) {
    case "gte":
      return v >= bound;
    case "gt":
      return v > bound;
    case "lte":
      return v <= bound;
    case "lt":
      return v < bound;
  }
}

const round = (v: number, digits = 4) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

function noData(reason: string, extra: Record<string, unknown> = {}) {
  return {
    result: "error" as const,
    value: null,
    expectedValue: null,
    deviation: null,
    details: { reason, ...extra },
  };
}

function mean(values: number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

/** Scored observations, oldest first. */
function scoreSeries(obs: MonitoringObservations): number[] {
  return (obs.ccm ?? [])
    .flatMap((o) =>
      o.score === null ? [] : [{ score: o.score, at: o.collectedAt.getTime() }],
    )
    .sort((a, b) => a.at - b.at)
    .map((o) => o.score);
}

export function evaluateMonitoringRule(
  def: MonitoringRuleDefinition,
  obs: MonitoringObservations,
  now: Date,
): MonitoringEvaluation {
  switch (def.ruleType) {
    case "threshold": {
      const c = def.configuration;
      const value =
        c.metric === "ccm_score_latest"
          ? (obs.latestCcm?.score ?? null)
          : c.metric === "test_effectiveness_rate"
            ? (obs.testEffectivenessRate ?? null)
            : (obs.openFindings ?? null);
      if (value === null) return noData("no_data", { metric: c.metric });
      const result: MonitoringResultLevel = !holds(c.operator, value, c.value)
        ? "critical"
        : c.warningValue !== undefined &&
            !holds(c.operator, value, c.warningValue)
          ? "warning"
          : "ok";
      return {
        result,
        value: round(value),
        expectedValue: c.value,
        deviation: round(value - c.value),
        details: { metric: c.metric, operator: c.operator },
      };
    }
    case "time_since": {
      const c = def.configuration;
      if (!obs.lastEventAt) {
        return {
          result: "critical",
          value: null,
          expectedValue: c.maxDays,
          deviation: null,
          details: { event: c.event, reason: "never_occurred" },
        };
      }
      const days = (now.getTime() - obs.lastEventAt.getTime()) / DAY_MS;
      const result: MonitoringResultLevel =
        days > c.maxDays
          ? "critical"
          : c.warningDays !== undefined && days > c.warningDays
            ? "warning"
            : "ok";
      return {
        result,
        value: round(days, 2),
        expectedValue: c.maxDays,
        deviation: round(days - c.maxDays, 2),
        details: {
          event: c.event,
          lastEventAt: obs.lastEventAt.toISOString(),
        },
      };
    }
    case "trend": {
      const c = def.configuration;
      const series = scoreSeries(obs);
      if (series.length < 2) {
        return noData("insufficient_data", { observations: series.length });
      }
      const half = Math.floor(series.length / 2);
      const earlier = mean(series.slice(0, half));
      const later = mean(series.slice(half));
      const decline = earlier - later;
      const result: MonitoringResultLevel =
        decline > c.maxDecline
          ? "critical"
          : c.warningDecline !== undefined && decline > c.warningDecline
            ? "warning"
            : "ok";
      return {
        result,
        value: round(decline, 2),
        expectedValue: c.maxDecline,
        deviation: round(decline - c.maxDecline, 2),
        details: {
          observations: series.length,
          earlierMean: round(earlier, 2),
          laterMean: round(later, 2),
        },
      };
    }
    case "anomaly": {
      const c = def.configuration;
      const series = scoreSeries(obs);
      const latest = series[series.length - 1];
      const baseline = series.slice(0, -1);
      if (latest === undefined || baseline.length < c.minObservations) {
        return noData("insufficient_data", {
          observations: baseline.length,
          required: c.minObservations,
        });
      }
      const m = mean(baseline);
      const sd = Math.sqrt(
        baseline.reduce((s, v) => s + (v - m) ** 2, 0) / baseline.length,
      );
      const diff = latest - m;
      const z = sd === 0 ? (diff === 0 ? 0 : Infinity) : Math.abs(diff) / sd;
      return {
        result: z > c.zScore ? "critical" : "ok",
        value: latest,
        expectedValue: round(m, 2),
        deviation: round(diff, 2),
        details: {
          zScore: Number.isFinite(z) ? round(z, 2) : null,
          threshold: c.zScore,
          standardDeviation: round(sd, 2),
          observations: baseline.length,
        },
      };
    }
    case "ratio": {
      const c = def.configuration;
      const window = obs.ccm ?? [];
      if (window.length === 0) return noData("no_data");
      const passing = window.filter((o) => o.result === "pass").length;
      const ratio = (passing / window.length) * 100;
      const result: MonitoringResultLevel =
        ratio < c.minRatio
          ? "critical"
          : c.warningRatio !== undefined && ratio < c.warningRatio
            ? "warning"
            : "ok";
      return {
        result,
        value: round(ratio, 2),
        expectedValue: c.minRatio,
        deviation: round(ratio - c.minRatio, 2),
        details: { passing, total: window.length },
      };
    }
  }
}

/** A non-ok result extends the failure streak; ok ends it. */
export function nextConsecutiveFailures(
  previous: number | null,
  result: MonitoringResultLevel,
): number {
  return result === "ok" ? 0 : (previous ?? 0) + 1;
}

/** Alert exactly once, when the streak reaches the threshold. */
export function shouldAlertMonitoringRule(
  failures: number,
  alertThreshold: number | null,
): boolean {
  return failures === (alertThreshold ?? 3);
}

/** The vocabulary of the monitoring page. */
export function monitoringResultForDisplay(
  level: string | null,
): "pass" | "fail" | "error" | "pending" {
  if (level === "ok") return "pass";
  if (level === "warning" || level === "critical") return "fail";
  if (level === "error") return "error";
  return "pending";
}
