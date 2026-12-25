// [OP-408] Attack paths from exposed assets to crown jewels.
//
// The graph is the asset graph of the organisation: an edge A -> B means an
// attacker who controls A can reach B (asset connections, architecture
// relationships and data flows). Every asset has a hop probability, the
// chance that an attacker who reaches it also compromises it: a base value,
// raised by its open vulnerabilities (by severity or CVSS) and by its control
// gaps (control evaluations that are not effective). For each pair of entry
// point and crown jewel the most likely path is kept (shortest path on
// -log p); its risk score is 100 x the product of the hop probabilities.

export const ASSET_EXPOSURES = [
  "internet",
  "partner",
  "internal",
  "isolated",
] as const;

/** Exposures an attack starts from. */
const ENTRY_EXPOSURES = new Set<string>(["internet", "partner"]);

const SEVERITY_PROBABILITY: Record<string, number> = {
  critical: 0.9,
  high: 0.7,
  medium: 0.5,
  low: 0.3,
};

const BASE_PROBABILITY = 0.2;
const GAP_INCREMENT = 0.1;
const MAX_PROBABILITY = 0.95;

export interface AttackGraphAsset {
  id: string;
  name: string;
  exposure: string | null;
  isCrownJewel: boolean;
  /** Severities of open vulnerabilities (low | medium | high | critical). */
  vulnerabilitySeverities: string[];
  /** CVE identifiers of open CVE matches, with their CVSS base score. */
  cves: Array<{ id: string; cvss: number | null }>;
  /** Controls evaluated as not effective on this asset. */
  controlGaps: Array<{ controlId: string; title: string }>;
}

export function hopProbability(a: AttackGraphAsset): number {
  let p = BASE_PROBABILITY;
  for (const s of a.vulnerabilitySeverities) {
    p = Math.max(p, SEVERITY_PROBABILITY[s] ?? BASE_PROBABILITY);
  }
  for (const c of a.cves) {
    if (c.cvss !== null) p = Math.max(p, c.cvss / 10);
  }
  p += GAP_INCREMENT * a.controlGaps.length;
  return Math.min(MAX_PROBABILITY, Math.round(p * 100) / 100);
}

interface AttackPath {
  entryAssetId: string;
  targetAssetId: string;
  pathJson: Array<{
    assetId: string;
    assetName: string;
    cveIds: string[];
    controlGaps: string[];
    hopProbability: number;
  }>;
  hopCount: number;
  riskScore: number;
  /** Controls with a gap on this path; each counts this one path. */
  blockingControlsJson: Array<{
    controlId: string;
    controlName: string;
    wouldEliminatePaths: number;
  }>;
}

export function findAttackPaths(
  assets: AttackGraphAsset[],
  edges: Array<{ from: string; to: string }>,
  options: { maxDepth: number; minRiskScore?: number; limit?: number },
): AttackPath[] {
  const byId = new Map(assets.map((a) => [a.id, a]));
  const p = new Map(assets.map((a) => [a.id, hopProbability(a)]));
  const out = new Map<string, Set<string>>();
  for (const e of edges) {
    if (e.from === e.to || !byId.has(e.from) || !byId.has(e.to)) continue;
    if (!out.has(e.from)) out.set(e.from, new Set());
    out.get(e.from)!.add(e.to);
  }
  const entries = assets.filter(
    (a) => a.exposure !== null && ENTRY_EXPOSURES.has(a.exposure),
  );
  const targets = new Set(
    assets.filter((a) => a.isCrownJewel).map((a) => a.id),
  );

  const paths: AttackPath[] = [];
  for (const entry of entries) {
    // Hop-limited shortest paths on cost = -log p (Bellman-Ford by layer:
    // layer k holds the cheapest way to reach a node in exactly k hops).
    // Costs are positive, so the cheapest path never repeats a node.
    let layer = new Map<string, number>([
      [entry.id, -Math.log(p.get(entry.id)!)],
    ]);
    const prevByLayer: Array<Map<string, string>> = [new Map()];
    const best = new Map<string, { cost: number; k: number }>([
      [entry.id, { cost: layer.get(entry.id)!, k: 0 }],
    ]);
    for (let k = 1; k <= options.maxDepth && layer.size > 0; k++) {
      const next = new Map<string, number>();
      const prev = new Map<string, string>();
      for (const [from, c] of layer) {
        for (const to of out.get(from) ?? []) {
          const nc = c - Math.log(p.get(to)!);
          if (nc < (next.get(to) ?? Infinity)) {
            next.set(to, nc);
            prev.set(to, from);
          }
        }
      }
      prevByLayer.push(prev);
      for (const [id, c] of next) {
        if (c < (best.get(id)?.cost ?? Infinity)) best.set(id, { cost: c, k });
      }
      layer = next;
    }

    for (const target of targets) {
      const hit = best.get(target);
      if (!hit) continue;
      // An exposed crown jewel is a path of its own (zero hops).
      const chain = [target];
      for (let k = hit.k; k > 0; k--) {
        chain.unshift(prevByLayer[k]!.get(chain[0]!)!);
      }
      const riskScore = Math.round(Math.exp(-hit.cost) * 10000) / 100;
      if (
        options.minRiskScore !== undefined &&
        riskScore < options.minRiskScore
      )
        continue;
      const gaps = new Map<string, string>();
      for (const id of chain) {
        for (const g of byId.get(id)!.controlGaps)
          gaps.set(g.controlId, g.title);
      }
      paths.push({
        entryAssetId: entry.id,
        targetAssetId: target,
        pathJson: chain.map((id) => {
          const a = byId.get(id)!;
          return {
            assetId: id,
            assetName: a.name,
            cveIds: a.cves.map((c) => c.id),
            controlGaps: a.controlGaps.map((g) => g.title),
            hopProbability: p.get(id)!,
          };
        }),
        hopCount: chain.length - 1,
        riskScore,
        blockingControlsJson: [...gaps].map(([controlId, controlName]) => ({
          controlId,
          controlName,
          wouldEliminatePaths: 1,
        })),
      });
    }
  }
  return paths
    .sort((a, b) => b.riskScore - a.riskScore || a.hopCount - b.hopCount)
    .slice(0, options.limit ?? 100);
}
