// [OP-472] Control monitoring rules: contract, scheduling, evaluation —
// and the CCM dashboard aggregation.

import { describe, it, expect } from "vitest";
import {
  MONITORING_RULE_TYPES,
  MONITORING_FREQUENCIES,
  MONITORING_RESULT_LEVELS,
  MONITORING_THRESHOLD_METRICS,
  MONITORING_TIME_SINCE_EVENTS,
  MONITORING_RULE_STATUSES,
  MONITORING_FREQUENCY_MS,
  createMonitoringRuleSchema,
  updateMonitoringRuleSchema,
  monitoringRuleDefinitionSchema,
  monitoringRuleStatusSchema,
  isMonitoringRuleDue,
  monitoringDataNeeds,
  evaluateMonitoringRule,
  nextConsecutiveFailures,
  shouldAlertMonitoringRule,
  monitoringResultForDisplay,
  type MonitoringRuleDefinition,
} from "../src/schemas";
import {
  summarizeCcmDashboard,
  CCM_SCHEDULE_MS,
  CCM_TREND_THRESHOLD,
} from "../src/lib/ccm-dashboard";

const UUID = "550e8400-e29b-41d4-a716-446655440000";
const NOW = new Date("2026-10-27T12:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);

function def(input: unknown): MonitoringRuleDefinition {
  return monitoringRuleDefinitionSchema.parse(input);
}

describe("monitoring rule contract", () => {
  it("lists the documented vocabularies", () => {
    expect(MONITORING_RULE_TYPES).toEqual([
      "threshold",
      "time_since",
      "trend",
      "anomaly",
      "ratio",
    ]);
    expect(MONITORING_FREQUENCIES).toContain("monthly");
    expect(MONITORING_RESULT_LEVELS).toEqual([
      "ok",
      "warning",
      "critical",
      "error",
    ]);
    expect(MONITORING_THRESHOLD_METRICS).toContain("open_findings");
    expect(MONITORING_TIME_SINCE_EVENTS).toContain("control_test");
    expect(MONITORING_RULE_STATUSES).toEqual(["active", "paused"]);
  });

  it("validates the configuration against the rule type", () => {
    const ok = createMonitoringRuleSchema.safeParse({
      controlId: UUID,
      name: "MFA coverage",
      ruleType: "threshold",
      configuration: { metric: "ccm_score_latest", operator: "gte", value: 98 },
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.checkFrequency).toBe("daily");
      expect(ok.data.alertThreshold).toBe(3);
    }
    expect(
      createMonitoringRuleSchema.safeParse({
        controlId: UUID,
        name: "x",
        ruleType: "threshold",
        configuration: { maxDays: 30, event: "evidence" },
      }).success,
    ).toBe(false);
    expect(
      createMonitoringRuleSchema.safeParse({
        controlId: UUID,
        name: "x",
        ruleType: "time_since",
        configuration: { event: "evidence", maxDays: 30, warningDays: 40 },
      }).success,
    ).toBe(false);
    expect(
      createMonitoringRuleSchema.safeParse({
        name: "no control",
        ruleType: "ratio",
        configuration: { minRatio: 90 },
      }).success,
    ).toBe(false);
  });

  it("requires a configuration when the type changes", () => {
    expect(updateMonitoringRuleSchema.safeParse({}).success).toBe(false);
    expect(
      updateMonitoringRuleSchema.safeParse({ ruleType: "ratio" }).success,
    ).toBe(false);
    expect(
      updateMonitoringRuleSchema.safeParse({
        ruleType: "ratio",
        configuration: { minRatio: 90 },
      }).success,
    ).toBe(true);
    expect(
      monitoringRuleStatusSchema.safeParse({ status: "paused" }).success,
    ).toBe(true);
    expect(
      monitoringRuleStatusSchema.safeParse({ status: "disabled" }).success,
    ).toBe(false);
  });
});

describe("scheduling", () => {
  it("is due when never run or after the interval", () => {
    expect(isMonitoringRuleDue("daily", null, NOW)).toBe(true);
    expect(
      isMonitoringRuleDue("daily", new Date(NOW.getTime() - 2 * 3600_000), NOW),
    ).toBe(false);
    expect(isMonitoringRuleDue("daily", ago(1), NOW)).toBe(true);
    // Five minutes of slack for the hourly job.
    expect(
      isMonitoringRuleDue("hourly", new Date(NOW.getTime() - 57 * 60_000), NOW),
    ).toBe(true);
    expect(isMonitoringRuleDue("weekly", ago(3), NOW)).toBe(false);
    expect(MONITORING_FREQUENCY_MS.weekly).toBe(7 * DAY);
  });

  it("names the data a rule needs", () => {
    expect(
      monitoringDataNeeds(
        def({
          ruleType: "threshold",
          configuration: {
            metric: "ccm_score_latest",
            operator: "gte",
            value: 1,
          },
        }),
      ),
    ).toEqual({ latestCcm: true });
    expect(
      monitoringDataNeeds(
        def({
          ruleType: "time_since",
          configuration: { event: "control_test", maxDays: 90 },
        }),
      ),
    ).toEqual({ event: "control_test" });
    expect(
      monitoringDataNeeds(
        def({ ruleType: "ratio", configuration: { minRatio: 9 } }),
      ),
    ).toEqual({ ccmWindowDays: 30 });
  });
});

describe("evaluateMonitoringRule", () => {
  it("threshold: ok, warning, critical and no data", () => {
    const d = def({
      ruleType: "threshold",
      configuration: {
        metric: "ccm_score_latest",
        operator: "gte",
        value: 90,
        warningValue: 95,
      },
    });
    const at = (score: number | null) =>
      evaluateMonitoringRule(
        d,
        {
          latestCcm:
            score === null ? null : { score, result: "pass", collectedAt: NOW },
        },
        NOW,
      );
    expect(at(97).result).toBe("ok");
    expect(at(93).result).toBe("warning");
    expect(at(80).result).toBe("critical");
    expect(at(80).deviation).toBe(-10);
    expect(at(null).result).toBe("error");
  });

  it("threshold on open findings (lte)", () => {
    const d = def({
      ruleType: "threshold",
      configuration: { metric: "open_findings", operator: "lte", value: 0 },
    });
    expect(evaluateMonitoringRule(d, { openFindings: 0 }, NOW).result).toBe(
      "ok",
    );
    expect(evaluateMonitoringRule(d, { openFindings: 2 }, NOW).result).toBe(
      "critical",
    );
  });

  it("time_since: never, stale and fresh", () => {
    const d = def({
      ruleType: "time_since",
      configuration: { event: "control_test", maxDays: 90, warningDays: 60 },
    });
    expect(evaluateMonitoringRule(d, { lastEventAt: null }, NOW).result).toBe(
      "critical",
    );
    expect(
      evaluateMonitoringRule(d, { lastEventAt: ago(100) }, NOW).result,
    ).toBe("critical");
    expect(
      evaluateMonitoringRule(d, { lastEventAt: ago(70) }, NOW).result,
    ).toBe("warning");
    expect(
      evaluateMonitoringRule(d, { lastEventAt: ago(10) }, NOW).result,
    ).toBe("ok");
  });

  it("trend: compares the earlier and the later half of the window", () => {
    const d = def({
      ruleType: "trend",
      configuration: { maxDecline: 10, warningDecline: 5 },
    });
    const series = (scores: number[]) =>
      scores.map((score, i) => ({
        score,
        result: "pass",
        collectedAt: ago(scores.length - i),
      }));
    expect(
      evaluateMonitoringRule(d, { ccm: series([90, 90, 70, 70]) }, NOW).result,
    ).toBe("critical");
    expect(
      evaluateMonitoringRule(d, { ccm: series([90, 90, 83, 83]) }, NOW).result,
    ).toBe("warning");
    expect(
      evaluateMonitoringRule(d, { ccm: series([70, 70, 90, 90]) }, NOW).result,
    ).toBe("ok");
    expect(evaluateMonitoringRule(d, { ccm: series([90]) }, NOW).result).toBe(
      "error",
    );
  });

  it("anomaly: flags an outlier against the window", () => {
    const d = def({
      ruleType: "anomaly",
      configuration: { zScore: 3, minObservations: 5 },
    });
    const base = [90, 91, 89, 90, 91, 89].map((score, i) => ({
      score,
      result: "pass",
      collectedAt: ago(10 - i),
    }));
    const latest = (score: number) => ({
      score,
      result: "pass",
      collectedAt: ago(1),
    });
    expect(
      evaluateMonitoringRule(d, { ccm: [...base, latest(40)] }, NOW).result,
    ).toBe("critical");
    expect(
      evaluateMonitoringRule(d, { ccm: [...base, latest(90)] }, NOW).result,
    ).toBe("ok");
    expect(
      evaluateMonitoringRule(d, { ccm: base.slice(0, 3) }, NOW).result,
    ).toBe("error");
  });

  it("ratio: share of passing checks", () => {
    const d = def({
      ruleType: "ratio",
      configuration: { minRatio: 80, warningRatio: 95 },
    });
    const checks = (pass: number, fail: number) => [
      ...Array.from({ length: pass }, () => ({
        score: 100,
        result: "pass",
        collectedAt: ago(1),
      })),
      ...Array.from({ length: fail }, () => ({
        score: 0,
        result: "fail",
        collectedAt: ago(1),
      })),
    ];
    expect(evaluateMonitoringRule(d, { ccm: checks(10, 0) }, NOW).result).toBe(
      "ok",
    );
    expect(evaluateMonitoringRule(d, { ccm: checks(9, 1) }, NOW).result).toBe(
      "warning",
    );
    expect(evaluateMonitoringRule(d, { ccm: checks(7, 3) }, NOW).result).toBe(
      "critical",
    );
    expect(evaluateMonitoringRule(d, { ccm: [] }, NOW).result).toBe("error");
  });

  it("tracks the failure streak and alerts once", () => {
    expect(nextConsecutiveFailures(2, "critical")).toBe(3);
    expect(nextConsecutiveFailures(null, "error")).toBe(1);
    expect(nextConsecutiveFailures(5, "ok")).toBe(0);
    expect(shouldAlertMonitoringRule(3, 3)).toBe(true);
    expect(shouldAlertMonitoringRule(4, 3)).toBe(false);
    expect(shouldAlertMonitoringRule(3, null)).toBe(true);
  });

  it("maps stored levels to the page's vocabulary", () => {
    expect(monitoringResultForDisplay("ok")).toBe("pass");
    expect(monitoringResultForDisplay("warning")).toBe("fail");
    expect(monitoringResultForDisplay("critical")).toBe("fail");
    expect(monitoringResultForDisplay("error")).toBe("error");
    expect(monitoringResultForDisplay(null)).toBe("pending");
  });
});

describe("summarizeCcmDashboard", () => {
  const C1 = "11111111-1111-4111-8111-111111111111";
  const C2 = "22222222-2222-4222-8222-222222222222";
  const C3 = "33333333-3333-4333-8333-333333333333";

  it("counts results, trends, stale evidence, pending controls and connector health", () => {
    const data = summarizeCcmDashboard({
      latest: [
        {
          controlId: C1,
          connectorId: "k1",
          evaluationResult: "pass",
          score: 95,
          collectedAt: new Date(NOW.getTime() - 3600_000),
        },
        {
          controlId: C2,
          connectorId: "k1",
          evaluationResult: "fail",
          score: 40,
          collectedAt: ago(5),
        },
      ],
      history: [
        // C1 improved from ~80; the latest row itself is excluded.
        { controlId: C1, score: 80, collectedAt: ago(3) },
        {
          controlId: C1,
          score: 95,
          collectedAt: new Date(NOW.getTime() - 3600_000),
        },
        // C2 declined from ~70.
        { controlId: C2, score: 70, collectedAt: ago(10) },
      ],
      connectors: [
        {
          id: "k1",
          isActive: true,
          schedule: "daily",
          lastRunAt: ago(4),
          lastRunStatus: "error",
          targetControlIds: [C1, C2, C3],
        },
        {
          id: "k2",
          isActive: false,
          schedule: "weekly",
          lastRunAt: null,
          lastRunStatus: null,
          targetControlIds: [],
        },
      ],
      controlTitles: new Map([
        [C1, "Access review"],
        [C2, "Patch management"],
        [C3, "Backup"],
      ]),
      now: NOW,
    });

    expect(data.totalMonitored).toBe(3);
    expect(data.passCount).toBe(1);
    expect(data.failCount).toBe(1);
    expect(data.pendingCount).toBe(1);
    expect(data.staleCount).toBe(1); // C2: 5 days old on a daily connector
    expect(data.connectors).toEqual({
      total: 2,
      active: 1,
      failing: 1,
      overdue: 1,
    });
    // Failing first, pending before passing.
    expect(data.controls.map((c) => c.controlId)).toEqual([C2, C3, C1]);
    const byId = new Map(data.controls.map((c) => [c.controlId, c]));
    expect(byId.get(C1)!.trendDirection).toBe("improving");
    expect(byId.get(C2)!.trendDirection).toBe("declining");
    expect(byId.get(C3)!.latestResult).toBe("pending");
    expect(CCM_SCHEDULE_MS.hourly).toBe(3600_000);
    expect(CCM_TREND_THRESHOLD).toBeGreaterThan(0);
  });

  it("is empty without connectors and evidence", () => {
    const data = summarizeCcmDashboard({
      latest: [],
      history: [],
      connectors: [],
      controlTitles: new Map(),
      now: NOW,
    });
    expect(data.totalMonitored).toBe(0);
    expect(data.controls).toEqual([]);
  });
});
