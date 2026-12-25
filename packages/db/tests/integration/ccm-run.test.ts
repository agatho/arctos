import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { recordCcmRun } from "../../src/ccm-run";

/**
 * [OP-483] Recording a CCM collection against a real database, inside a
 * transaction that is rolled back: one evidence row per target control that
 * is still a live control of the organisation, the connector's run state,
 * and the evidence log stays immutable.
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

let client: postgres.Sql;

beforeAll(() => {
  client = postgres(DATABASE_URL, { max: 1 });
});

afterAll(async () => {
  await client.end();
});

/**
 * See current-control-maturity.test.ts for why BEGIN/ROLLBACK by hand.
 * drizzle(tx) replaces the client's parsers and serializers, so the raw
 * queries below pass JSON as text and read timestamps as text.
 */
async function inRolledBackTx(fn: (tx: postgres.Sql) => Promise<void>) {
  await client.unsafe("BEGIN");
  try {
    await fn(client);
  } finally {
    await client.unsafe("ROLLBACK");
  }
}

async function seed(tx: postgres.Sql) {
  const [org] = await tx`
    INSERT INTO organization (name) VALUES ('OP-483 test organisation') RETURNING id`;
  const [other] = await tx`
    INSERT INTO organization (name) VALUES ('OP-483 other organisation') RETURNING id`;
  const orgId = org!.id as string;
  const [live] = await tx`
    INSERT INTO control (org_id, title, control_type)
    VALUES (${orgId}, 'Key management', 'preventive') RETURNING id`;
  const [deleted] = await tx`
    INSERT INTO control (org_id, title, control_type, deleted_at)
    VALUES (${orgId}, 'Retired control', 'preventive', now()) RETURNING id`;
  const [foreign] = await tx`
    INSERT INTO control (org_id, title, control_type)
    VALUES (${other!.id}, 'Someone else''s control', 'preventive') RETURNING id`;
  const targets = [live!.id, deleted!.id, foreign!.id, "not-a-uuid"];
  const [connector] = await tx`
    INSERT INTO ccm_connector
      (org_id, name, connector_type, config, target_control_ids, evaluation_rules)
    VALUES (${orgId}, 'Key rotation', 'custom_api',
            ${JSON.stringify({ url: "https://api.example.com/keys" })}::jsonb,
            ${JSON.stringify(targets)}::jsonb,
            ${JSON.stringify([{ field: "rotated", operator: "eq", expectedValue: true }])}::jsonb)
    RETURNING id`;
  return {
    orgId,
    liveControl: live!.id as string,
    connector: {
      id: connector!.id as string,
      orgId,
      targetControlIds: targets,
    },
  };
}

const OUTCOME = {
  evaluationResult: "fail" as const,
  score: 0,
  httpStatus: 200,
  responseTimeMs: 120,
  rules: [
    {
      field: "rotated",
      operator: "eq" as const,
      expectedValue: true,
      actualValue: false,
      passed: false,
      reason: null,
    },
  ],
  detail: "0 of 1 rules passed; failed: rotated eq true (actual false)",
  errorCode: null,
};

describe("recordCcmRun (OP-483)", () => {
  it("writes evidence for the live controls of the organisation only", async () => {
    await inRolledBackTx(async (tx) => {
      const s = await seed(tx);
      const at = new Date("2026-10-28T10:00:00Z");
      const written = await recordCcmRun(drizzle(tx), s.connector, OUTCOME, at);
      expect(written).toBe(1);

      const evidence = await tx`
        SELECT control_id, evaluation_result, score, evaluation_detail,
               raw_data::text AS raw_data
          FROM ccm_evidence WHERE connector_id = ${s.connector.id}`;
      expect(evidence).toHaveLength(1);
      expect(evidence[0]).toMatchObject({
        control_id: s.liveControl,
        evaluation_result: "fail",
        score: 0,
        evaluation_detail: OUTCOME.detail,
      });
      expect(JSON.parse(evidence[0]!.raw_data as string)).toMatchObject({
        httpStatus: 200,
        rules: [{ field: "rotated", actualValue: false, passed: false }],
      });

      const [connector] = await tx`
        SELECT (extract(epoch FROM last_run_at) * 1000)::bigint::text AS last_run_ms,
               last_run_status FROM ccm_connector
         WHERE id = ${s.connector.id}`;
      expect(connector).toMatchObject({ last_run_status: "success" });
      expect(Number(connector!.last_run_ms)).toBe(at.getTime());
    });
  });

  it("marks the connector as failing when the endpoint gave no usable answer", async () => {
    await inRolledBackTx(async (tx) => {
      const s = await seed(tx);
      await recordCcmRun(drizzle(tx), s.connector, {
        ...OUTCOME,
        evaluationResult: "error",
        score: null,
        httpStatus: 503,
        rules: [],
        detail: "status 503",
        errorCode: "http_status",
      });
      const [connector] = await tx`
        SELECT last_run_status FROM ccm_connector WHERE id = ${s.connector.id}`;
      expect(connector!.last_run_status).toBe("error");
      const [row] = await tx`
        SELECT evaluation_result, score FROM ccm_evidence
         WHERE connector_id = ${s.connector.id}`;
      expect(row).toMatchObject({ evaluation_result: "error", score: null });
    });
  });

  it("leaves the evidence immutable", async () => {
    await inRolledBackTx(async (tx) => {
      const s = await seed(tx);
      await recordCcmRun(drizzle(tx), s.connector, OUTCOME);
      await tx.unsafe("SAVEPOINT before_update");
      await expect(
        tx`UPDATE ccm_evidence SET score = 100 WHERE connector_id = ${s.connector.id}`,
      ).rejects.toThrow(/immutable/);
      await tx.unsafe("ROLLBACK TO SAVEPOINT before_update");
    });
  });
});
