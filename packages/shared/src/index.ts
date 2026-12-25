export * from "./schemas";
export * from "./types";
export * from "./modules";
export * from "./process-status";
// B2 Release-Cycle: multi-stage approval chain logic (process_approval_step)
export * from "./process-approval";
export * from "./document-link-rules";
// DMS document control: major/minor versioning, effective dating,
// four-eyes check, review-reminder staging, retention-purge rules.
export * from "./document-control";
export * from "./calendar-template";
export * from "./calendar-recurrence";
// Control embeddings: canonical text + SHA-256 content hash for the
// pgvector sync cron (control_embedding, migration 0377).
export * from "./control-embedding";
// [OP-388] Event log parsing and basic process mining.
export * from "./process-mining";
export * from "./archimate-exchange";
export * from "./continuous-audit-builtins";
export * from "./monte-carlo";
export * from "./icfr";
export * from "./attack-paths";
export * from "./kri-trend";
export * from "./portfolio-csv";
export * from "./evidence-review-rules";
export {
  getRequiredHexKey,
  aesGcmEncrypt,
  aesGcmDecrypt,
  type AesGcmCiphertext,
} from "./env-key";
// Wave-24 F#1: versioned single-column encrypt-at-rest envelope
// (SECRET_ENCRYPTION_KEY, "v1:<iv>:<tag>:<ct>", rotation via
// SECRET_ENCRYPTION_KEY_PREVIOUS). For new secret columns prefer this
// over the three-column env-key.ts layout.
export {
  encryptSecret,
  decryptSecret,
  isEncryptedSecret,
  sealSecret,
  openSecret,
  type OpenedSecret,
} from "./secret-crypto";
export {
  checkWebhookUrl,
  checkOutboundUrl,
  normalizeNumericIPv4,
  webhookUrlRefine,
  webhookUrlRefineMessage,
  type WebhookUrlCheckResult,
  type OutboundUrlCheckOptions,
} from "./url-safety";
// #S04-04: ZIP/XLSX decompression-bomb pre-flight. Pure (no node:
// built-ins), so it is safe in the client bundle too.
export {
  inspectZipArchive,
  assertZipWithinLimits,
  ZipBombError,
  SPREADSHEET_ZIP_LIMITS,
  type ZipEntryInfo,
  type ZipInspection,
  type ZipLimits,
} from "./lib/zip-safety";
// #S04-09: the per-route query-parameter primitives deliberately live in
// apps/web/src/lib/query-schema.ts, NOT here. This package pins zod 3.x
// while apps/web resolves zod 4.x; schema OBJECTS built here cannot be
// embedded in a z.object() built there (v3 instances inside a v4 schema
// break at runtime). Only version-agnostic code belongs in @grc/shared.
// #S04-06: magic-byte content-type verification for uploads.
export {
  sniffFileType,
  verifyUploadSignature,
  MAGIC_BYTE_SIGNATURES,
  type SniffedFileType,
  type UploadSignatureResult,
} from "./lib/file-signature";
// NOTE: `checkResolvedHostIsPublic` (DNS-rebind defense) is server-only
// — import via `@grc/shared/lib/url-safety-server` from server code.
// Not re-exported here because pulling Node's `dns` into the client
// bundle breaks Next.js webpack.
// #WAVE21-MAR-P2-03: BIA → Asset-Classification cascade (write-side
// derivation). Override resolver lives in apps/web's ISMS routes.
export * from "./cascades/bia-asset-criticality";
// #WAVE22-MAR-P2-04: CMMI maturity calculation — pure function with
// two-stage filter + confidence tag. Consumed by /erm/maturity (org-
// wide) and /programmes/journeys/[id]/maturity (Catalog-Scoped).
export * from "./maturity/cmmi";
export {
  ALLOWED_TRANSITIONS,
  phaseForStatus,
  validateGate1Setup,
  validateGate2SoaCoverage,
  validateGate3RiskAssessment,
  validateGate4Coverage,
  validateTransition,
  buildSetupChecklist,
  type AssessmentPhase,
  type AssessmentSnapshot,
  type Blocker,
  type PhaseChecklist,
  type RiskEvalStats,
  type SoaStats,
  type TransitionRequest,
  type TransitionResult,
} from "./state-machines/isms-assessment";
export {
  BIA_ALLOWED_TRANSITIONS,
  validateBcmsGate1Setup,
  validateBcmsGate2Coverage,
  validateBiaTransition,
  type BiaSnapshot,
  type BiaCoverageStats,
  type BiaTransitionRequest,
  type BiaTransitionResult,
} from "./state-machines/bcms-bia";
export {
  BCP_ALLOWED_TRANSITIONS,
  validateBcpGate3Review,
  validateBcpGate5Approval,
  validateBcpGate6Publish,
  validateBcpTransition,
  type BcpSnapshot,
  type BcpTransitionRequest,
  type BcpTransitionResult,
  type PublishContext,
} from "./state-machines/bcms-bcp";
export {
  EXERCISE_ALLOWED_TRANSITIONS,
  validateExerciseGate7Execute,
  validateExerciseGate8Close,
  validateExerciseTransition,
  type ExerciseSnapshot,
  type ExerciseTransitionRequest,
  type ExerciseTransitionResult,
} from "./state-machines/bcms-exercise";
export {
  CRISIS_ALLOWED_TRANSITIONS,
  validateCrisisGate9Activate,
  validateCrisisGate10Resolve,
  validateCrisisTransition,
  computeDoraDeadlines,
  type CrisisSnapshot,
  type CrisisTransitionRequest,
  type CrisisTransitionResult,
  type DoraDeadlines,
} from "./state-machines/bcms-crisis";
export {
  NC_STATUSES,
  NC_ALLOWED_TRANSITIONS,
  CA_STATUSES,
  CA_ALLOWED_TRANSITIONS,
  isNcStatus,
  isCaStatus,
  validateNcTransition,
  validateCaTransition,
  assertCanCloseNc,
  assertCanCloseMajorNc,
  type NcStatus,
  type CaStatus,
  type NcTransitionInput,
  type NcTransitionResult,
  type CorrectiveActionSnapshot,
  type CloseAssertion,
} from "./state-machines/isms-nc";
export {
  RISK_STATUSES,
  RISK_ALLOWED_TRANSITIONS,
  RISK_TRANSITIONS_REQUIRING_REASON,
  isRiskStatus,
  validateRiskStatusTransition,
  transitionRequiresReason,
  type RiskStatus,
  type RiskStatusTransitionInput,
  type RiskStatusTransitionResult,
} from "./state-machines/risk-status";
export {
  RISK_ACCEPTANCE_STATUSES,
  RISK_ACCEPTANCE_ALLOWED_TRANSITIONS,
  isRiskAcceptanceStatus,
  validateRiskAcceptanceTransition,
  validateAcceptanceFourEyes,
  resolveAcceptanceAuthority,
  canAcceptWithRoles,
  riskLevelFromScore,
  type RiskAcceptanceStatus,
  type RiskAcceptanceTransitionResult,
  type AcceptanceAuthorityBand,
  type ResolvedAcceptanceAuthority,
} from "./state-machines/risk-acceptance";
export {
  ESG_REPORT_STATUSES,
  ESG_REPORT_ACTIONS,
  ESG_REPORT_ACTION_RULES,
  isEsgReportAction,
  validateEsgReportAction,
  type EsgReportAction,
} from "./state-machines/esg-annual-report";
export { riskScoreLevel, type RiskScoreLevel } from "./risk-score-level";
export {
  PROGRAMME_JOURNEY_STATUSES,
  PROGRAMME_JOURNEY_TRANSITIONS,
  isProgrammeJourneyStatus,
  validateJourneyTransition,
  evaluateJourneyHealth,
  computeJourneyProgress,
  type ProgrammeJourneyStatus,
  type JourneyTransitionInput,
  type JourneyTransitionResult,
  type JourneyHealthInput,
  type JourneyHealthResult,
  type HealthSignal,
} from "./state-machines/programme-journey";
export {
  PROGRAMME_STEP_STATUSES,
  PROGRAMME_STEP_TRANSITIONS,
  isProgrammeStepStatus,
  validateStepTransition,
  assertCanStartStep,
  assertCanReviewStep,
  computeNextBestActions,
  type ProgrammeStepStatus,
  type StepTransitionInput,
  type StepTransitionResult,
  type StepStartPreconditionInput,
  type StepStartPreconditionResult,
  type StepReviewPreconditionInput,
  type StepReviewPreconditionResult,
  type StepCandidate,
  type NextActionItem,
  type NextBestActionsInput,
} from "./state-machines/programme-step";
export {
  ROPA_ALLOWED_TRANSITIONS,
  validateRopaGate1Activate,
  validateRopaTransition,
  countDpiaFlags,
  isDpiaRequired,
  type RopaSnapshot,
  type RopaTransitionRequest,
  type RopaTransitionResult,
  type DpiaCriteriaFlags,
} from "./state-machines/dpms-ropa";
export {
  DPIA_ALLOWED_TRANSITIONS,
  validateDpiaGate3Start,
  validateDpiaGate3Complete,
  validateDpiaGate3Approve,
  validateDpiaTransition,
  type DpiaSnapshot,
  type DpiaTransitionRequest,
  type DpiaTransitionResult,
} from "./state-machines/dpms-dpia";
export {
  DSR_ALLOWED_TRANSITIONS,
  validateDsrGate6Verify,
  validateDsrGate7Response,
  validateDsrGate8Close,
  validateDsrTransition,
  computeDsrDeadline,
  type DsrSnapshot,
  type DsrTransitionRequest,
  type DsrTransitionResult,
  type DsrDeadline,
} from "./state-machines/dpms-dsr";
export {
  BREACH_ALLOWED_TRANSITIONS,
  validateBreachGate9Assess,
  validateBreachGate10NotifyDpa,
  validateBreachGate11NotifyIndividuals,
  validateBreachGate12Close,
  validateBreachTransition,
  computeBreachDeadline,
  type BreachSnapshot,
  type BreachTransitionRequest,
  type BreachTransitionResult,
  type BreachDeadline,
} from "./state-machines/dpms-breach";
export {
  validateTiaQuality,
  assessTransferRisk,
  ADEQUACY_COUNTRIES,
  EU_EEA_COUNTRIES,
  type TiaSnapshot,
  type TransferRiskAssessment,
  type LegalMechanism,
} from "./state-machines/dpms-tia";
export {
  decideRetention,
  validateConsentType,
  isConsentStillValid,
  type RetentionScheduleRule,
  type RetentionExecutionContext,
  type RetentionDecision,
  type ConsentTypeMeta,
  type ConsentValidationResult,
} from "./state-machines/dpms-retention";
export {
  AVV_ALLOWED_TRANSITIONS,
  validateAvvGateActivate,
  validateAvvTransition,
  checkAvvReviewStatus,
  type AvvAgreementStatus,
  type AvvSnapshot,
  type AvvTransitionRequest,
  type AvvTransitionResult,
  type AvvReviewStatus,
} from "./state-machines/dpms-avv";
export {
  AI_STAGE_ALLOWED_TRANSITIONS,
  hasProhibitedPractice,
  countProhibitedPractices,
  canTransitionToProduction,
  classifyAiSystem,
  validateHighRiskProductionGate,
  aiActNotice,
  aiActNoticeMessages,
  type AiActNotice,
  type AiRiskCategory,
  type AiDevelopmentStage,
  type ProhibitedPracticesFlags,
  type ClassificationContext,
  type HighRiskProductionReadiness,
} from "./state-machines/aiact-system";
export {
  countCompletedProcedures,
  computeQmsMaturity,
  assessQmsReadinessForCe,
  assessIso42001Gap,
  assessAiRiskPortfolio,
  type QmsProcedureChecklist,
  type QmsReadinessResult,
  type Iso42001Context,
  type Iso42001GapResult,
  type AiRiskDimension,
  type AiRisk,
  type AiRiskAssessmentQuality,
} from "./state-machines/aiact-qms";
export {
  assessDataGovernance,
  assessAnnexIvCompleteness,
  validateDeclarationOfConformity,
  assessSubstantialChange,
  type DataGovernanceQuality,
  type DataGovernanceResult,
  type AnnexIvSections,
  type AnnexIvResult,
  type DeclarationOfConformityInput,
  type DeclarationValidation,
  type ChangeSignal,
  type SubstantialChangeAssessment,
} from "./state-machines/aiact-docgov";
export {
  assessLoggingCapability,
  assessHumanOversight,
  assessOversightLogQuality,
  assessDeployerCompliance,
  assessTransparencyCoverage,
  type LogCategory,
  type LoggingCapabilityContext,
  type LoggingCapabilityResult,
  type HumanOversightDesign,
  type OversightAssessment,
  type OversightLogStats,
  type OversightLogQuality,
  type DeployerDutyContext,
  type DeployerComplianceResult,
  type TransparencyObligationType,
  type TransparencyContext,
  type TransparencyResult,
} from "./state-machines/aiact-oversight";
export {
  selectConformityProcedure,
  evaluateConformityChecklist,
  validateCeMarkingGate,
  assessPostMarketPlan,
  type ConformityProcedure,
  type AnnexIIICategory,
  type ConformityRequirement,
  type ConformityChecklistResult,
  type CeMarkingGateContext,
  type CeMarkingGateResult,
  type PostMarketPlanQuality,
  type PostMarketPlanResult,
} from "./state-machines/aiact-conformity";
export {
  determineFriaRequirement,
  assessFriaQuality,
  classifyIncidentDeadline,
  checkIncidentOverdue,
  type DeployerType,
  type FriaDetermination,
  type FriaRequirementResult,
  type FundamentalRight,
  type FriaRightAssessment,
  type FriaQualityInput,
  type FriaQualityResult,
  type IncidentClassification,
  type IncidentDeadlineResult,
  type AiActIncidentSnapshot,
  type IncidentOverdueResult,
} from "./state-machines/aiact-fria-incident";
export {
  classifyGpaiSystemicRisk,
  assessGpaiObligations,
  computeAnnualReport,
  type GpaiSystemicRiskContext,
  type GpaiSystemicRiskResult,
  type GpaiObligationContext,
  type GpaiObligationResult,
  type AnnualReportInput,
  type AnnualReportResult,
  type AnnualReportItem,
} from "./state-machines/aiact-gpai-report";
export {
  aggregateCrossFindings,
  prioritizeFindings,
  normalizeIcsFindingSeverity,
  normalizeIcsFindingStatus,
  normalizeIsmsNcSeverity,
  normalizeIsmsNcStatus,
  normalizeAiIncidentSeverity,
  normalizeBreachSeverity,
  type FindingModule,
  type NormalizedSeverity,
  type NormalizedStatus,
  type CrossModuleFinding,
  type CrossFindingAggregate,
  type PrioritizedFinding,
} from "./state-machines/cross-findings";
export {
  mapDpiaRiskToErm,
  mapFriaRightToErm,
  mapAiIncidentToErm,
  decideRiskSync,
  buildSyncBatch,
  type DpiaRiskSource,
  type FriaRightSource,
  type AiIncidentSource,
  type SyncedRiskDraft,
  type SyncDecision,
  type SyncBatchInput,
  type SyncBatchResult,
} from "./state-machines/cross-risk-sync";
export {
  computeIsmsHealth,
  computeBcmsHealth,
  computeDpmsHealth,
  computeAiActHealth,
  computeExecutiveDashboard,
  type IsmsDashboardInput,
  type BcmsDashboardInput,
  type DpmsDashboardInput,
  type AiActDashboardInput,
  type ExecutiveDashboardInput,
  type ExecutiveDashboardResult,
  type ModuleHealth,
  type HealthStatus,
} from "./state-machines/grc-executive-dashboard";
export * from "./bpmn-parser";
export * from "./bpmn-diff";
export * from "./bpmn-validator";
export * from "./fair-simulation";
export * from "./dd-token";
export * from "./esg-calculations";
export * from "./ces";
export * from "./wb-crypto";
export * from "./color-utils";
export * from "./utils/language-resolver";
export * from "./utils/xliff";
export * from "./board-kpi";
export * from "./nis2-compliance";
export * from "./lib/evaluation-phase-engine";
export * from "./lib/damage-index";
export * from "./lib/bpmn-raci-engine";
export * from "./lib/bpmn-walkthrough-engine";
export * from "./lib/excel-to-bpmn";
export * from "./lib/excel-stream-reader";
export * from "./lib/framework-test-plans";
// ADR-011 rev.3 — external audit-chain anchors.
// These modules import node: built-ins (crypto, fs, tls via the OTS lib)
// and cannot be re-exported here or client bundles break. Server callers
// (worker cron, Next API routes) import via explicit subpaths:
//   @grc/shared/lib/merkle-tree
//   @grc/shared/lib/freetsa
//   @grc/shared/lib/opentimestamps
//   @grc/shared/lib/opentimestamps-upgrade
export * from "./utils/distributions";
export * from "./cpe-matcher";
export * from "./cci";
export { DashboardCache } from "./cache";
export type { CacheAdapter, CacheMetrics } from "./cache";
export {
  runFAIRSimulation as runFAIRMonteCarlo,
  buildHistogram,
  buildExceedanceCurve,
  distributeLossComponents,
  DEFAULT_LOSS_COMPONENTS,
  type FAIRParams,
  type SimulationResult as FAIRSimulationOutput,
  type LossComponent,
} from "./utils/fair-monte-carlo";

// [OP-286] Password rules, shared with the operator path in
// packages/db/src/create-admin.ts.
export * from "./password-policy";
// [OP-472] Attribute sampling (sample size, evaluation, seeded selection)
// and the CCM dashboard aggregation.
export * from "./lib/attribute-sampling";
export * from "./lib/ccm-dashboard";
// [OP-521] VaR and sensitivity engine of the risk quantification module.
export * from "./lib/risk-quant-engine";
