// Cron Job: Assurance Score Snapshot (Weekly)
// Computes assurance score per module and stores snapshot for trend analysis

import {
  db,
  assuranceScoreSnapshot,
  ASSURANCE_MODULE_KEYS,
  collectAssuranceData,
  moduleConfig,
  organization,
} from "@grc/db";
import { eq, and, isNull } from "drizzle-orm";
import { computeAssuranceScore } from "@grc/shared";
import { withCronInstrumentation } from "../lib/cron-instrument";

import { log } from "../lib/logger";
const ASSURANCE_MODULES = ASSURANCE_MODULE_KEYS;

interface AssuranceSnapshotResult {
  orgsProcessed: number;
  snapshotsCreated: number;
  errors: number;
}

export const processAssuranceSnapshot = withCronInstrumentation(
  "assurance-snapshot",
  async (): Promise<AssuranceSnapshotResult> => {
    const now = new Date();
    const snapshotDate = now.toISOString().split("T")[0];

    let orgsProcessed = 0;
    let snapshotsCreated = 0;
    let errors = 0;

    const orgs = await db
      .select({ id: organization.id })
      .from(organization)
      .where(isNull(organization.deletedAt));

    for (const org of orgs) {
      try {
        // Get enabled modules
        const enabledModules = await db
          .select({ moduleKey: moduleConfig.moduleKey })
          .from(moduleConfig)
          .where(
            and(
              eq(moduleConfig.orgId, org.id),
              eq(moduleConfig.uiStatus, "enabled"),
            ),
          );

        const enabledSet = new Set(enabledModules.map((m) => m.moduleKey));

        for (const mod of ASSURANCE_MODULES) {
          if (!enabledSet.has(mod)) continue;

          try {
            // [OP-367 / OP-545] Measured on the module's own controls
            // (packages/db/src/assurance-data.ts).
            const data = await collectAssuranceData(db, org.id, mod);
            const result = computeAssuranceScore(mod, data);

            await db
              .insert(assuranceScoreSnapshot)
              .values({
                orgId: org.id,
                module: mod,
                score: result.score,
                factors: result.factors,
                recommendations: result.recommendations,
                snapshotDate,
              })
              .onConflictDoUpdate({
                target: [
                  assuranceScoreSnapshot.orgId,
                  assuranceScoreSnapshot.module,
                  assuranceScoreSnapshot.snapshotDate,
                ],
                set: {
                  score: result.score,
                  factors: result.factors,
                  recommendations: result.recommendations,
                  computedAt: new Date(),
                },
              });

            snapshotsCreated++;
          } catch (err) {
            errors++;
            log.error("[cron:assurance-snapshot] Error for org module", {
              orgId: org.id,
              module: mod,
              err,
            });
          }
        }

        orgsProcessed++;
      } catch (err) {
        errors++;
        log.error("[cron:assurance-snapshot] Error for org", {
          orgId: org.id,
          err,
        });
      }
    }

    return { orgsProcessed, snapshotsCreated, errors };
  },
);
