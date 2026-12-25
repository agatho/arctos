// [OP-521] Value-at-Risk and sensitivity engine of the risk quantification
// module (risk_var_calculation, risk_sensitivity_analysis).
//
// THE MODEL. Every risk in scope carries FAIR parameters (fair_parameters):
// a PERT estimate (min, most likely, max) of its loss event frequency per
// year (LEF) and of its loss magnitude per event (LM). The annual loss of a
// risk is LEF x LM, as in the FAIR module (utils/fair-monte-carlo.ts); the
// annual loss of the portfolio is the sum over the risks, which are treated
// as independent (the configuration's correlation settings are not used).
//
// TWO METHODS, both from the same inputs:
//
//   monte_carlo  `iterations` draws. Each draw samples LEF and LM of every
//                risk from its PERT distribution (beta with lambda = 4,
//                sampled through two gamma variates, Marsaglia-Tsang) and
//                sums the products. Percentiles are the empirical quantiles
//                (linear interpolation), expected loss and standard
//                deviation the sample mean and population deviation. The
//                generator is seeded (mulberry32), one stream per risk and
//                input, so the same seed gives the same figures and a
//                change to one risk leaves the draws of the others alone.
//
//   fair         analytical. PERT(a, m, b) has mean (a + 4m + b) / 6 and
//                variance (mean - a)(b - mean) / 7. For independent LEF and
//                LM the product has mean E[LEF]E[LM] and variance
//                E[LEF^2]E[LM^2] - E[LEF]^2 E[LM]^2; means and variances
//                add over the risks. Expected loss and standard deviation
//                are therefore exact. The percentiles come from a lognormal
//                with that mean and variance (method of moments), which is
//                an approximation: the true distribution of a sum of
//                products has no closed form.
//
// SENSITIVITY is one-at-a-time: the baseline VaR (at the configured
// confidence level) is computed once, then once with each parameter at its
// low and once at its high factor, everything else at baseline. The tornado
// lists the VaR at both ends per parameter, largest swing first. The
// waterfall applies the high factors cumulatively in tornado order, so its
// steps show how the VaR moves from the baseline to the scenario in which
// every parameter is at its high value (interactions included). Monte Carlo
// runs use the same seed for every variant (common random numbers): a
// scaled input then scales its draws exactly, and the differences are not
// sampling noise.

import type {
  rqMethodologyValues,
  rqSensitivityParameterValues,
} from "../schemas/risk-quantification";

type RqMethodology = (typeof rqMethodologyValues)[number];
type RqSensitivityParameter = (typeof rqSensitivityParameterValues)[number];

/** One risk with its FAIR inputs (amounts in the organisation's currency). */
export interface FairRiskInput {
  riskId: string;
  title: string;
  lefMin: number;
  lefMostLikely: number;
  lefMax: number;
  lmMin: number;
  lmMostLikely: number;
  lmMax: number;
}

interface RiskContribution {
  riskId: string;
  title: string;
  expectedLoss: number;
  standardDeviation: number;
  /** Share of the portfolio's expected loss, 0..1. */
  share: number;
}

export interface VarComputation {
  riskCount: number;
  varP50: number;
  varP75: number;
  varP90: number;
  varP95: number;
  varP99: number;
  expectedLoss: number;
  standardDeviation: number;
  /** Share of the probability mass per loss band, 0..1. */
  histogram: Array<{ from: number; to: number; share: number }>;
  /** Probability that the annual loss exceeds the threshold. */
  lossExceedance: Array<{ threshold: number; probability: number }>;
  riskContributions: RiskContribution[];
}

interface ComputeOptions {
  methodology: RqMethodology;
  /** Monte Carlo draws; ignored by the analytical method. */
  iterations: number;
  /** Seed of the Monte Carlo generator. */
  seed: string;
}

const HISTOGRAM_BINS = 20;
const EXCEEDANCE_POINTS = 20;

const round2 = (v: number) => Math.round(v * 100) / 100;
const round4 = (v: number) => Math.round(v * 10000) / 10000;

/** The reason the inputs of a risk cannot be computed, or null. */
function inputProblem(r: FairRiskInput): string | null {
  const values = [
    r.lefMin,
    r.lefMostLikely,
    r.lefMax,
    r.lmMin,
    r.lmMostLikely,
    r.lmMax,
  ];
  if (!values.every((v) => Number.isFinite(v) && v >= 0)) {
    return "all FAIR inputs must be non-negative numbers";
  }
  if (r.lefMin > r.lefMostLikely || r.lefMostLikely > r.lefMax) {
    return "the frequency needs min <= most likely <= max";
  }
  if (r.lmMin > r.lmMostLikely || r.lmMostLikely > r.lmMax) {
    return "the loss magnitude needs min <= most likely <= max";
  }
  return null;
}

function assertInputs(risks: readonly FairRiskInput[]): void {
  for (const r of risks) {
    const problem = inputProblem(r);
    if (problem) throw new Error(`risk "${r.title}": ${problem}`);
  }
}

// ──────────────────────────────────────────────────────────────
// Random numbers
// ──────────────────────────────────────────────────────────────

/** Deterministic uniform generator (mulberry32) seeded from a string. */
function seeded(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function standardNormal(rand: () => number): number {
  const u1 = Math.max(rand(), Number.EPSILON);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rand());
}

/** Gamma(shape, 1) by Marsaglia and Tsang; PERT shapes are always >= 1. */
function gamma(shape: number, rand: () => number): number {
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = standardNormal(rand);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rand();
    if (u < 1 - 0.0331 * x ** 4) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/** One draw of PERT(min, mode, max) with lambda = 4. */
function pert(
  min: number,
  mode: number,
  max: number,
  rand: () => number,
): number {
  if (max <= min) return mode;
  const alpha = 1 + (4 * (mode - min)) / (max - min);
  const beta = 1 + (4 * (max - mode)) / (max - min);
  const x = gamma(alpha, rand);
  const y = gamma(beta, rand);
  return min + (x / (x + y)) * (max - min);
}

// ──────────────────────────────────────────────────────────────
// Normal and lognormal helpers (analytical method)
// ──────────────────────────────────────────────────────────────

/** Inverse standard normal CDF (Acklam, relative error < 1.2e-9). */
function normalQuantile(p: number): number {
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];
  const pLow = 0.02425;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q +
        c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
    );
  }
  if (p > 1 - pLow) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(
      (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q +
        c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
    );
  }
  const q = p - 0.5;
  const r = q * q;
  return (
    ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r +
      a[5]!) *
      q) /
    (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1)
  );
}

/** Standard normal CDF via erfc (Numerical Recipes, error < 1.2e-7). */
function normalCdf(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.5 * z);
  const erfc =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t *
                                  (1.48851587 +
                                    t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? 1 - erfc / 2 : erfc / 2;
}

interface Moments {
  mean: number;
  variance: number;
}

function pertMoments(min: number, mode: number, max: number): Moments {
  const mean = (min + 4 * mode + max) / 6;
  return { mean, variance: max > min ? ((mean - min) * (max - mean)) / 7 : 0 };
}

/** Mean and variance of LEF x LM for independent LEF and LM. */
function riskMoments(r: FairRiskInput): Moments {
  const f = pertMoments(r.lefMin, r.lefMostLikely, r.lefMax);
  const m = pertMoments(r.lmMin, r.lmMostLikely, r.lmMax);
  const mean = f.mean * m.mean;
  const second =
    (f.variance + f.mean ** 2) * (m.variance + m.mean ** 2) - mean ** 2;
  return { mean, variance: Math.max(0, second) };
}

interface Lognormal {
  /** Point mass when the variance is 0 (or the mean is 0). */
  degenerate: number | null;
  mu: number;
  sigma: number;
}

function lognormalFromMoments({ mean, variance }: Moments): Lognormal {
  if (mean <= 0 || variance <= 0) {
    return { degenerate: Math.max(mean, 0), mu: 0, sigma: 0 };
  }
  const sigma2 = Math.log(1 + variance / mean ** 2);
  return {
    degenerate: null,
    mu: Math.log(mean) - sigma2 / 2,
    sigma: Math.sqrt(sigma2),
  };
}

function lognormalQuantile(d: Lognormal, p: number): number {
  if (d.degenerate !== null) return d.degenerate;
  return Math.exp(d.mu + d.sigma * normalQuantile(p));
}

function lognormalCdf(d: Lognormal, x: number): number {
  if (d.degenerate !== null) return x >= d.degenerate ? 1 : 0;
  if (x <= 0) return 0;
  return normalCdf((Math.log(x) - d.mu) / d.sigma);
}

// ──────────────────────────────────────────────────────────────
// Monte Carlo
// ──────────────────────────────────────────────────────────────

interface Simulation {
  /** Portfolio loss per draw, ascending. */
  sorted: Float64Array;
  perRisk: Moments[];
}

function simulate(
  risks: readonly FairRiskInput[],
  iterations: number,
  seed: string,
): Simulation {
  const streams = risks.map((r, i) => ({
    lef: seeded(`${seed}:${r.riskId}:${i}:lef`),
    lm: seeded(`${seed}:${r.riskId}:${i}:lm`),
  }));
  const totals = new Float64Array(iterations);
  const sums = new Float64Array(risks.length);
  const squares = new Float64Array(risks.length);
  for (let it = 0; it < iterations; it++) {
    let total = 0;
    for (let i = 0; i < risks.length; i++) {
      const r = risks[i]!;
      const s = streams[i]!;
      const loss =
        pert(r.lefMin, r.lefMostLikely, r.lefMax, s.lef) *
        pert(r.lmMin, r.lmMostLikely, r.lmMax, s.lm);
      sums[i] = sums[i]! + loss;
      squares[i] = squares[i]! + loss * loss;
      total += loss;
    }
    totals[it] = total;
  }
  totals.sort();
  const perRisk = risks.map((_, i) => {
    const mean = sums[i]! / iterations;
    return {
      mean,
      variance: Math.max(0, squares[i]! / iterations - mean * mean),
    };
  });
  return { sorted: totals, perRisk };
}

function quantile(sorted: Float64Array, p: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

function contributions(
  risks: readonly FairRiskInput[],
  perRisk: Moments[],
): RiskContribution[] {
  const total = perRisk.reduce((s, m) => s + m.mean, 0);
  return risks
    .map((r, i) => ({
      riskId: r.riskId,
      title: r.title,
      expectedLoss: round2(perRisk[i]!.mean),
      standardDeviation: round2(Math.sqrt(perRisk[i]!.variance)),
      share: total > 0 ? round4(perRisk[i]!.mean / total) : 0,
    }))
    .sort((a, b) => b.expectedLoss - a.expectedLoss);
}

function emptyResult(): VarComputation {
  return {
    riskCount: 0,
    varP50: 0,
    varP75: 0,
    varP90: 0,
    varP95: 0,
    varP99: 0,
    expectedLoss: 0,
    standardDeviation: 0,
    histogram: [],
    lossExceedance: [],
    riskContributions: [],
  };
}

function monteCarlo(
  risks: readonly FairRiskInput[],
  iterations: number,
  seed: string,
): VarComputation {
  const { sorted, perRisk } = simulate(risks, iterations, seed);
  const n = sorted.length;
  let sum = 0;
  for (const v of sorted) sum += v;
  const mean = sum / n;
  let sq = 0;
  for (const v of sorted) sq += (v - mean) ** 2;
  const min = sorted[0]!;
  const max = sorted[n - 1]!;
  const width = (max - min) / HISTOGRAM_BINS;
  const counts = new Array<number>(HISTOGRAM_BINS).fill(0);
  for (const v of sorted) {
    const b =
      width > 0
        ? Math.min(HISTOGRAM_BINS - 1, Math.floor((v - min) / width))
        : 0;
    counts[b] = counts[b]! + 1;
  }
  const histogram =
    width > 0
      ? counts.map((c, b) => ({
          from: round2(min + b * width),
          to: round2(min + (b + 1) * width),
          share: round4(c / n),
        }))
      : [{ from: round2(min), to: round2(max), share: 1 }];
  const lossExceedance = Array.from(
    { length: EXCEEDANCE_POINTS + 1 },
    (_, k) => {
      const threshold = (max * k) / EXCEEDANCE_POINTS;
      // First index whose value exceeds the threshold.
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (sorted[mid]! <= threshold) lo = mid + 1;
        else hi = mid;
      }
      return {
        threshold: round2(threshold),
        probability: round4((n - lo) / n),
      };
    },
  );
  return {
    riskCount: risks.length,
    varP50: round2(quantile(sorted, 0.5)),
    varP75: round2(quantile(sorted, 0.75)),
    varP90: round2(quantile(sorted, 0.9)),
    varP95: round2(quantile(sorted, 0.95)),
    varP99: round2(quantile(sorted, 0.99)),
    expectedLoss: round2(mean),
    standardDeviation: round2(Math.sqrt(sq / n)),
    histogram,
    lossExceedance,
    riskContributions: contributions(risks, perRisk),
  };
}

function analytical(risks: readonly FairRiskInput[]): VarComputation {
  const perRisk = risks.map(riskMoments);
  const total = perRisk.reduce(
    (acc, m) => ({
      mean: acc.mean + m.mean,
      variance: acc.variance + m.variance,
    }),
    { mean: 0, variance: 0 },
  );
  const dist = lognormalFromMoments(total);
  const q = (p: number) => round2(lognormalQuantile(dist, p));
  const top = lognormalQuantile(dist, 0.999);
  const width = top / HISTOGRAM_BINS;
  const histogram =
    width > 0
      ? Array.from({ length: HISTOGRAM_BINS }, (_, b) => {
          const from = b * width;
          const to = (b + 1) * width;
          // The last band also carries the tail above the 99.9th percentile.
          const upper = b === HISTOGRAM_BINS - 1 ? 1 : lognormalCdf(dist, to);
          return {
            from: round2(from),
            to: round2(to),
            share: round4(upper - lognormalCdf(dist, from)),
          };
        })
      : [{ from: 0, to: 0, share: 1 }];
  const lossExceedance = Array.from(
    { length: EXCEEDANCE_POINTS + 1 },
    (_, k) => {
      const threshold = (top * k) / EXCEEDANCE_POINTS;
      return {
        threshold: round2(threshold),
        probability: round4(1 - lognormalCdf(dist, threshold)),
      };
    },
  );
  return {
    riskCount: risks.length,
    varP50: q(0.5),
    varP75: q(0.75),
    varP90: q(0.9),
    varP95: q(0.95),
    varP99: q(0.99),
    expectedLoss: round2(total.mean),
    standardDeviation: round2(Math.sqrt(total.variance)),
    histogram,
    lossExceedance,
    riskContributions: contributions(risks, perRisk),
  };
}

/**
 * The loss distribution of the portfolio by the chosen method. An empty
 * portfolio has no loss: every figure is 0 and the charts are empty.
 */
export function computeVar(
  risks: readonly FairRiskInput[],
  options: ComputeOptions,
): VarComputation {
  assertInputs(risks);
  if (risks.length === 0) return emptyResult();
  if (options.methodology === "fair") return analytical(risks);
  if (!Number.isInteger(options.iterations) || options.iterations < 1) {
    throw new Error("Monte Carlo needs a positive whole number of iterations");
  }
  return monteCarlo(risks, options.iterations, options.seed);
}

/** The VaR at one confidence level, by the chosen method. */
function varAt(
  risks: readonly FairRiskInput[],
  options: ComputeOptions,
  confidenceLevel: number,
): number {
  if (risks.length === 0) return 0;
  if (options.methodology === "fair") {
    const total = risks.map(riskMoments).reduce(
      (acc, m) => ({
        mean: acc.mean + m.mean,
        variance: acc.variance + m.variance,
      }),
      { mean: 0, variance: 0 },
    );
    return round2(
      lognormalQuantile(lognormalFromMoments(total), confidenceLevel),
    );
  }
  const { sorted } = simulate(risks, options.iterations, options.seed);
  return round2(quantile(sorted, confidenceLevel));
}

// ──────────────────────────────────────────────────────────────
// Sensitivity
// ──────────────────────────────────────────────────────────────

export interface SensitivityParameter {
  parameter: RqSensitivityParameter;
  label: string;
  riskId?: string;
  lowValue: number;
  highValue: number;
}

interface TornadoEntry {
  parameter: RqSensitivityParameter;
  label: string;
  riskId: string | null;
  riskTitle: string | null;
  lowValue: number;
  highValue: number;
  varAtLow: number;
  varAtHigh: number;
  /** |varAtHigh - varAtLow| */
  swing: number;
}

interface WaterfallStep {
  parameter: RqSensitivityParameter;
  label: string;
  riskId: string | null;
  riskTitle: string | null;
  value: number;
  varBefore: number;
  varAfter: number;
  delta: number;
}

export interface SensitivityComputation {
  baselineVar: number;
  tornado: {
    methodology: RqMethodology;
    iterations: number | null;
    confidenceLevel: number;
    riskCount: number;
    entries: TornadoEntry[];
  };
  waterfall: {
    baselineVar: number;
    finalVar: number;
    steps: WaterfallStep[];
  };
}

function scaleSpread(
  min: number,
  mode: number,
  max: number,
  factor: number,
): [number, number, number] {
  return [
    Math.max(0, mode - factor * (mode - min)),
    mode,
    mode + factor * (max - mode),
  ];
}

/** The risks with one parameter set to `factor`. */
function applyParameter(
  risks: readonly FairRiskInput[],
  p: Pick<SensitivityParameter, "parameter" | "riskId">,
  factor: number,
): FairRiskInput[] {
  return risks.map((r) => {
    if (p.riskId && r.riskId !== p.riskId) return r;
    switch (p.parameter) {
      case "lef":
        return {
          ...r,
          lefMin: r.lefMin * factor,
          lefMostLikely: r.lefMostLikely * factor,
          lefMax: r.lefMax * factor,
        };
      case "lm":
        return {
          ...r,
          lmMin: r.lmMin * factor,
          lmMostLikely: r.lmMostLikely * factor,
          lmMax: r.lmMax * factor,
        };
      case "lef_range": {
        const [lefMin, lefMostLikely, lefMax] = scaleSpread(
          r.lefMin,
          r.lefMostLikely,
          r.lefMax,
          factor,
        );
        return { ...r, lefMin, lefMostLikely, lefMax };
      }
      case "lm_range": {
        const [lmMin, lmMostLikely, lmMax] = scaleSpread(
          r.lmMin,
          r.lmMostLikely,
          r.lmMax,
          factor,
        );
        return { ...r, lmMin, lmMostLikely, lmMax };
      }
    }
  });
}

/**
 * One-at-a-time sensitivity of the VaR at `confidenceLevel` (see the head of
 * this file). Throws when a parameter names a risk outside the scope.
 */
export function computeSensitivity(
  risks: readonly FairRiskInput[],
  parameters: readonly SensitivityParameter[],
  options: ComputeOptions & { confidenceLevel: number },
): SensitivityComputation {
  assertInputs(risks);
  const { confidenceLevel } = options;
  if (!(confidenceLevel > 0 && confidenceLevel < 1)) {
    throw new Error("The confidence level must lie between 0 and 1");
  }
  const titles = new Map(risks.map((r) => [r.riskId, r.title]));
  for (const p of parameters) {
    if (p.riskId && !titles.has(p.riskId)) {
      throw new Error(
        `parameter "${p.label}" refers to a risk outside the analysed scope`,
      );
    }
  }
  const at = (rs: readonly FairRiskInput[]) =>
    varAt(rs, options, confidenceLevel);
  const baselineVar = at(risks);
  const entries: TornadoEntry[] = parameters
    .map((p) => {
      const varAtLow = at(applyParameter(risks, p, p.lowValue));
      const varAtHigh = at(applyParameter(risks, p, p.highValue));
      return {
        parameter: p.parameter,
        label: p.label,
        riskId: p.riskId ?? null,
        riskTitle: p.riskId ? (titles.get(p.riskId) ?? null) : null,
        lowValue: p.lowValue,
        highValue: p.highValue,
        varAtLow,
        varAtHigh,
        swing: round2(Math.abs(varAtHigh - varAtLow)),
      };
    })
    .sort((a, b) => b.swing - a.swing);

  const steps: WaterfallStep[] = [];
  let current: readonly FairRiskInput[] = risks;
  let currentVar = baselineVar;
  for (const e of entries) {
    current = applyParameter(
      current,
      { parameter: e.parameter, riskId: e.riskId ?? undefined },
      e.highValue,
    );
    const next = at(current);
    steps.push({
      parameter: e.parameter,
      label: e.label,
      riskId: e.riskId,
      riskTitle: e.riskTitle,
      value: e.highValue,
      varBefore: currentVar,
      varAfter: next,
      delta: round2(next - currentVar),
    });
    currentVar = next;
  }

  return {
    baselineVar,
    tornado: {
      methodology: options.methodology,
      iterations:
        options.methodology === "monte_carlo" ? options.iterations : null,
      confidenceLevel,
      riskCount: risks.length,
      entries,
    },
    waterfall: { baselineVar, finalVar: currentVar, steps },
  };
}
