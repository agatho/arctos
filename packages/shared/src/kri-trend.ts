// [OP-409] Linear trend forecast of a KRI.
//
// Ordinary least squares of the measured value over time (days). The
// forecast at a horizon carries a 95 % prediction interval from the residual
// standard error; the probability that the KRI reaches its red threshold by
// then follows from the same normal approximation. The fit is judged by a
// rolling-origin backtest: each of the last measurements is predicted from
// the ones before it, and the mean absolute error is reported, together
// with R² of the full fit.

export interface KriTrendPoint {
  /** Days since an arbitrary origin (the same for all points of a KRI). */
  t: number;
  value: number;
}

export interface KriTrendFit {
  slope: number;
  intercept: number;
  /** Residual standard error. */
  sigma: number;
  n: number;
  r2: number;
  tMean: number;
  sxx: number;
  lastT: number;
}

/** Fewer points leave no residual degrees of freedom worth the name. */
const MIN_TREND_POINTS = 4;

export function fitTrend(points: KriTrendPoint[]): KriTrendFit | null {
  const n = points.length;
  if (n < MIN_TREND_POINTS) return null;
  const tMean = points.reduce((s, p) => s + p.t, 0) / n;
  const yMean = points.reduce((s, p) => s + p.value, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of points) {
    sxx += (p.t - tMean) ** 2;
    sxy += (p.t - tMean) * (p.value - yMean);
    syy += (p.value - yMean) ** 2;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = yMean - slope * tMean;
  let sse = 0;
  for (const p of points) sse += (p.value - (intercept + slope * p.t)) ** 2;
  return {
    slope,
    intercept,
    sigma: Math.sqrt(sse / (n - 2)),
    n,
    r2: syy === 0 ? 1 : 1 - sse / syy,
    tMean,
    sxx,
    lastT: Math.max(...points.map((p) => p.t)),
  };
}

export function forecastTrend(fit: KriTrendFit, t: number) {
  const value = fit.intercept + fit.slope * t;
  const se =
    fit.sigma * Math.sqrt(1 + 1 / fit.n + (t - fit.tMean) ** 2 / fit.sxx);
  return { value, lower: value - 1.96 * se, upper: value + 1.96 * se, se };
}

/** Standard normal CDF (Abramowitz-Stegun 7.1.26, error < 1.5e-7). */
function phi(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const k = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    ((((1.061405429 * k - 1.453152027) * k + 1.421413741) * k - 0.284496736) *
      k +
      0.254829592) *
      k *
      Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/**
 * Probability (0-100) that the KRI is at or beyond its red threshold at t.
 * direction "asc": higher is worse; "desc": lower is worse.
 */
export function breachProbability(
  fit: KriTrendFit,
  t: number,
  threshold: number,
  direction: "asc" | "desc",
): number {
  const f = forecastTrend(fit, t);
  if (f.se === 0) {
    const breached =
      direction === "asc" ? f.value >= threshold : f.value <= threshold;
    return breached ? 100 : 0;
  }
  const z = (threshold - f.value) / f.se;
  const p = direction === "asc" ? 1 - phi(z) : phi(z);
  return Math.round(p * 10000) / 100;
}

/**
 * Rolling-origin backtest: predict each of the last `folds` points from the
 * points before it. Mean absolute error, or null when no fold has enough
 * history.
 */
export function backtestMae(points: KriTrendPoint[], folds = 3): number | null {
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const errors: number[] = [];
  for (
    let i = Math.max(MIN_TREND_POINTS, sorted.length - folds);
    i < sorted.length;
    i++
  ) {
    const fit = fitTrend(sorted.slice(0, i));
    if (!fit) continue;
    errors.push(
      Math.abs(forecastTrend(fit, sorted[i]!.t).value - sorted[i]!.value),
    );
  }
  return errors.length === 0
    ? null
    : errors.reduce((s, e) => s + e, 0) / errors.length;
}
