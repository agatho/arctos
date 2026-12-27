// Sprint 36: EAM Rule Evaluator Worker
// Runs daily — evaluates architecture rules and generates/resolves violations

import { db, architectureRule, architectureRuleViolation } from "@grc/db";
import { eq, and, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { reportJobError } from "../lib/job-runtime";

export const processEamRuleEvaluator = withCronInstrumentation(
  "eam-rule-evaluator",
  async (): Promise<{
    rulesEvaluated: number;
    newViolations: number;
    resolvedViolations: number;
  }> => {
    let newViolations = 0;
    let resolvedViolations = 0;

    // Get all active rules across all orgs
    const rules = await db
      .select()
      .from(architectureRule)
      .where(eq(architectureRule.isActive, true));

    for (const rule of rules) {
      try {
        // ── [N-2 · Wave 6a] FINDING: `rule.condition` is not read ──
        //
        // Here stood `const condition = rule.condition as Record<…>` — and
        // no line below touched the variable. Only `rule.ruleType` is
        // evaluated, with hard-wired SQL per type.
        //
        // The column `architecture_rule.condition` is therefore a
        // setting without effect: two rules of the same type with
        // different conditions yield the same violations. The same
        // shape as `automation_rule.cooldown_minutes` (see
        // `packages/automation/src/rule-engine.ts`) — except that here it
        // cannot be fixed in one line: there is no evaluator for these
        // conditions; the SQL per type is the whole implementation. That
        // is a feature, not a clean-up, and is therefore recorded as a
        // finding in `docs/UMSETZUNG-WELLE-6A.md` §5 instead of being
        // half-built here.
        const ruleType = rule.ruleType;

        // Evaluate based on rule type
        let violatingElementIds: string[] = [];

        if (ruleType === "lifecycle") {
          // Check for applications past EOL still active
          const results = await db.execute(sql`
          SELECT ae.id FROM architecture_element ae
          JOIN application_portfolio ap ON ap.element_id = ae.id
          WHERE ae.org_id = ${rule.orgId}
            AND ap.lifecycle_status IN ('end_of_life', 'retired')
            AND ae.status = 'active'
        `);
          violatingElementIds = (results as unknown as { id: string }[]).map(
            (r) => r.id,
          );
        } else if (ruleType === "classification") {
          // Check for missing data classification
          const results = await db.execute(sql`
          SELECT ae.id FROM architecture_element ae
          JOIN application_portfolio ap ON ap.element_id = ae.id
          WHERE ae.org_id = ${rule.orgId}
            AND ae.criticality = 'critical'
            AND ap.data_classification IS NULL
        `);
          violatingElementIds = (results as unknown as { id: string }[]).map(
            (r) => r.id,
          );
        }

        // Create new violations
        for (const elementId of violatingElementIds) {
          const [existing] = await db
            .select({ id: architectureRuleViolation.id })
            .from(architectureRuleViolation)
            .where(
              and(
                eq(architectureRuleViolation.ruleId, rule.id),
                eq(architectureRuleViolation.elementId, elementId),
                eq(architectureRuleViolation.status, "open"),
              ),
            );

          if (!existing) {
            await db.insert(architectureRuleViolation).values({
              ruleId: rule.id,
              elementId,
              orgId: rule.orgId,
              violationDetail: `Rule '${rule.name}' violated`,
            });
            newViolations++;
          }
        }

        // Resolve violations that no longer apply.
        // With no violating element left, every open violation of the rule
        // is resolved. `NOT IN (NULL)` is never true, so that case needs
        // its own statement -- it used to resolve nothing.
        const stillViolating =
          violatingElementIds.length > 0
            ? sql`AND element_id NOT IN (${sql.join(
                violatingElementIds.map((id) => sql`${id}`),
                sql`,`,
              )})`
            : sql``;
        const resolved = await db.execute(sql`
        UPDATE architecture_rule_violation
        SET status = 'resolved', resolved_at = NOW()
        WHERE rule_id = ${rule.id}
          AND status = 'open'
          ${stillViolating}
        RETURNING id
      `);
        resolvedViolations += (resolved as unknown as unknown[]).length;

        // Update last evaluated
        await db
          .update(architectureRule)
          .set({ lastEvaluatedAt: new Date() })
          .where(eq(architectureRule.id, rule.id));
      } catch (err) {
        // [WP9 · S10-11] was a silent catch — see lib/job-runtime.ts
        reportJobError(
          { job: "eam-rule-evaluator", scope: "Update last evaluated" },
          err,
        );
      }
    }

    return { rulesEvaluated: rules.length, newViolations, resolvedViolations };
  },
);
