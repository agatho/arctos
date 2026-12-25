// Integration test against a REAL PostgreSQL.
//
// [OP-409] The trainer marked every due model "degraded" because no training
// existed. The KRI trend model (linear_trend on kri_value) is retrained now:
// fitted per KRI, with real metrics and lastTrainedAt advanced; a model of
// any other algorithm keeps the refusal and its lastTrainedAt.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database;
// skipped otherwise, like the other *.db.test.ts files in this package.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

suite("predictive risk trainer against PostgreSQL (OP-409)", () => {
  let sql: ReturnType<typeof postgres>;
  let orgId: string;
  const model: Record<string, string> = {};
  const suffix = Date.now();

  async function addModel(algorithm: string): Promise<string> {
    const [m] = await sql<{ id: string }[]>`
      INSERT INTO risk_prediction_model (org_id, name, model_type, algorithm,
        target_metric, training_config, status, is_active)
      VALUES (${orgId}::uuid, ${"OP409 " + algorithm}, 'trend_forecast',
        ${algorithm}, 'kri_value',
        ${sql.json({ windowDays: 365, minSamples: 10, retrainFrequencyDays: 7 })},
        'active', true)
      RETURNING id`;
    return m!.id;
  }

  beforeAll(async () => {
    sql = postgres(URL!, { max: 4 });
    const { processPredictiveRiskTrainer } =
      await import("../../src/crons/predictive-risk-trainer");
    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Trainer Test Org " + suffix}, ${"PRT" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org!.id;
    const [kri] = await sql<{ id: string }[]>`
      INSERT INTO kri (org_id, name, direction, threshold_red)
      VALUES (${orgId}::uuid, 'Failed logins per day', 'asc', 500)
      RETURNING id`;
    await sql`
      INSERT INTO kri_measurement (kri_id, org_id, value, measured_at)
      SELECT ${kri!.id}::uuid, ${orgId}::uuid, 100 + 10 * g + (g % 3),
             now() - make_interval(days => 7 * (11 - g))
        FROM generate_series(0, 11) g`;
    model.trend = await addModel("linear_trend");
    model.arima = await addModel("arima");

    await processPredictiveRiskTrainer();
  }, 180_000);

  afterAll(async () => {
    if (!URL) return;
    await sql`SET session_replication_role = 'replica'`;
    for (const table of [
      "risk_prediction_model",
      "kri_measurement",
      "kri",
      "audit_log",
    ]) {
      await sql.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
    }
    await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
    await sql`SET session_replication_role = 'origin'`;
    await sql.end({ timeout: 5 });
  }, 180_000);

  it("retrains the KRI trend model with measured metrics", async () => {
    const [m] = await sql<
      {
        status: string;
        samples: number;
        trained: Date | null;
        accuracy: string | null;
        fitted: number;
      }[]
    >`
      SELECT status, training_samples AS samples, last_trained_at AS trained,
             accuracy, (training_metrics ->> 'krisFitted')::int AS fitted
        FROM risk_prediction_model WHERE id = ${model.trend}::uuid`;
    expect(m).toMatchObject({ status: "active", samples: 12, fitted: 1 });
    expect(m!.trained).not.toBeNull();
    expect(Number(m!.accuracy)).toBeGreaterThan(50);
  });

  it("keeps refusing other algorithms without advancing lastTrainedAt", async () => {
    const [m] = await sql<{ status: string; trained: Date | null }[]>`
      SELECT status, last_trained_at AS trained
        FROM risk_prediction_model WHERE id = ${model.arima}::uuid`;
    expect(m).toEqual({ status: "degraded", trained: null });
  });
});
