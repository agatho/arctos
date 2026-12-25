// Sprint 33: Weekly Risk Prediction Worker
// Runs every Monday at 03:00 — recomputes the escalation forecast per risk
// and raises an alert above 70 %.
//
// [OP-415] The forecast comes from the KRI trend model (OP-409): each
// organisation's newest active linear_trend model is applied for 90 days,
// and a risk's escalation probability is the highest probability that one
// of its KRIs reaches the red threshold within that horizon.

import {
  auditRiskPrediction,
  db,
  isKriTrendModel,
  predictKriTrend,
  riskPredictionAlert,
  riskPredictionModel,
} from "@grc/db";
import { eq, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";

const ALERT_THRESHOLD = 70; // Escalation probability > 70% triggers alert
const HORIZON_DAYS = 90;

interface RiskFeatures {
  scoreTrend: number;
  kriMomentum: number;
  incidentFrequency: number;
  findingBacklog: number;
  controlEffectiveness: number;
  daysSinceReview: number;
}

interface ModelWeights {
  [key: string]: number;
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/**
 * [N-2 · Wave 6a] Exported because the function is complete and correct
 * — it just never had a caller. `tests/crons/risk-prediction-
 * weekly.test.ts` now tests it; whoever completes the feature calculation
 * gets it tested. Deleting it here would have thrown away a working
 * algorithm; leaving it untested would have given the impression that it
 * was running.
 */
export function predictEscalation(
  features: RiskFeatures,
  weights: ModelWeights,
  bias: number,
): {
  probability: number;
  topFactors: Array<{ factor: string; value: number; contribution: number }>;
} {
  const featureEntries = Object.entries(features);
  const linearCombination = featureEntries.reduce(
    (sum, [key, value]) => sum + (weights[key] ?? 0) * value,
    bias,
  );

  const probability = sigmoid(linearCombination) * 100;

  const topFactors = featureEntries
    .map(([key, value]) => ({
      factor: key,
      value,
      contribution: Math.abs((weights[key] ?? 0) * value),
    }))
    .sort((a, b) => b.contribution - a.contribution)
    .slice(0, 3);

  return { probability, topFactors };
}

interface KriForecastRow {
  id: string;
  riskId: string;
  riskTitle: string;
  probability: number;
  predicted: number;
  current: number | null;
  trend: string | null;
  name: string;
  red: number | null;
}

// [OP-415] Until now the job threw "not implemented" whenever an active
// model existed (and before that it reported success with nothing done).
// Models of other algorithms are counted as skipped: nothing in this build
// can apply them.
export const processRiskPredictionWeekly = withCronInstrumentation(
  "risk-prediction-weekly",
  async (): Promise<{
    processed: number;
    alerts: number;
    skipped: number;
  }> => {
    const models = await db
      .select()
      .from(riskPredictionModel)
      .where(eq(riskPredictionModel.status, "active"));

    // The newest trend model per organisation.
    const byOrg = new Map<string, (typeof models)[number]>();
    let skipped = 0;
    for (const m of models) {
      if (!isKriTrendModel(m)) {
        skipped++;
        continue;
      }
      const current = byOrg.get(m.orgId);
      const newer =
        !current ||
        (m.lastTrainedAt?.getTime() ?? 0) >
          (current.lastTrainedAt?.getTime() ?? 0);
      if (current) skipped++;
      if (newer) byOrg.set(m.orgId, m);
    }

    let processed = 0;
    let alerts = 0;
    for (const model of byOrg.values()) {
      await db.transaction(async (tx) => {
        await predictKriTrend(tx, model.orgId, model, HORIZON_DAYS);
        const rows = (await tx.execute(sql`
          SELECT p.id, p.risk_id AS "riskId",
                 p.escalation_probability::float8 AS probability,
                 p.predicted_value::float8 AS predicted,
                 p.current_value::float8 AS current,
                 p.trend_direction AS trend, k.name,
                 k.threshold_red::float8 AS red, r.title AS "riskTitle"
            FROM risk_prediction p
            JOIN kri k ON k.id = p.entity_id
            JOIN risk r ON r.id = p.risk_id
           WHERE p.org_id = ${model.orgId} AND p.model_id = ${model.id}
             AND p.is_active AND p.risk_id IS NOT NULL
             AND p.escalation_probability IS NOT NULL
           ORDER BY p.risk_id, p.escalation_probability DESC`)) as unknown as KriForecastRow[];

        const byRisk = new Map<string, KriForecastRow[]>();
        for (const r of rows) {
          if (!byRisk.has(r.riskId)) byRisk.set(r.riskId, []);
          byRisk.get(r.riskId)!.push(r);
        }

        // The forecast of the week replaces the previous one.
        await tx
          .delete(auditRiskPrediction)
          .where(eq(auditRiskPrediction.orgId, model.orgId));
        for (const [riskId, kris] of byRisk) {
          const top = kris[0]!;
          await tx.insert(auditRiskPrediction).values({
            orgId: model.orgId,
            riskId,
            predictionHorizonDays: HORIZON_DAYS,
            escalationProbability: top.probability.toFixed(2),
            featuresJson: {
              source: "kri_trend",
              riskTitle: top.riskTitle,
              // The page draws its trend arrow from this number.
              scoreTrend:
                top.trend === "increasing"
                  ? 1
                  : top.trend === "decreasing"
                    ? -1
                    : 0,
              kris: kris.map((k) => ({
                name: k.name,
                current: k.current,
                predicted: Number(k.predicted.toFixed(4)),
                red: k.red,
                probability: k.probability,
                trend: k.trend,
              })),
            },
            topFactorsJson: kris.slice(0, 3).map((k) => ({
              factor: k.name,
              description: `${k.name}: ${Number(k.predicted.toFixed(2))} in ${HORIZON_DAYS} days (red threshold ${k.red}, ${k.trend ?? "trend"})`,
              weight: Number((k.probability / 100).toFixed(4)),
            })),
            modelVersion: model.version ?? "linear_trend",
            confidence: "95.00",
          });
          processed++;
          if (top.probability > ALERT_THRESHOLD) {
            await tx.insert(riskPredictionAlert).values({
              orgId: model.orgId,
              riskId,
              predictionId: top.id,
              probability: top.probability.toFixed(2),
            });
            alerts++;
          }
        }
      });
    }

    return { processed, alerts, skipped };
  },
);
