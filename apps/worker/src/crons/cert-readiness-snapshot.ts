// Cron Job: Certification Readiness Snapshot (Weekly)
// Computes certification readiness score and creates immutable snapshot for trend analysis

import {
  db,
  certificationReadinessSnapshot,
  soaEntry,
  organization,
  evaluateCertReadinessChecks,
} from "@grc/db";
import { eq, and, isNull, sql, or } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import {
  CERT_READINESS_CHECKS,
  computeCertReadinessScore,
  type CertReadinessCheckResult,
} from "@grc/shared";

import { log } from "../lib/logger";
interface CertSnapshotResult {
  orgsProcessed: number;
  snapshotsCreated: number;
  errors: number;
}

export const processCertReadinessSnapshot = withCronInstrumentation(
  "cert-readiness-snapshot",
  async (): Promise<CertSnapshotResult> => {
    const now = new Date();

    let orgsProcessed = 0;
    let snapshotsCreated = 0;
    let errors = 0;

    try {
      const orgs = await db
        .select({ id: organization.id })
        .from(organization)
        .where(isNull(organization.deletedAt));

      for (const org of orgs) {
        try {
          orgsProcessed++;

          // Run all readiness checks for this org
          const checks: CertReadinessCheckResult[] = [];

          // [OP-366] Same evaluation as the readiness route; three checks
          // used to be hardcoded here (two always passed, one always failed).
          const evaluated = await evaluateCertReadinessChecks(db, org.id, now);
          for (const checkDef of CERT_READINESS_CHECKS) {
            checks.push({
              id: checkDef.id,
              labelEN: checkDef.labelEN,
              category: checkDef.category,
              passed: evaluated[checkDef.id]?.passed ?? false,
              details: evaluated[checkDef.id]?.details,
            });
          }

          const readiness = computeCertReadinessScore(checks);

          // Count gaps
          const [{ gapCount }] = await db
            .select({ gapCount: sql<number>`count(*)::int` })
            .from(soaEntry)
            .where(
              and(
                eq(soaEntry.orgId, org.id),
                or(
                  eq(soaEntry.applicability, "applicable"),
                  eq(soaEntry.applicability, "partially_applicable"),
                ),
                or(
                  eq(soaEntry.implementation, "not_implemented"),
                  eq(soaEntry.implementation, "planned"),
                  eq(soaEntry.implementation, "partially_implemented"),
                ),
              ),
            );

          // Create snapshot
          await db.insert(certificationReadinessSnapshot).values({
            orgId: org.id,
            framework: "iso27001",
            score: readiness.score,
            checksJson: readiness.checks,
            gapCount,
            passedCount: readiness.passedCount,
            totalChecks: readiness.totalChecks,
          });

          snapshotsCreated++;
        } catch (err) {
          errors++;
          log.error("[cron:cert-readiness-snapshot] Error for org", {
            orgId: org.id,
            err,
          });
        }
      }
    } catch (err) {
      errors++;
      log.error("[cron:cert-readiness-snapshot] Fatal error", { err });
    }

    return { orgsProcessed, snapshotsCreated, errors };
  },
);
