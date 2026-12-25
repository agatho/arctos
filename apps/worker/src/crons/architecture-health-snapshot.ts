// Sprint 37: Architecture Health Snapshot Worker
// Runs monthly (1st of month) — computes and stores health score snapshot
//
// [OP-385] Computed the score itself, with the constant 80 for integration
// complexity and single points of failure, 100 for every factor without
// data, and spof_count = 0 although nothing counts single points of
// failure. It now stores what computeArchitectureHealth (@grc/db, shared
// with GET /eam/health-score) measures: unmeasured factors stay null, and an
// organisation with nothing measured gets no snapshot (overall_score is a
// required column, and a score of nothing is not a score).

import {
  db,
  architectureHealthSnapshot,
  computeArchitectureHealth,
  organization,
} from "@grc/db";

import { withCronInstrumentation } from "../lib/cron-instrument";
import { reportJobError } from "../lib/job-runtime";

export const processArchitectureHealthSnapshot = withCronInstrumentation(
  "architecture-health-snapshot",
  async (): Promise<{ orgsProcessed: number; skipped: number }> => {
    const orgs = await db.select({ id: organization.id }).from(organization);

    let orgsProcessed = 0;
    let skipped = 0;

    for (const org of orgs) {
      try {
        const health = await computeArchitectureHealth(db, org.id);
        if (health.overall === null) {
          skipped++;
          continue;
        }

        await db.insert(architectureHealthSnapshot).values({
          orgId: org.id,
          overallScore: health.overall,
          portfolioAgeScore: health.portfolioAge,
          technologyCurrencyScore: health.techCurrency,
          integrationComplexityScore: health.integrationComplexity,
          spofCount: null,
          ruleViolations: health.ruleViolations,
          dataFlowComplianceScore: health.dataFlowCompliance,
        });

        orgsProcessed++;
      } catch (err) {
        // [WP9 · S10-11] was a silent catch — see lib/job-runtime.ts
        reportJobError(
          { job: "architecture-health-snapshot", scope: "organization" },
          err,
        );
      }
    }

    return { orgsProcessed, skipped };
  },
);
