// [OP-472] Read model of `control_monitoring_rule` shared by the list and
// detail routes under /api/v1/controls/monitoring/rules.

import { db, controlMonitoringRule, control, workItem } from "@grc/db";
import { monitoringResultForDisplay } from "@grc/shared";
import { eq, type SQL } from "drizzle-orm";

export function selectMonitoringRules(where: SQL | undefined) {
  return db
    .select({
      id: controlMonitoringRule.id,
      name: controlMonitoringRule.name,
      description: controlMonitoringRule.description,
      controlId: controlMonitoringRule.controlId,
      controlTitle: control.title,
      controlElementId: workItem.elementId,
      ruleType: controlMonitoringRule.ruleType,
      configuration: controlMonitoringRule.configuration,
      checkFrequency: controlMonitoringRule.checkFrequency,
      isActive: controlMonitoringRule.isActive,
      lastCheckedAt: controlMonitoringRule.lastCheckedAt,
      lastResult: controlMonitoringRule.lastResult,
      consecutiveFailures: controlMonitoringRule.consecutiveFailures,
      alertThreshold: controlMonitoringRule.alertThreshold,
      createdAt: controlMonitoringRule.createdAt,
      createdBy: controlMonitoringRule.createdBy,
    })
    .from(controlMonitoringRule)
    .leftJoin(control, eq(control.id, controlMonitoringRule.controlId))
    .leftJoin(workItem, eq(workItem.id, control.workItemId))
    .where(where);
}

type MonitoringRuleRow = Awaited<
  ReturnType<typeof selectMonitoringRules>
>[number];

export function toMonitoringRuleDto(row: MonitoringRuleRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    controlId: row.controlId,
    controlRef: row.controlElementId ?? row.controlTitle ?? "",
    controlTitle: row.controlTitle,
    ruleType: row.ruleType,
    configuration: row.configuration,
    frequency: row.checkFrequency,
    lastResult: monitoringResultForDisplay(row.lastResult),
    /** The stored level: ok | warning | critical | error, or null. */
    lastResultLevel: row.lastResult,
    lastRunAt: row.lastCheckedAt,
    status: row.isActive ? ("active" as const) : ("paused" as const),
    consecutiveFailures: row.consecutiveFailures ?? 0,
    alertThreshold: row.alertThreshold ?? 3,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
  };
}
