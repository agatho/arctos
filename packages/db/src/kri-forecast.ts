// [OP-409] Training and prediction of the KRI trend model (algorithm
// linear_trend, target kri_value) for the predictive-risk routes and the
// trainer cron. The model state is one least-squares fit per KRI over the
// training window; see packages/shared/src/kri-trend.ts for the statistics.

import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
  backtestMae,
  breachProbability,
  fitTrend,
  forecastTrend,
  type KriTrendFit,
  type KriTrendPoint,
} from "@grc/shared";
import { riskPrediction } from "./schema/predictive-risk";

type Executor = Pick<PostgresJsDatabase, "execute">;

const DAY_SECONDS = 86400;
const WARNING_PROBABILITY = 70;

interface KriTrendState {
  algorithm: "linear_trend";
  windowDays: number;
  kris: Record<string, KriTrendFit>;
}

/** Algorithm and target this build can train and apply. */
export function isKriTrendModel(m: {
  algorithm: string;
  targetMetric: string;
}): boolean {
  return m.algorithm === "linear_trend" && m.targetMetric === "kri_value";
}

export async function trainKriTrendModel(
  database: Executor,
  orgId: string,
  config: { windowDays?: number; minSamples?: number } | null,
) {
  const windowDays = config?.windowDays ?? 365;
  const minSamples = config?.minSamples ?? 10;
  const rows = (await database.execute(sql`
    SELECT m.kri_id AS "kriId",
           extract(epoch FROM m.measured_at) / ${DAY_SECONDS} AS t,
           m.value::float8 AS value
      FROM kri_measurement m
      JOIN kri k ON k.id = m.kri_id AND k.deleted_at IS NULL
     WHERE m.org_id = ${orgId}
       AND m.measured_at >= now() - make_interval(days => ${windowDays})
     ORDER BY m.kri_id, m.measured_at
  `)) as unknown as Array<{ kriId: string; t: number; value: number }>;

  const byKri = new Map<string, KriTrendPoint[]>();
  for (const r of rows) {
    if (!byKri.has(r.kriId)) byKri.set(r.kriId, []);
    byKri.get(r.kriId)!.push({ t: Number(r.t), value: Number(r.value) });
  }

  const kris: Record<string, KriTrendFit> = {};
  const perKri: Array<{
    kriId: string;
    n: number;
    r2: number;
    backtestMae: number | null;
    normalisedMae: number | null;
  }> = [];
  let samples = 0;
  for (const [kriId, points] of byKri) {
    const fit = fitTrend(points);
    if (!fit) continue;
    kris[kriId] = fit;
    samples += points.length;
    const mae = backtestMae(points);
    const values = points.map((p) => p.value);
    const range = Math.max(...values) - Math.min(...values);
    perKri.push({
      kriId,
      n: points.length,
      r2: Math.round(fit.r2 * 1000) / 1000,
      backtestMae: mae === null ? null : Math.round(mae * 1000) / 1000,
      normalisedMae:
        mae === null || range === 0
          ? null
          : Math.round((mae / range) * 1000) / 1000,
    });
  }

  const scored = perKri.filter((k) => k.normalisedMae !== null);
  const meanNmae =
    scored.length === 0
      ? null
      : scored.reduce((s, k) => s + k.normalisedMae!, 0) / scored.length;
  const enough = perKri.length > 0 && samples >= minSamples;
  const state: KriTrendState = { algorithm: "linear_trend", windowDays, kris };
  return {
    enough,
    samples,
    state,
    // Share of the KRI range the backtest got right; null without a backtest.
    accuracy:
      meanNmae === null
        ? null
        : Math.round(Math.max(0, 1 - meanNmae) * 10000) / 100,
    metrics: {
      windowDays,
      minSamples,
      measurements: rows.length,
      krisWithMeasurements: byKri.size,
      krisFitted: perKri.length,
      meanR2:
        perKri.length === 0
          ? null
          : Math.round(
              (perKri.reduce((s, k) => s + k.r2, 0) / perKri.length) * 1000,
            ) / 1000,
      meanNormalisedBacktestMae:
        meanNmae === null ? null : Math.round(meanNmae * 1000) / 1000,
      kris: perKri,
    },
  };
}

interface KriRow {
  id: string;
  name: string;
  riskId: string | null;
  direction: "asc" | "desc";
  currentValue: number | null;
  green: number | null;
  yellow: number | null;
  red: number | null;
}

function level(k: KriRow, v: number): "low" | "medium" | "high" | null {
  const worse = (a: number, b: number) =>
    k.direction === "asc" ? a >= b : a <= b;
  if (k.red !== null && worse(v, k.red)) return "high";
  if (k.yellow !== null && worse(v, k.yellow)) return "medium";
  if (k.green !== null) return "low";
  return null;
}

/**
 * Applies the model to every fitted KRI, replaces the model's active
 * predictions and returns how many were written.
 */
export async function predictKriTrend(
  database: Pick<PostgresJsDatabase, "execute" | "insert">,
  orgId: string,
  model: { id: string; version: string | null; modelState: unknown },
  horizonDays: number,
): Promise<number> {
  const state = model.modelState as KriTrendState | null;
  const fits = state?.kris ?? {};
  const ids = Object.keys(fits);
  await database.execute(sql`
    UPDATE risk_prediction SET is_active = false
     WHERE org_id = ${orgId} AND model_id = ${model.id} AND is_active`);
  if (ids.length === 0) return 0;

  const kris = (await database.execute(sql`
    SELECT id, name, risk_id AS "riskId", direction::text AS direction,
           current_value::float8 AS "currentValue",
           threshold_green::float8 AS green, threshold_yellow::float8 AS yellow,
           threshold_red::float8 AS red
      FROM kri
     WHERE org_id = ${orgId} AND deleted_at IS NULL
       AND id IN (${sql.join(
         ids.map((i) => sql`${i}::uuid`),
         sql`, `,
       )})
  `)) as unknown as KriRow[];

  const now = new Date();
  const tNow = now.getTime() / 1000 / DAY_SECONDS;
  const t = tNow + horizonDays;
  const values = kris.map((k) => {
    const fit = fits[k.id]!;
    const f = forecastTrend(fit, t);
    const change = fit.slope * horizonDays;
    const base = Math.abs(k.currentValue ?? f.value) || 1;
    const probability =
      k.red === null ? null : breachProbability(fit, t, k.red, k.direction);
    const warning = probability !== null && probability >= WARNING_PROBABILITY;
    return {
      modelId: model.id,
      orgId,
      entityType: "kri",
      entityId: k.id,
      riskId: k.riskId,
      predictionType: "threshold_breach",
      currentValue: k.currentValue === null ? null : String(k.currentValue),
      predictedValue: f.value.toFixed(4),
      confidenceInterval: {
        lower: Number(f.lower.toFixed(4)),
        upper: Number(f.upper.toFixed(4)),
        confidence: 95,
      },
      predictionHorizonDays: horizonDays,
      confidence: "95.00",
      trendDirection:
        Math.abs(change) < 0.05 * base
          ? "stable"
          : change > 0
            ? "increasing"
            : "decreasing",
      trendStrength: (Math.sqrt(Math.max(0, fit.r2)) * 100).toFixed(2),
      riskLevel: level(k, f.value),
      escalationProbability:
        probability === null ? null : probability.toFixed(2),
      earlyWarning: warning,
      earlyWarningMessage: warning
        ? `${k.name}: ${probability}% probability of reaching the red threshold (${k.red}) within ${horizonDays} days`
        : null,
      contributingFactors: {
        slopePerDay: fit.slope,
        measurements: fit.n,
        r2: fit.r2,
      },
      modelVersion: model.version,
      isActive: true,
      expiresAt: new Date(now.getTime() + horizonDays * DAY_SECONDS * 1000),
    };
  });
  if (values.length > 0) await database.insert(riskPrediction).values(values);
  return values.length;
}
