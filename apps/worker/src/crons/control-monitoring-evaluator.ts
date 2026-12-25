// Cron Job: Control Monitoring Evaluator (HOURLY)
//
// [OP-472] Evaluates every active `control_monitoring_rule` whose check
// frequency has elapsed, writes one `control_monitoring_result` per check
// and keeps the rule's last result and failure streak up to date. When the
// streak reaches the rule's alert threshold, the control owner and the rule's
// author are notified once.
//
// Every value a rule compares is measured from data that already exists:
// CCM evidence, control tests, uploaded evidence and findings of the rule's
// control. A rule that cannot be evaluated — no data, or a stored
// configuration that no longer validates — is recorded as `error` with the
// reason, never as a pass.

import {
  db,
  controlMonitoringRule,
  controlMonitoringResult,
  control,
  ccmEvidence,
  controlTest,
  evidence,
  finding,
} from "@grc/db";
import {
  evaluateMonitoringRule,
  isMonitoringRuleDue,
  monitoringDataNeeds,
  monitoringRuleDefinitionSchema,
  nextConsecutiveFailures,
  shouldAlertMonitoringRule,
  type MonitoringEvaluation,
  type MonitoringObservations,
  type MonitoringRuleDefinition,
} from "@grc/shared";
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { createRunReport, withOrgContext } from "../lib/job-runtime";
import { insertNotification } from "../lib/notify";

export const controlMonitoringEvaluatorCron = "20 * * * *"; // hourly, :20

const JOB = "control-monitoring-evaluator";
const DAY_MS = 24 * 60 * 60 * 1000;
/** Upper bound of CCM evidence rows read for one window. */
const MAX_WINDOW_ROWS = 5000;
const UNRESOLVED_FINDING_STATUSES = [
  "identified",
  "in_remediation",
  "remediated",
] as const;

interface RuleRow {
  id: string;
  orgId: string;
  controlId: string | null;
  name: string;
  ruleType: string;
  configuration: unknown;
  checkFrequency: string;
  lastCheckedAt: Date | null;
  consecutiveFailures: number | null;
  alertThreshold: number | null;
  createdBy: string | null;
  controlTitle: string | null;
  controlOwnerId: string | null;
}

async function loadObservations(
  rule: RuleRow & { controlId: string },
  def: MonitoringRuleDefinition,
  now: Date,
): Promise<MonitoringObservations> {
  const needs = monitoringDataNeeds(def);
  const obs: MonitoringObservations = {};
  const ccmScope = and(
    eq(ccmEvidence.orgId, rule.orgId),
    eq(ccmEvidence.controlId, rule.controlId),
  );

  if (needs.latestCcm) {
    const [row] = await db
      .select({
        score: ccmEvidence.score,
        result: ccmEvidence.evaluationResult,
        collectedAt: ccmEvidence.collectedAt,
      })
      .from(ccmEvidence)
      .where(ccmScope)
      .orderBy(desc(ccmEvidence.collectedAt))
      .limit(1);
    obs.latestCcm = row ?? null;
  }

  if (needs.ccmWindowDays !== undefined) {
    const since = new Date(now.getTime() - needs.ccmWindowDays * DAY_MS);
    obs.ccm = await db
      .select({
        score: ccmEvidence.score,
        result: ccmEvidence.evaluationResult,
        collectedAt: ccmEvidence.collectedAt,
      })
      .from(ccmEvidence)
      .where(and(ccmScope, gte(ccmEvidence.collectedAt, since)))
      .orderBy(desc(ccmEvidence.collectedAt))
      .limit(MAX_WINDOW_ROWS);
  }

  if (needs.event === "ccm_evidence") {
    const [row] = await db
      .select({ at: sql<Date | null>`max(${ccmEvidence.collectedAt})` })
      .from(ccmEvidence)
      .where(ccmScope);
    obs.lastEventAt = row?.at ? new Date(row.at) : null;
  } else if (needs.event === "control_test") {
    const [row] = await db
      .select({
        at: sql<Date | null>`max(coalesce(${controlTest.testDate}::timestamptz, ${controlTest.updatedAt}))`,
      })
      .from(controlTest)
      .where(
        and(
          eq(controlTest.orgId, rule.orgId),
          eq(controlTest.controlId, rule.controlId),
          eq(controlTest.status, "completed"),
          isNull(controlTest.deletedAt),
        ),
      );
    obs.lastEventAt = row?.at ? new Date(row.at) : null;
  } else if (needs.event === "evidence") {
    const [row] = await db
      .select({ at: sql<Date | null>`max(${evidence.createdAt})` })
      .from(evidence)
      .where(
        and(
          eq(evidence.orgId, rule.orgId),
          eq(evidence.entityType, "control"),
          eq(evidence.entityId, rule.controlId),
          isNull(evidence.deletedAt),
        ),
      );
    obs.lastEventAt = row?.at ? new Date(row.at) : null;
  }

  if (needs.metric === "test_effectiveness_rate") {
    const since = new Date(
      now.getTime() - (needs.metricWindowDays ?? 90) * DAY_MS,
    );
    const [row] = await db
      .select({
        rated: sql<number>`(count(*) FILTER (WHERE ${controlTest.toeResult} IS NOT NULL AND ${controlTest.toeResult} <> 'not_tested'))::int`,
        effective: sql<number>`(count(*) FILTER (WHERE ${controlTest.toeResult} = 'effective'))::int`,
      })
      .from(controlTest)
      .where(
        and(
          eq(controlTest.orgId, rule.orgId),
          eq(controlTest.controlId, rule.controlId),
          eq(controlTest.status, "completed"),
          isNull(controlTest.deletedAt),
          gte(controlTest.updatedAt, since),
        ),
      );
    obs.testEffectivenessRate =
      row && row.rated > 0 ? (row.effective / row.rated) * 100 : null;
  } else if (needs.metric === "open_findings") {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(finding)
      .where(
        and(
          eq(finding.orgId, rule.orgId),
          eq(finding.controlId, rule.controlId),
          inArray(finding.status, [...UNRESOLVED_FINDING_STATUSES]),
          isNull(finding.deletedAt),
        ),
      );
    obs.openFindings = row?.n ?? 0;
  }

  return obs;
}

export const processControlMonitoringEvaluator = withCronInstrumentation(
  JOB,
  async () => {
    const report = createRunReport(JOB);
    const now = new Date();
    let evaluated = 0;
    let alerts = 0;

    const rules: RuleRow[] = await db
      .select({
        id: controlMonitoringRule.id,
        orgId: controlMonitoringRule.orgId,
        controlId: controlMonitoringRule.controlId,
        name: controlMonitoringRule.name,
        ruleType: controlMonitoringRule.ruleType,
        configuration: controlMonitoringRule.configuration,
        checkFrequency: controlMonitoringRule.checkFrequency,
        lastCheckedAt: controlMonitoringRule.lastCheckedAt,
        consecutiveFailures: controlMonitoringRule.consecutiveFailures,
        alertThreshold: controlMonitoringRule.alertThreshold,
        createdBy: controlMonitoringRule.createdBy,
        controlTitle: control.title,
        controlOwnerId: control.ownerId,
      })
      .from(controlMonitoringRule)
      .leftJoin(control, eq(control.id, controlMonitoringRule.controlId))
      .where(eq(controlMonitoringRule.isActive, true));

    const due = rules.filter((r) =>
      isMonitoringRuleDue(r.checkFrequency, r.lastCheckedAt, now),
    );

    for (const rule of due) {
      try {
        let evaluation: MonitoringEvaluation;
        const parsed = monitoringRuleDefinitionSchema.safeParse({
          ruleType: rule.ruleType,
          configuration: rule.configuration,
        });
        if (!parsed.success) {
          evaluation = {
            result: "error",
            value: null,
            expectedValue: null,
            deviation: null,
            details: { reason: "invalid_configuration" },
          };
        } else if (!rule.controlId || rule.controlTitle === null) {
          evaluation = {
            result: "error",
            value: null,
            expectedValue: null,
            deviation: null,
            details: { reason: "control_missing" },
          };
        } else {
          const obs = await loadObservations(
            { ...rule, controlId: rule.controlId },
            parsed.data,
            now,
          );
          evaluation = evaluateMonitoringRule(parsed.data, obs, now);
        }

        const failures = nextConsecutiveFailures(
          rule.consecutiveFailures,
          evaluation.result,
        );

        await withOrgContext(rule.orgId, async (tx) => {
          await tx.insert(controlMonitoringResult).values({
            ruleId: rule.id,
            orgId: rule.orgId,
            result: evaluation.result,
            value: evaluation.value === null ? null : String(evaluation.value),
            expectedValue:
              evaluation.expectedValue === null
                ? null
                : String(evaluation.expectedValue),
            deviation:
              evaluation.deviation === null
                ? null
                : String(evaluation.deviation),
            details: evaluation.details,
            checkedAt: now,
          });
          await tx
            .update(controlMonitoringRule)
            .set({
              lastCheckedAt: now,
              lastResult: evaluation.result,
              consecutiveFailures: failures,
            })
            .where(eq(controlMonitoringRule.id, rule.id));
        });
        evaluated++;

        if (shouldAlertMonitoringRule(failures, rule.alertThreshold)) {
          const recipients = new Set(
            [rule.controlOwnerId, rule.createdBy].filter(
              (x): x is string => !!x,
            ),
          );
          const controlTitle = rule.controlTitle ?? "-";
          for (const userId of recipients) {
            const written = await insertNotification(
              {
                userId,
                orgId: rule.orgId,
                type: "escalation" as const,
                entityType: "control_monitoring_rule",
                entityId: rule.id,
                title: `Control monitoring: ${rule.name}`,
                message: `The monitoring rule '${rule.name}' for control '${controlTitle}' has failed ${failures} times in a row.`,
                channel: "both" as const,
                templateKey: "control_monitoring_alert",
                templateData: {
                  ruleId: rule.id,
                  controlId: rule.controlId,
                  result: evaluation.result,
                  bodyKey: "control_monitoring_alert",
                  bodyParams: {
                    ruleName: rule.name,
                    controlTitle,
                    failures,
                  },
                },
                createdAt: now,
                updatedAt: now,
              },
              { job: JOB, dedupeWindow: "day" },
            );
            if (written) alerts++;
          }
        }
      } catch (err) {
        report.fail(`rule ${rule.id}`, err);
      }
    }

    return report.toResult({
      rules: rules.length,
      due: due.length,
      evaluated,
      alerts,
    });
  },
);
