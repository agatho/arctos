// [OP-470] Cron job: data-quality check.
//
// Evaluates every active data-quality rule (`data_validation_rule`) against
// the live records of its entity type, the same evaluation the
// "run" action of the admin page performs, and stores the outcome on the
// rule (last run, checked records, violations, a sample of offending ids).
// A rule that cannot be evaluated is stored as a failed run with its reason,
// never as zero violations.
//
// Per organisation, when the number of violations went UP compared with the
// previous run, `data_quality.violations` is posted to subscribed messaging
// integrations — a daily repeat of an unchanged figure would be noise.

import { db, dataValidationRule, evaluateDataQualityRule } from "@grc/db";
import {
  dataQualityConfigurationSchema,
  workflowEntityTypeSchema,
} from "@grc/shared";
import { and, eq, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { createRunReport } from "../lib/job-runtime";
import { withOrgContext } from "../lib/org-context";
import { postMessagingEvent } from "../lib/messaging";

const JOB = "data-quality-check";

export const processDataQualityCheck = withCronInstrumentation(
  JOB,
  async () => {
    const report = createRunReport(JOB);
    let evaluated = 0;
    let failedRules = 0;
    const increases = new Map<string, string[]>();

    const rules = await db
      .select()
      .from(dataValidationRule)
      .where(eq(dataValidationRule.isActive, true));

    for (const rule of rules) {
      const now = new Date();
      let update: Partial<typeof dataValidationRule.$inferInsert>;
      try {
        const entityType = workflowEntityTypeSchema.parse(rule.entityType);
        const configuration = dataQualityConfigurationSchema.parse(
          rule.configuration ?? {},
        );
        const outcome = await withOrgContext(rule.orgId, async (tx) => {
          await tx.execute(
            sql`SELECT set_config('statement_timeout', '20s', true)`,
          );
          return evaluateDataQualityRule(tx, rule.orgId, {
            entityType,
            fieldName: rule.fieldName,
            ruleType: rule.ruleType,
            configuration,
          });
        });
        update = {
          lastRunAt: now,
          lastRunStatus: "ok",
          lastRunError: null,
          lastCheckedCount: outcome.checked,
          lastViolationCount: outcome.violations,
          lastViolationSample: outcome.sample,
        };
        evaluated += 1;
        if (outcome.violations > (rule.lastViolationCount ?? 0)) {
          const list = increases.get(rule.orgId) ?? [];
          list.push(`• ${rule.name}: ${outcome.violations}`);
          increases.set(rule.orgId, list);
        }
      } catch (err) {
        failedRules += 1;
        update = {
          lastRunAt: now,
          lastRunStatus: "error",
          lastRunError: (err instanceof Error
            ? err.message
            : String(err)
          ).slice(0, 500),
        };
      }
      try {
        await withOrgContext(rule.orgId, (tx) =>
          tx
            .update(dataValidationRule)
            .set(update)
            .where(
              and(
                eq(dataValidationRule.id, rule.id),
                eq(dataValidationRule.orgId, rule.orgId),
              ),
            ),
        );
      } catch (err) {
        report.fail(`rule ${rule.id}`, err);
      }
    }

    for (const [orgId, lines] of increases) {
      try {
        await postMessagingEvent(
          orgId,
          "data_quality.violations",
          {
            title: `Data quality: more violations in ${lines.length} rule(s)`,
            text: lines.join("\n"),
          },
          { job: JOB },
        );
      } catch (err) {
        report.fail(`messaging org ${orgId}`, err);
      }
    }

    return report.toResult({
      processed: rules.length,
      evaluated,
      failedRules,
    });
  },
);
