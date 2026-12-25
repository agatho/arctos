// Integration test against a REAL PostgreSQL.
//
// [OP-415] The weekly risk prediction threw "not implemented" whenever an
// active model existed. It applies the KRI trend model now: a risk's
// escalation probability is the highest probability that one of its KRIs
// reaches the red threshold within 90 days, and above 70 % an alert is
// recorded.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database;
// skipped otherwise, like the other *.db.test.ts files in this package.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

suite("weekly risk prediction against PostgreSQL (OP-415)", () => {
  let sql: ReturnType<typeof postgres>;
  let orgId = "";
  const risk: Record<string, string> = {};
  const suffix = Date.now();

  beforeAll(async () => {
    sql = postgres(URL!, { max: 4 });
    const { db, trainKriTrendModel } = await import("@grc/db");
    const { processRiskPredictionWeekly } =
      await import("../../src/crons/risk-prediction-weekly");
    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Weekly Prediction Org " + suffix}, ${"RPW" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org!.id;

    const addRisk = async (title: string) => {
      const [r] = await sql<{ id: string }[]>`
        INSERT INTO risk (org_id, title, risk_category, risk_source)
        VALUES (${orgId}::uuid, ${title}, 'cyber', 'isms') RETURNING id`;
      return r!.id;
    };
    risk.rising = await addRisk("Ransomware on file servers");
    risk.calm = await addRisk("Supplier insolvency");

    // Rising towards the red threshold (30), and flat far below it.
    const addKri = async (riskId: string, name: string, slope: number) => {
      const [k] = await sql<{ id: string }[]>`
        INSERT INTO kri (org_id, risk_id, name, direction, threshold_red)
        VALUES (${orgId}::uuid, ${riskId}::uuid, ${name}, 'asc', 30)
        RETURNING id`;
      await sql`
        INSERT INTO kri_measurement (kri_id, org_id, value, measured_at)
        SELECT ${k!.id}::uuid, ${orgId}::uuid,
               4 + ${slope} * g + (g % 2) * 0.4,
               now() - make_interval(days => 30 * (11 - g))
          FROM generate_series(0, 11) g`;
    };
    await addKri(risk.rising, "Unpatched critical systems", 2);
    await addKri(risk.calm, "Late supplier payments", 0);

    const trained = await trainKriTrendModel(db, orgId, {
      windowDays: 365,
      minSamples: 10,
    });
    await sql`
      INSERT INTO risk_prediction_model (org_id, name, model_type, algorithm,
        target_metric, status, is_active, model_state, version, last_trained_at)
      VALUES (${orgId}::uuid, 'OP415 trend', 'trend_forecast', 'linear_trend',
        'kri_value', 'active', true, ${sql.json(JSON.parse(JSON.stringify(trained.state)))},
        'linear_trend-test', now())`;

    await processRiskPredictionWeekly();
  }, 180_000);

  afterAll(async () => {
    if (!URL) return;
    if (orgId) {
      await sql`SET session_replication_role = 'replica'`;
      for (const table of [
        "risk_prediction_alert",
        "audit_risk_prediction",
        "risk_prediction",
        "risk_prediction_model",
        "kri_measurement",
        "kri",
        "risk",
        "audit_log",
      ]) {
        await sql.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
      }
      await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
      await sql`SET session_replication_role = 'origin'`;
    }
    await sql.end({ timeout: 5 });
  }, 180_000);

  it("forecasts escalation per risk from its KRIs", async () => {
    const rows = await sql<{ riskId: string; probability: string }[]>`
      SELECT risk_id AS "riskId", escalation_probability AS probability
        FROM audit_risk_prediction WHERE org_id = ${orgId}::uuid`;
    const byRisk = Object.fromEntries(
      rows.map((r) => [r.riskId, Number(r.probability)]),
    );
    expect(byRisk[risk.rising!]).toBeGreaterThan(70);
    expect(byRisk[risk.calm!]).toBeLessThan(1);
  });

  it("raises an alert only above 70 %", async () => {
    const alerts = await sql<{ riskId: string }[]>`
      SELECT risk_id AS "riskId" FROM risk_prediction_alert
       WHERE org_id = ${orgId}::uuid`;
    expect(alerts.map((a) => a.riskId)).toEqual([risk.rising]);
  });
});
