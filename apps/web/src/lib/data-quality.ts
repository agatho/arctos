// [OP-470] Data-quality rules: running one, and the shape the page reads.

import { dataValidationRule, evaluateDataQualityRule } from "@grc/db";
import {
  dataQualityConfigurationSchema,
  WORKFLOW_ENTITIES,
  type WorkflowEntityType,
} from "@grc/shared";
import { and, eq, sql } from "drizzle-orm";
import { withAuditContext, withReadContext, type ApiContext } from "@/lib/api";

type RuleRow = typeof dataValidationRule.$inferSelect;

/** A pattern rule must not hold a connection for long. */
const STATEMENT_TIMEOUT = "20s";

/**
 * Evaluate `rule` against the live records of its entity type and store the
 * outcome on the rule. A rule that cannot be evaluated (a legacy type, a
 * pattern Postgres rejects, a timeout) is stored as a failed run with the
 * reason — it does not count as zero violations.
 */
export async function runDataQualityRule(
  ctx: ApiContext,
  rule: RuleRow,
): Promise<RuleRow> {
  let outcome:
    | { status: "ok"; checked: number; violations: number; sample: string[] }
    | { status: "error"; error: string };
  try {
    if (!(rule.entityType in WORKFLOW_ENTITIES)) {
      throw new Error(`${rule.entityType} is not a checkable entity type`);
    }
    const configuration = dataQualityConfigurationSchema.parse(
      rule.configuration ?? {},
    );
    const result = await withReadContext(ctx, async (tx) => {
      await tx.execute(
        sql`SELECT set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true)`,
      );
      return evaluateDataQualityRule(tx, ctx.orgId, {
        entityType: rule.entityType as WorkflowEntityType,
        fieldName: rule.fieldName,
        ruleType: rule.ruleType,
        configuration,
      });
    });
    outcome = { status: "ok", ...result };
  } catch (err) {
    outcome = {
      status: "error",
      error: (err instanceof Error ? err.message : String(err)).slice(0, 500),
    };
  }

  const now = new Date();
  return withAuditContext(
    ctx,
    async (tx) => {
      const [saved] = await tx
        .update(dataValidationRule)
        .set(
          outcome.status === "ok"
            ? {
                lastRunAt: now,
                lastRunStatus: "ok",
                lastRunError: null,
                lastCheckedCount: outcome.checked,
                lastViolationCount: outcome.violations,
                lastViolationSample: outcome.sample,
              }
            : {
                lastRunAt: now,
                lastRunStatus: "error",
                lastRunError: outcome.error,
              },
        )
        .where(
          and(
            eq(dataValidationRule.id, rule.id),
            eq(dataValidationRule.orgId, ctx.orgId),
          ),
        )
        .returning();
      return saved ?? rule;
    },
    { actionDetail: "data_quality_run" },
  );
}

export function toDataQualityRuleDto(row: RuleRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    entityType: row.entityType,
    field: row.fieldName,
    ruleType: row.ruleType,
    configuration: row.configuration,
    severity: row.severity,
    isActive: row.isActive,
    status: row.isActive ? ("active" as const) : ("inactive" as const),
    violationCount: row.lastViolationCount ?? 0,
    checkedCount: row.lastCheckedCount ?? 0,
    violationSample: row.lastViolationSample ?? [],
    lastRunAt: row.lastRunAt,
    lastRunStatus: row.lastRunStatus,
    lastRunError: row.lastRunError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** The four KPIs of the data-quality page. */
export function dataQualityStats(rows: readonly RuleRow[]) {
  const active = rows.filter((r) => r.isActive);
  const measured = active.filter(
    (r) => r.lastRunStatus === "ok" && (r.lastCheckedCount ?? 0) > 0,
  );
  const checked = measured.reduce((n, r) => n + (r.lastCheckedCount ?? 0), 0);
  const violations = measured.reduce(
    (n, r) => n + (r.lastViolationCount ?? 0),
    0,
  );
  const lastCheck = rows.reduce<Date | null>(
    (latest, r) =>
      r.lastRunAt && (!latest || r.lastRunAt > latest) ? r.lastRunAt : latest,
    null,
  );
  return {
    activeRules: active.length,
    lastCheck,
    // Share of checked records (summed over rules) that broke a rule, in %.
    errorRate:
      checked > 0 ? Math.round((violations / checked) * 1000) / 10 : null,
    openViolations: active.reduce(
      (n, r) =>
        n + (r.lastRunStatus === "ok" ? (r.lastViolationCount ?? 0) : 0),
      0,
    ),
  };
}
