// Sprint 37: EAM Advanced types

export type TransferMechanism =
  "api" | "file_transfer" | "message_queue" | "database_replication" | "manual";
export type EncryptionType = "tls" | "vpn" | "none";
export type EncryptionAtRest = "aes256" | "none";
export type DataFlowFrequency =
  "real_time" | "hourly" | "daily" | "weekly" | "monthly" | "on_demand";
export type DataFlowStatus = "active" | "planned" | "deprecated";
export type LegalBasis =
  "consent" | "contract" | "legitimate_interest" | "legal_obligation";
export type SchremsIiSafeguard = "adequacy_decision" | "scc" | "bcr" | "none";
export type InterfaceType =
  | "rest_api"
  | "soap"
  | "graphql"
  | "grpc"
  | "file_transfer"
  | "message_queue"
  | "database_link"
  | "manual";
export type InterfaceDirection = "provides" | "consumes";
export type HealthStatus = "active" | "degraded" | "down" | "unknown";
export type TechCategory =
  | "language"
  | "framework"
  | "database"
  | "cloud_service"
  | "infrastructure"
  | "tool"
  | "platform";
export type TechQuadrant =
  "languages_frameworks" | "infrastructure" | "data_management" | "tools";
export type TechRing = "adopt" | "trial" | "assess" | "hold";
export type AcrChangeType =
  | "add_element"
  | "remove_element"
  | "modify_element"
  | "add_relationship"
  | "migration";
export type AcrStatus =
  "draft" | "submitted" | "under_review" | "approved" | "rejected" | "deferred";
export type AcrRiskAssessment = "low" | "medium" | "high" | "critical";
export type VoteChoice = "approve" | "reject" | "defer" | "abstain";
export type EamCloudProvider = "aws" | "azure" | "gcp";

export interface DataFlow {
  id: string;
  orgId: string;
  sourceElementId: string;
  targetElementId: string;
  name: string;
  description?: string;
  dataCategories: string[];
  containsPersonalData: boolean;
  transferMechanism: TransferMechanism;
  encryptionInTransit?: EncryptionType;
  encryptionAtRest?: EncryptionAtRest;
  frequency: DataFlowFrequency;
  volumePerDay?: string;
  hostingSource?: string;
  hostingTarget?: string;
  crossesEuBorder: boolean;
  legalBasis?: LegalBasis;
  schremsIiSafeguard?: SchremsIiSafeguard;
  ropaEntryId?: string;
  status: DataFlowStatus;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationInterface {
  id: string;
  orgId: string;
  elementId: string;
  name: string;
  description?: string;
  interfaceType: InterfaceType;
  direction: InterfaceDirection;
  protocol?: string;
  authentication?: string;
  dataFormat?: string;
  slaAvailability?: number;
  documentationUrl?: string;
  healthCheckUrl?: string;
  healthStatus: HealthStatus;
  lastHealthCheck?: string;
  createdAt: string;
}

export interface TechnologyEntry {
  id: string;
  orgId: string;
  name: string;
  category: TechCategory;
  quadrant: TechQuadrant;
  ring: TechRing;
  versionInUse?: string;
  latestVersion?: string;
  vendor?: string;
  description?: string;
  rationale?: string;
  movedFrom?: TechRing;
  movedAt?: string;
  websiteUrl?: string;
  applicationsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface TechnologyApplicationLink {
  id: string;
  technologyId: string;
  elementId: string;
  orgId: string;
  versionUsed?: string;
  notes?: string;
}

export interface ArchitectureChangeRequest {
  id: string;
  orgId: string;
  title: string;
  description: string;
  justification?: string;
  changeType: AcrChangeType;
  affectedElementIds: string[];
  riskAssessment: AcrRiskAssessment;
  costEstimate?: number;
  status: AcrStatus;
  submittedBy?: string;
  submittedAt?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  decisionRationale?: string;
  conditions?: string;
  implementationDeadline?: string;
  impactSummary?: AcrImpactSummary;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AcrImpactSummary {
  affectedProcesses?: string[];
  affectedControls?: string[];
  affectedDataFlows?: string[];
  complianceImplications?: string[];
  spofChange?: string;
  healthScoreDelta?: number;
}

export interface ArchitectureChangeVote {
  id: string;
  changeRequestId: string;
  userId: string;
  vote: VoteChoice;
  comment?: string;
  votedAt: string;
}

export interface ArchitectureHealthSnapshot {
  id: string;
  orgId: string;
  overallScore: number;
  portfolioAgeScore?: number;
  technologyCurrencyScore?: number;
  integrationComplexityScore?: number;
  spofCount?: number;
  ruleViolations?: number;
  dataFlowComplianceScore?: number;
  technicalDebtEur?: number;
  factorBreakdown?: Record<string, unknown>;
  snapshotAt: string;
}

export interface CloudServiceCatalogEntry {
  id: string;
  provider: EamCloudProvider;
  serviceName: string;
  category: string;
  description?: string;
  architectureType: string;
  regionAvailability?: string[];
}

export interface CrossBorderResult {
  crossesEuBorder: boolean;
  requiresSafeguard: boolean;
  hasAdequacy: boolean;
}

// [OP-385] null = not measured. overall covers the measured factors only;
// measuredWeight is their share of the model in percent.
export interface ArchHealthScore {
  overall: number | null;
  portfolioAge: number | null;
  techCurrency: number | null;
  integrationComplexity: number | null;
  spofScore: number | null;
  ruleCompliance: number | null;
  dataFlowCompliance: number | null;
  measuredWeight: number;
}

export interface TechnicalDebt {
  totalEur: number;
  eolApplications: { elementId: string; name: string; cost: number }[];
  unsupportedTech: { technologyId: string; name: string; cost: number }[];
}

export interface RedundancyCluster {
  clusterId: string;
  applications: { id: string; name: string; annualCost: number }[];
  overlapScore: number;
  sharedCapabilities: string[];
  estimatedSavings: number;
}

// [ARCTOS-FULL-2026-08-31 · Wave 8c] This is where `EU_EEA_COUNTRIES` used
// to be — 30 codes (EU-27 + IS/LI/NO), since e40ab5a5 (Sprints 34-37),
// without a single user in the repository.
//
// Wave 6a removed the second `ADEQUACY_COUNTRIES` directly below and left
// this list standing. The assertion that resulted from that counts the
// declarations — but only for ONE name. Exactly through this gap, a second
// `EU_EEA_COUNTRIES` came into being in `state-machines/dpms-tia.ts` in this
// wave while fixing OP-201: the EU/EEA list of the TPRM route was pulled into
// the package without checking whether the name already existed there.
//
// For the duration of this wave that recreated the same state that Wave 6a
// had eliminated: the named export in `index.ts` shadows the star export of
// the same name from `types.ts:39`, and what comes out of `@grc/shared` is
// not the list you read here. In content both were identical — the damage
// was the shadowing, not the content.
//
// It was noticed not by an assertion but by the dead-exports ratchet, and
// there as a supposed IMPROVEMENT: `eam-advanced.ts: 28 < Baseline 29`. The
// dead export had not disappeared; it had merely become reachable by name
// through the import in the TPRM route — the detector resolves by name and
// hit the wrong file. A gate that reports green for what is a defect.
//
// The one valid list is in `state-machines/dpms-tia.ts`, next to the
// adequacy list: both answer the same question and must be maintained
// together. The assertion now counts both names; see
// `packages/shared/tests/dpms-tia-retention.test.ts`.

// [N-2 · Wave 6a] This is where a SECOND list of adequacy decisions
// (`ADEQUACY_COUNTRIES`) used to be, and it was wrong.
//
// Measured on 2026-09-07: the same name is exported as a `Set` by
// `src/state-machines/dpms-tia.ts:114` and passed out of the barrel BY NAME
// in `src/index.ts:259`. A named export shadows the star export of the same
// name from `types.ts:39` — so what came out of `@grc/shared` was always the
// other list:
//
//   import { ADEQUACY_COUNTRIES } from "@grc/shared"
//   -> [object Set], contains GB: true | contains UK: false, count: 15
//
// The list here had not a single user and carried the code `"UK"` for the
// United Kingdom. That is not an ISO 3166-1 alpha-2 code (that is `GB`); a
// country code from the database would never have matched it. A shadowed,
// never-reached and additionally wrong copy of a legally relevant list is
// worse than none — it has been removed. The one valid list is in
// `state-machines/dpms-tia.ts`.
//
// What remains open and is NOT to be fixed here: a THIRD copy sits inline in
// `apps/web/src/app/api/v1/tprm/sub-processors/route.ts:90` and in turn
// differs — it lacks the USA. The same facts therefore get a different
// answer there than from `assessTransferRisk`.

export const ACR_STATUS_TRANSITIONS: Record<string, string[]> = {
  draft: ["submitted"],
  submitted: ["under_review"],
  under_review: ["approved", "rejected", "deferred"],
  approved: [],
  rejected: [],
  deferred: ["submitted"],
};
