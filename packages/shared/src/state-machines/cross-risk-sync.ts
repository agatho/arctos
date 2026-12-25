// Cross-Module Risk-Sync (Epic 6.2)
//
// Maps DPIA risks (dpia_risk) and AI risks (aiFria.rightsAssessed + aiIncident)
// into the enterprise risk register (risk).

export type DpiaSeverity = "high" | "medium" | "low";
export type DpiaLikelihood = "high" | "medium" | "low";
export type DpiaImpact = "high" | "medium" | "low";

export interface DpiaRiskSource {
  id: string;
  orgId: string;
  dpiaId: string;
  // #WAVE17-P3-DPIA: was riskDescription. See migration 0323.
  description: string;
  severity: string;
  likelihood: string;
  impact: string;
}

export interface SyncedRiskDraft {
  title: string;
  description: string;
  riskCategory:
    | "strategic"
    | "operational"
    | "financial"
    | "compliance"
    | "cyber"
    | "reputational"
    | "esg";
  riskSource: "isms" | "erm" | "bcm" | "project" | "process";
  inherentLikelihood: number; // 1-5
  inherentImpact: number; // 1-5
  riskScoreInherent: number;
  /** Persisted as catalogSource + catalogEntryId for idempotency */
  catalogSource: string;
  catalogEntryId: string;
}

// ─── Qualitative -> Quantitative Scale ────────────────────────

const LEVEL_TO_SCALE: Record<string, number> = {
  low: 1,
  medium: 3,
  high: 5,
};

function toScale(level: string): number {
  return LEVEL_TO_SCALE[level.toLowerCase()] ?? 3;
}

// ─── DPIA -> ERM Mapping ──────────────────────────────────────

export function mapDpiaRiskToErm(src: DpiaRiskSource): SyncedRiskDraft {
  const lh = toScale(src.likelihood);
  const im = toScale(src.impact);
  const title =
    src.description.length > 100
      ? src.description.slice(0, 97) + "..."
      : src.description;

  return {
    title: `[DPIA] ${title}`,
    description: `Source: DPIA ${src.dpiaId}. ${src.description}`,
    riskCategory: "compliance",
    riskSource: "isms",
    inherentLikelihood: lh,
    inherentImpact: im,
    riskScoreInherent: lh * im,
    catalogSource: "dpms_dpia_risk",
    catalogEntryId: src.id,
  };
}

// ─── AI-Act FRIA Rights-Risk -> ERM Mapping ───────────────────

export type FundamentalRightImpact = "high" | "medium" | "low" | "negligible";

export interface FriaRightSource {
  friaId: string;
  orgId: string;
  right: string;
  impact: FundamentalRightImpact;
  residualRisk: FundamentalRightImpact;
  mitigation: string;
}

export function mapFriaRightToErm(src: FriaRightSource): SyncedRiskDraft {
  const impactScale: Record<FundamentalRightImpact, number> = {
    high: 5,
    medium: 3,
    low: 2,
    negligible: 1,
  };
  const lh = impactScale[src.residualRisk]; // residual risk as likelihood proxy
  const im = impactScale[src.impact];

  return {
    title: `[AI-Act FRIA] ${src.right} impact`,
    description: `Source: FRIA ${src.friaId}. Fundamental right: ${src.right}. Mitigation: ${src.mitigation}`,
    riskCategory: "compliance",
    riskSource: "isms",
    inherentLikelihood: lh,
    inherentImpact: im,
    riskScoreInherent: lh * im,
    catalogSource: "ai_act_fria_right",
    catalogEntryId: `${src.friaId}:${src.right}`,
  };
}

// ─── AI-Incident -> ERM Mapping ───────────────────────────────

export interface AiIncidentSource {
  id: string;
  orgId: string;
  aiSystemId: string | null;
  title: string;
  severity: string;
  isSerious: boolean;
  harmType: string | null;
  affectedPersonsCount: number | null;
}

export function mapAiIncidentToErm(src: AiIncidentSource): SyncedRiskDraft {
  // Serious + harm: likelihood=5 (already materialized), impact=5
  // Non-serious: likelihood=3, impact based on severity
  const lh = src.isSerious ? 5 : 3;
  const im = src.isSerious
    ? 5
    : src.severity === "high"
      ? 4
      : src.severity === "low"
        ? 2
        : 3;

  return {
    title: `[AI-Incident] ${src.title}`,
    description: `Source: AI-Incident ${src.id}. ${src.harmType ? `Harm type: ${src.harmType}. ` : ""}${
      src.affectedPersonsCount ? `Affected: ${src.affectedPersonsCount}. ` : ""
    }`,
    riskCategory: "cyber",
    riskSource: "isms",
    inherentLikelihood: lh,
    inherentImpact: im,
    riskScoreInherent: lh * im,
    catalogSource: "ai_act_incident",
    catalogEntryId: src.id,
  };
}

// ─── Sync Decision Logic ──────────────────────────────────────
//
// For idempotency: if a risk with the same (catalogSource, catalogEntryId)
// exists => update, otherwise insert. Threshold check: only sync if score
// >= 6 (medium x medium = 9, low x medium = 3 -> filter out low priority).

export interface SyncDecision {
  shouldSync: boolean;
  reason: string;
  score: number;
}

export function decideRiskSync(
  draft: SyncedRiskDraft,
  minScore = 6,
): SyncDecision {
  if (draft.riskScoreInherent < minScore) {
    return {
      shouldSync: false,
      reason: `Score ${draft.riskScoreInherent} < threshold ${minScore}. Not ERM-worthy.`,
      score: draft.riskScoreInherent,
    };
  }
  return {
    shouldSync: true,
    reason: `Score ${draft.riskScoreInherent} >= threshold ${minScore}. Sync to ERM.`,
    score: draft.riskScoreInherent,
  };
}

// ─── Sync Batch Aggregate ─────────────────────────────────────

export interface SyncBatchInput {
  dpiaRisks: DpiaRiskSource[];
  friaRights: FriaRightSource[];
  aiIncidents: AiIncidentSource[];
  minScore?: number;
}

export interface SyncBatchResult {
  totalCandidates: number;
  eligibleForSync: number;
  filteredByThreshold: number;
  drafts: SyncedRiskDraft[];
  /** [OP-506] `score` lets a page say why in the reader's language. */
  skipped: Array<{ catalogEntryId: string; reason: string; score: number }>;
}

export function buildSyncBatch(input: SyncBatchInput): SyncBatchResult {
  const minScore = input.minScore ?? 6;
  const drafts: SyncedRiskDraft[] = [];
  const skipped: Array<{
    catalogEntryId: string;
    reason: string;
    score: number;
  }> = [];

  const processCandidate = (draft: SyncedRiskDraft) => {
    const decision = decideRiskSync(draft, minScore);
    if (decision.shouldSync) {
      drafts.push(draft);
    } else {
      skipped.push({
        catalogEntryId: draft.catalogEntryId,
        reason: decision.reason,
        score: decision.score,
      });
    }
  };

  for (const d of input.dpiaRisks) processCandidate(mapDpiaRiskToErm(d));
  for (const f of input.friaRights) processCandidate(mapFriaRightToErm(f));
  for (const i of input.aiIncidents) processCandidate(mapAiIncidentToErm(i));

  const totalCandidates =
    input.dpiaRisks.length + input.friaRights.length + input.aiIncidents.length;

  return {
    totalCandidates,
    eligibleForSync: drafts.length,
    filteredByThreshold: skipped.length,
    drafts,
    skipped,
  };
}
