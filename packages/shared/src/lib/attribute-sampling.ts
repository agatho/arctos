// [OP-472] Statistical attribute sampling for audit tests of controls.
//
// Two halves, both pure (no I/O, no Node built-ins — safe in the client
// bundle as well):
//
//   1. Sample size and evaluation. The sample size is the smallest `n` for
//      which, if the true population deviation rate were the TOLERABLE rate,
//      observing at most the EXPECTED number of deviations would happen with
//      a probability no greater than the accepted risk (1 - confidence). The
//      probability is computed exactly with the hypergeometric distribution,
//      so small populations get the finite-population benefit without an
//      approximate correction factor; for large populations it converges to
//      the binomial figures of the published attribute-sampling tables
//      (95 % confidence, 5 % tolerable, 0 % expected -> 59 items).
//      Evaluation computes the upper deviation limit for the observed number
//      of deviations with the binomial distribution (the conservative choice
//      the tables use) and compares it with the tolerable rate.
//
//   2. Reproducible selection. Every draw is driven by a seeded PRNG
//      (cyrb128 -> sfc32). The seed and the algorithm name are recorded with
//      the sample, so a reviewer can re-run the draw and obtain exactly the
//      same items.

/** Algorithm identifier stored next to the seed. Bump on any change. */
export const SAMPLE_SELECTION_ALGORITHM = "cyrb128-sfc32-v1";

/** Largest sample size the calculator will propose before giving up. */
export const MAX_ATTRIBUTE_SAMPLE_SIZE = 5000;

// ─── Probability helpers ────────────────────────────────────

const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012,
  9.9843695780195716e-6, 1.5056327351493116e-7,
];

function logGamma(x: number): number {
  if (x < 0.5) {
    // Reflection formula.
    return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  }
  const z = x - 1;
  let a = 0.99999999999980993;
  const t = z + LANCZOS.length - 0.5;
  LANCZOS.forEach((c, i) => {
    a += c / (z + i + 1);
  });
  return (
    0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a)
  );
}

function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return Number.NEGATIVE_INFINITY;
  if (k === 0 || k === n) return 0;
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

/** P(X <= k) for X ~ Binomial(n, p). */
export function binomialCdf(k: number, n: number, p: number): number {
  if (k < 0) return 0;
  if (k >= n) return 1;
  if (p <= 0) return 1;
  if (p >= 1) return 0;
  const lp = Math.log(p);
  const lq = Math.log(1 - p);
  let sum = 0;
  for (let i = 0; i <= k; i++) {
    sum += Math.exp(logChoose(n, i) + i * lp + (n - i) * lq);
  }
  return Math.min(1, sum);
}

/**
 * P(X <= k) for X ~ Hypergeometric(population N, D deviations, draws n).
 */
export function hypergeometricCdf(
  k: number,
  populationSize: number,
  deviations: number,
  draws: number,
): number {
  const N = populationSize;
  const D = deviations;
  const n = draws;
  const lo = Math.max(0, n - (N - D));
  const hi = Math.min(k, D, n);
  if (hi < lo) return 0;
  const denom = logChoose(N, n);
  let sum = 0;
  for (let i = lo; i <= hi; i++) {
    sum += Math.exp(logChoose(D, i) + logChoose(N - D, n - i) - denom);
  }
  return Math.min(1, sum);
}

// ─── Sample size ────────────────────────────────────────────

interface AttributeSampleSizeInput {
  /** Number of items in the population (>= 1). */
  populationSize: number;
  /** Confidence level in percent, e.g. 95. */
  confidenceLevel: number;
  /** Tolerable deviation rate in percent, e.g. 5. */
  tolerableDeviationRate: number;
  /** Expected deviation rate in percent, e.g. 1. Must be below tolerable. */
  expectedDeviationRate: number;
}

export interface AttributeSampleSizeResult {
  sampleSize: number;
  /** Deviations that may be found in the sample without failing the test. */
  allowableDeviations: number;
  /** Achieved risk of over-reliance (probability, 0..1). */
  achievedRisk: number;
  /** True when the whole population has to be tested. */
  fullPopulation: boolean;
  method: "hypergeometric";
}

export class SampleSizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SampleSizeError";
  }
}

export function calculateAttributeSampleSize(
  input: AttributeSampleSizeInput,
): AttributeSampleSizeResult {
  const N = Math.floor(input.populationSize);
  if (!Number.isFinite(N) || N < 1) {
    throw new SampleSizeError("populationSize must be at least 1");
  }
  const alpha = 1 - input.confidenceLevel / 100;
  const pt = input.tolerableDeviationRate / 100;
  const pe = input.expectedDeviationRate / 100;
  if (!(alpha > 0 && alpha < 1)) {
    throw new SampleSizeError("confidenceLevel must be between 0 and 100");
  }
  if (!(pt > 0 && pt < 1)) {
    throw new SampleSizeError(
      "tolerableDeviationRate must be between 0 and 100",
    );
  }
  if (!(pe >= 0 && pe < pt)) {
    throw new SampleSizeError(
      "expectedDeviationRate must be at least 0 and below the tolerable rate",
    );
  }
  // Smallest deviation count whose rate reaches the tolerable rate.
  const D = Math.max(1, Math.ceil(pt * N - 1e-9));
  const limit = Math.min(N, MAX_ATTRIBUTE_SAMPLE_SIZE);
  for (let n = 1; n <= limit; n++) {
    const k = pe === 0 ? 0 : Math.ceil(n * pe - 1e-9);
    if (k >= n) continue;
    const risk = hypergeometricCdf(k, N, D, n);
    if (risk <= alpha) {
      return {
        sampleSize: n,
        allowableDeviations: k,
        achievedRisk: risk,
        fullPopulation: n === N,
        method: "hypergeometric",
      };
    }
  }
  if (N <= MAX_ATTRIBUTE_SAMPLE_SIZE) {
    // Testing every item leaves no sampling risk at all.
    return {
      sampleSize: N,
      allowableDeviations: pe === 0 ? 0 : Math.ceil(N * pe - 1e-9),
      achievedRisk: 0,
      fullPopulation: true,
      method: "hypergeometric",
    };
  }
  throw new SampleSizeError(
    `the expected deviation rate is too close to the tolerable rate: the sample would exceed ${MAX_ATTRIBUTE_SAMPLE_SIZE} items`,
  );
}

// ─── Evaluation ─────────────────────────────────────────────

/**
 * Upper deviation limit (percent) for `deviations` found in `sampleSize`
 * items at the given confidence level — the largest population deviation
 * rate that is still consistent with the observation.
 */
export function upperDeviationLimit(
  deviations: number,
  sampleSize: number,
  confidenceLevel: number,
): number {
  if (sampleSize <= 0) return 100;
  if (deviations >= sampleSize) return 100;
  const alpha = 1 - confidenceLevel / 100;
  let lo = deviations / sampleSize;
  let hi = 1;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (binomialCdf(deviations, sampleSize, mid) > alpha) lo = mid;
    else hi = mid;
  }
  return Math.round(hi * 10000) / 100;
}

export interface SampleEvaluation {
  deviations: number;
  sampleDeviationRate: number;
  upperDeviationLimit: number;
  tolerableDeviationRate: number;
  /** True when the upper deviation limit does not exceed the tolerable rate. */
  supportsReliance: boolean;
}

export function evaluateAttributeSample(input: {
  deviations: number;
  sampleSize: number;
  confidenceLevel: number;
  tolerableDeviationRate: number;
}): SampleEvaluation {
  const udl = upperDeviationLimit(
    input.deviations,
    input.sampleSize,
    input.confidenceLevel,
  );
  return {
    deviations: input.deviations,
    sampleDeviationRate:
      input.sampleSize > 0
        ? Math.round((input.deviations / input.sampleSize) * 10000) / 100
        : 0,
    upperDeviationLimit: udl,
    tolerableDeviationRate: input.tolerableDeviationRate,
    supportsReliance: udl <= input.tolerableDeviationRate,
  };
}

// ─── Seeded PRNG ────────────────────────────────────────────

function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** Deterministic uniform [0, 1) generator for a seed string. */
export function seededRandom(seed: string): () => number {
  let [a, b, c, d] = cyrb128(seed);
  return () => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

// ─── Selection ──────────────────────────────────────────────

export type SampleSelectionMethod =
  "random" | "systematic" | "stratified" | "monetary_unit";

interface PopulationItem {
  ref: string;
  amount?: number;
  stratum?: string;
}

export interface SelectedSampleItem {
  /** 1-based position of the item in the population listing. */
  position: number;
  ref: string;
  amount?: number;
  stratum?: string;
  /** Monetary-unit sampling: how many sampling units fell into the item. */
  hits?: number;
}

/** Floyd's algorithm: `count` distinct integers from 1..size, sorted. */
function floydPositions(
  size: number,
  count: number,
  rng: () => number,
): number[] {
  const chosen = new Set<number>();
  for (let j = size - count + 1; j <= size; j++) {
    const t = 1 + Math.floor(rng() * j);
    chosen.add(chosen.has(t) ? j : t);
  }
  return [...chosen].sort((x, y) => x - y);
}

interface DrawSampleInput {
  method: SampleSelectionMethod;
  populationSize: number;
  sampleSize: number;
  seed: string;
  /** Optional population listing; required for stratified and MUS. */
  population?: PopulationItem[];
}

export function drawSample(input: DrawSampleInput): SelectedSampleItem[] {
  const { method, populationSize: N, seed } = input;
  const n = Math.min(input.sampleSize, N);
  if (n < 1) return [];
  const rng = seededRandom(`${SAMPLE_SELECTION_ALGORITHM}:${method}:${seed}`);
  const items = input.population;
  const at = (position: number): SelectedSampleItem => {
    const item = items?.[position - 1];
    return {
      position,
      ref: item?.ref ?? String(position),
      ...(item?.amount !== undefined ? { amount: item.amount } : {}),
      ...(item?.stratum !== undefined ? { stratum: item.stratum } : {}),
    };
  };

  if (method === "random") {
    return floydPositions(N, n, rng).map(at);
  }

  if (method === "systematic") {
    const interval = N / n;
    const start = rng() * interval;
    const positions = new Set<number>();
    for (let i = 0; i < n; i++) {
      positions.add(Math.min(N, Math.floor(start + i * interval) + 1));
    }
    return [...positions].sort((x, y) => x - y).map(at);
  }

  if (!items || items.length !== N) {
    throw new SampleSizeError(
      `${method} sampling needs the population listing (one entry per item)`,
    );
  }

  if (method === "stratified") {
    const strata = new Map<string, number[]>();
    items.forEach((item, idx) => {
      const key = item.stratum ?? "";
      const list = strata.get(key) ?? [];
      list.push(idx + 1);
      strata.set(key, list);
    });
    // Proportional allocation, largest remainder, stable stratum order.
    const quotas = [...strata.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([k, members]) => {
        const exact = (members.length / N) * n;
        return {
          k,
          members,
          base: Math.floor(exact),
          rest: exact - Math.floor(exact),
        };
      });
    let remaining = n - quotas.reduce((s, q) => s + q.base, 0);
    for (const q of [...quotas].sort(
      (a, b) => b.rest - a.rest || a.k.localeCompare(b.k),
    )) {
      if (remaining <= 0) break;
      q.base += 1;
      remaining -= 1;
    }
    const out: number[] = [];
    for (const q of quotas) {
      const take = Math.min(q.base, q.members.length);
      for (const p of floydPositions(q.members.length, take, rng)) {
        const position = q.members[p - 1];
        if (position !== undefined) out.push(position);
      }
    }
    return out.sort((x, y) => x - y).map(at);
  }

  // monetary_unit — probability proportional to size, systematic over the
  // cumulative monetary amount.
  const total = items.reduce((s, i) => s + Math.max(0, i.amount ?? 0), 0);
  if (!(total > 0)) {
    throw new SampleSizeError(
      "monetary-unit sampling needs a positive amount on the population items",
    );
  }
  const interval = total / n;
  const start = rng() * interval;
  const hits = new Map<number, number>();
  let cumulative = 0;
  let next = start;
  let unit = 0;
  for (let idx = 0; idx < items.length && unit < n; idx++) {
    cumulative += Math.max(0, items[idx]?.amount ?? 0);
    while (unit < n && next < cumulative) {
      hits.set(idx + 1, (hits.get(idx + 1) ?? 0) + 1);
      unit += 1;
      next = start + unit * interval;
    }
  }
  return [...hits.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([position, count]) => ({ ...at(position), hits: count }));
}
