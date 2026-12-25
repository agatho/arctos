// [OP-483] Run one continuous-control-monitoring connector and record the
// result — shared by the worker cron (apps/worker/src/crons/ccm-collector.ts)
// and POST /api/v1/ics/ccm/connectors/:id/run.
//
// The request happens first (`collectCcmConnector`, no database involved),
// the recording afterwards on the caller's executor: one immutable
// `ccm_evidence` row per target control that still exists in the
// organisation, and the connector's `last_run_at` / `last_run_status`
// ("success" when the endpoint gave a usable answer, "error" otherwise —
// the dashboard counts the latter as a failing connector).

import { sql, type SQL } from "drizzle-orm";
import { openSecret } from "@grc/shared";
import {
  ccmErrorOutcome,
  collectCcmConnector,
  type CcmCollectOutcome,
} from "@grc/shared/lib/ccm-collect";
import { toRows, type SqlExecuteResult } from "./sql-result";

interface CcmSqlExecutor {
  execute(query: SQL): PromiseLike<unknown>;
}

interface CcmConnectorRow {
  id: string;
  orgId: string;
  config: unknown;
  credentialRef: string | null;
  targetControlIds: unknown;
  evaluationRules: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Request the connector's endpoint and evaluate its rules. */
export async function collectForConnector(
  connector: CcmConnectorRow,
  fetchImpl?: Parameters<typeof collectCcmConnector>[1],
): Promise<CcmCollectOutcome> {
  const config = (connector.config ?? {}) as {
    url?: unknown;
    authHeaderName?: unknown;
  };
  if (typeof config.url !== "string") {
    return ccmErrorOutcome("misconfigured", "connector has no URL", null, 0);
  }
  const rules = Array.isArray(connector.evaluationRules)
    ? (connector.evaluationRules as Parameters<
        typeof collectCcmConnector
      >[0]["rules"])
    : [];
  return collectCcmConnector(
    {
      config: {
        url: config.url,
        authHeaderName:
          typeof config.authHeaderName === "string"
            ? config.authHeaderName
            : undefined,
      },
      credential: openSecret(connector.credentialRef)?.plaintext ?? null,
      rules,
    },
    fetchImpl,
  );
}

/**
 * Record a collection: evidence per existing target control, then the
 * connector's run state. Returns the number of evidence rows written.
 */
export async function recordCcmRun(
  exec: CcmSqlExecutor,
  connector: Pick<CcmConnectorRow, "id" | "orgId" | "targetControlIds">,
  outcome: CcmCollectOutcome,
  now: Date = new Date(),
): Promise<number> {
  const targets = Array.isArray(connector.targetControlIds)
    ? connector.targetControlIds.filter(
        (id): id is string => typeof id === "string" && UUID.test(id),
      )
    : [];
  let written = 0;
  if (targets.length > 0) {
    const rawData = JSON.stringify({
      httpStatus: outcome.httpStatus,
      responseTimeMs: outcome.responseTimeMs,
      rules: outcome.rules,
    });
    const ids = sql.join(
      targets.map((id) => sql`${id}::uuid`),
      sql`, `,
    );
    const rows = toRows<{ id: string }>(
      (await exec.execute(sql`
        INSERT INTO ccm_evidence
          (connector_id, org_id, control_id, collected_at, raw_data,
           evaluation_result, evaluation_detail, score)
        SELECT ${connector.id}::uuid, ${connector.orgId}::uuid, c.id,
               ${now.toISOString()}::timestamptz, ${rawData}::jsonb,
               ${outcome.evaluationResult}, ${outcome.detail}, ${outcome.score}
          FROM control c
         WHERE c.org_id = ${connector.orgId}::uuid
           AND c.deleted_at IS NULL
           AND c.id IN (${ids})
        RETURNING id`)) as SqlExecuteResult<{ id: string }>,
    );
    written = rows.length;
  }
  await exec.execute(sql`
    UPDATE ccm_connector
       SET last_run_at = ${now.toISOString()}::timestamptz,
           last_run_status = ${outcome.evaluationResult === "error" ? "error" : "success"}
     WHERE id = ${connector.id}::uuid AND org_id = ${connector.orgId}::uuid`);
  return written;
}
