// Sprint 62: Evidence Connector Framework — Health Monitor
//
// [ARCTOS-FULL-2026-08-31 / WP9 · S14-02, S10-15]
//
// This job used to contain:
//
//     // Simulated health check — real implementation would ping the provider
//     const isHealthy = true;
//
// and then wrote `connector_health_check` rows with `status: "healthy"` and
// a response time measured between two adjacent `Date.now()` calls, plus
// `evidence_connector.healthStatus = "healthy"`. Every active connector was
// reported healthy every four hours without a single packet leaving the
// container. The connector dashboard therefore showed a perfect uptime
// history for integrations that may have been broken for months.
//
// There is no provider client in this build. Rather than keep writing
// "healthy", the job now refuses: it persists nothing, the run is recorded
// as failed (`job_run.status = 'failed'`, HTTP 500 on the endpoint), and
// `healthStatus` keeps whatever was last genuinely known. An absent health
// check is a visible gap; a fabricated one is not.
//
// [OP-417] What the job measures now is reachability: one request per
// active connector to its base URL through safeFetch (private targets
// refused), recorded with status code and response time as checkType
// "reachability". Credentials are not tested. Connectors without a base URL
// are skipped and keep their health status.

import { connectorHealthCheck, db, evidenceConnector } from "@grc/db";
import { checkConnectorReachability } from "@grc/shared/lib/connector-reachability";
import { eq, and, isNull } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";

export const connectorHealthMonitorCron = "0 */4 * * *"; // Every 4 hours

export const connectorHealthMonitor = withCronInstrumentation(
  "connector-health-monitor",
  async (): Promise<{
    activeConnectors: number;
    checked: number;
    unhealthy: number;
    skipped: number;
  }> => {
    const activeConnectors = await db
      .select({
        id: evidenceConnector.id,
        orgId: evidenceConnector.orgId,
        baseUrl: evidenceConnector.baseUrl,
      })
      .from(evidenceConnector)
      .where(
        and(
          eq(evidenceConnector.status, "active"),
          isNull(evidenceConnector.deletedAt),
        ),
      );

    let checked = 0;
    let unhealthy = 0;
    let skipped = 0;
    for (const c of activeConnectors) {
      if (!c.baseUrl) {
        skipped++;
        continue;
      }
      const result = await checkConnectorReachability(c.baseUrl);
      const now = new Date();
      await db.transaction(async (tx) => {
        await tx.insert(connectorHealthCheck).values({
          orgId: c.orgId,
          connectorId: c.id,
          status: result.status,
          responseTimeMs: result.responseTimeMs,
          checkType: "reachability",
          errorMessage: result.error,
          details: {
            baseUrl: c.baseUrl,
            httpStatus: result.httpStatus,
            credentialsTested: false,
          },
        });
        await tx
          .update(evidenceConnector)
          .set({
            healthStatus: result.status,
            lastHealthCheck: now,
            errorMessage: result.error,
            updatedAt: now,
          })
          .where(eq(evidenceConnector.id, c.id));
      });
      checked++;
      if (result.status === "unhealthy") unhealthy++;
    }

    return {
      activeConnectors: activeConnectors.length,
      checked,
      unhealthy,
      skipped,
    };
  },
);
