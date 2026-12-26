// [OP-405] Monte Carlo simulation of annual loss for a simulation scenario.
//
// The simulation runner refused every run since WP9 ("Monte-Carlo / what-if
// simulation is not implemented"). This is the model for scenarios of type
// monte_carlo, from two of their parameters (simulation_parameter):
//
//   frequency  events per year      (min, default = most likely, max)
//   impact     loss per event       (min, default = most likely, max, unit)
//
// Each iteration draws a yearly rate from `frequency`, an event count from
// a Poisson distribution with that rate, and a loss per event from
// `impact`; the year's loss is their sum (frequency x severity, as in FAIR).
// Distributions: triangular (min, most likely, max), uniform (min, max),
// normal (mean = default, sigma = (max - min) / 6, truncated to [min, max];
// the parameter default of simulation_parameter), pert (beta-PERT over min,
// most likely, max with shape 4), lognormal (median = default, sigma =
// ln(max / min) / 6 in log space, truncated to [min, max], needs min > 0),
// fixed (the default). These are the values the parameter API accepts
// (createSimulationParameterSchema). The generator is seeded, so the same
// run gives the same figures.

interface Parameter {
  parameterKey: string;
  minValue: string | number | null;
  maxValue: string | number | null;
  defaultValue: string | number | null;
  distribution: string | null;
  unit?: string | null;
}

interface Dist {
  kind: "triangular" | "uniform" | "normal" | "pert" | "lognormal" | "fixed";
  min: number;
  mode: number;
  max: number;
  unit: string | null;
}

const num = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === "" ? NaN : Number(v);

function toDist(p: Parameter): Dist | string {
  const kind = (p.distribution ?? "triangular").toLowerCase();
  const min = num(p.minValue);
  const max = num(p.maxValue);
  const mode = num(p.defaultValue);
  const unit = p.unit ?? null;
  const bad = (why: string) => `parameter "${p.parameterKey}": ${why}`;
  if (kind === "fixed") {
    if (!Number.isFinite(mode) || mode < 0) {
      return bad("a fixed value needs a default of at least 0");
    }
    return { kind, min: mode, mode, max: mode, unit };
  }
  if (
    kind !== "triangular" &&
    kind !== "uniform" &&
    kind !== "normal" &&
    kind !== "pert" &&
    kind !== "lognormal"
  ) {
    return bad(
      `distribution "${p.distribution}" is not supported (triangular, uniform, normal, pert, lognormal, fixed)`,
    );
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min) {
    return bad("needs 0 <= min <= max");
  }
  if (kind !== "uniform") {
    if (!Number.isFinite(mode) || mode < min || mode > max) {
      return bad(`a ${kind} distribution needs min <= default <= max`);
    }
    if (kind === "lognormal" && min <= 0) {
      return bad("a lognormal distribution needs min > 0");
    }
    return { kind, min, mode, max, unit };
  }
  return { kind, min, mode: (min + max) / 2, max, unit };
}

interface MonteCarloInput {
  frequency: Dist;
  impact: Dist;
}

/** The model input from the scenario parameters, or the reason it is not one. */
export function monteCarloInput(
  parameters: readonly Parameter[],
): MonteCarloInput | string {
  const byKey = new Map(parameters.map((p) => [p.parameterKey, p]));
  const out: Partial<MonteCarloInput> = {};
  for (const key of ["frequency", "impact"] as const) {
    const p = byKey.get(key);
    if (!p) {
      return `the scenario needs a parameter "${key}" (frequency: events per year, impact: loss per event)`;
    }
    const d = toDist(p);
    if (typeof d === "string") return d;
    out[key] = d;
  }
  return out as MonteCarloInput;
}

/** Deterministic generator (mulberry32) seeded from a string. */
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
  return (
    Math.sqrt(-2 * Math.log(Math.max(rand(), Number.EPSILON))) *
    Math.cos(2 * Math.PI * rand())
  );
}

/** Gamma(shape, 1) for shape >= 1 (Marsaglia and Tsang). */
function gamma(shape: number, rand: () => number): number {
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const z = standardNormal(rand);
    const v = (1 + c * z) ** 3;
    if (v <= 0) continue;
    const u = Math.max(rand(), Number.EPSILON);
    if (Math.log(u) < 0.5 * z * z + d - d * v + d * Math.log(v)) return d * v;
  }
}

function draw(d: Dist, rand: () => number): number {
  if (d.kind === "fixed" || d.max === d.min) return d.mode;
  if (d.kind === "pert") {
    // Beta-PERT with shape 4: both beta parameters are at least 1.
    const a = 1 + (4 * (d.mode - d.min)) / (d.max - d.min);
    const b = 1 + (4 * (d.max - d.mode)) / (d.max - d.min);
    const x = gamma(a, rand);
    const y = gamma(b, rand);
    return d.min + (x / (x + y)) * (d.max - d.min);
  }
  if (d.kind === "lognormal") {
    const sigma = Math.log(d.max / d.min) / 6;
    const v = Math.exp(Math.log(d.mode) + sigma * standardNormal(rand));
    return Math.min(d.max, Math.max(d.min, v));
  }
  const u = rand();
  if (d.kind === "uniform") return d.min + u * (d.max - d.min);
  if (d.kind === "normal") {
    const z =
      Math.sqrt(-2 * Math.log(Math.max(u, Number.EPSILON))) *
      Math.cos(2 * Math.PI * rand());
    const v = d.mode + z * ((d.max - d.min) / 6);
    return Math.min(d.max, Math.max(d.min, v));
  }
  const c = (d.mode - d.min) / (d.max - d.min);
  return u < c
    ? d.min + Math.sqrt(u * (d.max - d.min) * (d.mode - d.min))
    : d.max - Math.sqrt((1 - u) * (d.max - d.min) * (d.max - d.mode));
}

function poisson(lambda: number, rand: () => number): number {
  if (lambda <= 0) return 0;
  if (lambda > 50) {
    // Normal approximation for large rates.
    const u1 = Math.max(rand(), Number.EPSILON);
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rand());
    return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * z));
  }
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k += 1;
    p *= rand();
  } while (p > limit);
  return k - 1;
}

interface MetricSummary {
  mean: number;
  median: number;
  p5: number;
  p95: number;
  min: number;
  max: number;
  stdDev: number;
  histogram: Array<{ from: number; to: number; count: number }>;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

function summarise(values: number[], bins = 20): MetricSummary {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((s, v) => s + v, 0) / n;
  const variance = sorted.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  const min = sorted[0]!;
  const max = sorted[n - 1]!;
  const width = (max - min) / bins || 1;
  const histogram = Array.from({ length: bins }, (_, i) => ({
    from: min + i * width,
    to: min + (i + 1) * width,
    count: 0,
  }));
  for (const v of sorted) {
    const i = Math.min(bins - 1, Math.floor((v - min) / width));
    histogram[i]!.count += 1;
  }
  return {
    mean,
    median: quantile(sorted, 0.5),
    p5: quantile(sorted, 0.05),
    p95: quantile(sorted, 0.95),
    min,
    max,
    stdDev: Math.sqrt(variance),
    histogram,
  };
}

export function simulateAnnualLoss(
  input: MonteCarloInput,
  iterations: number,
  confidenceLevel: number,
  seed: string,
): {
  annualLoss: MetricSummary;
  eventCount: MetricSummary;
  valueAtRisk: number;
} {
  const rand = seeded(seed);
  const losses: number[] = [];
  const counts: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const events = poisson(draw(input.frequency, rand), rand);
    let loss = 0;
    for (let e = 0; e < events; e++) loss += draw(input.impact, rand);
    losses.push(loss);
    counts.push(events);
  }
  const sorted = [...losses].sort((a, b) => a - b);
  return {
    annualLoss: summarise(losses),
    eventCount: summarise(counts),
    valueAtRisk: quantile(sorted, confidenceLevel),
  };
}
