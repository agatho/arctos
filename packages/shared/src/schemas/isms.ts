import { z } from "zod";

// Sprint 5a: ISMS — Assets, Protection Requirements & Incidents

export const protectionLevel = z.enum(["normal", "high", "very_high"]);
export const incidentSeverity = z.enum(["low", "medium", "high", "critical"]);
export const incidentStatus = z.enum([
  "detected",
  "triaged",
  "contained",
  "eradicated",
  "recovered",
  "lessons_learned",
  "closed",
]);
export const dependencyType = z.enum([
  "uses",
  "produces",
  "manages",
  "depends_on",
]);
export const ismsObjectCriticality = z.enum([
  "low",
  "medium",
  "high",
  "critical",
]);

// ─── Asset Classification (PRQ) ─────────────────────────────

export const classifyAssetSchema = z.object({
  confidentialityLevel: protectionLevel,
  confidentialityReason: z.string().max(2000).optional(),
  integrityLevel: protectionLevel,
  integrityReason: z.string().max(2000).optional(),
  availabilityLevel: protectionLevel,
  availabilityReason: z.string().max(2000).optional(),
  reviewDate: z.string().date().optional(),
});

// ─── Process-Asset Linkage (EAM) ────────────────────────────

export const createProcessAssetSchema = z.object({
  processId: z.string().guid(),
  assetId: z.string().guid(),
  dependencyType: dependencyType.default("uses"),
  criticality: ismsObjectCriticality.default("medium"),
  notes: z.string().max(2000).optional(),
});

// ─── Threats ─────────────────────────────────────────────────

export const createThreatSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().max(5000).optional(),
  threatCategory: z.string().max(100).optional(),
  likelihoodRating: z.number().int().min(1).max(5).optional(),
  catalogEntryId: z.string().guid().optional(),
});

// ─── Vulnerabilities ─────────────────────────────────────────

export const createVulnerabilitySchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().max(5000).optional(),
  cveReference: z.string().max(50).optional(),
  affectedAssetId: z.string().guid().optional(),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  mitigationControlId: z.string().guid().optional(),
});

// ─── Risk Scenarios ──────────────────────────────────────────

export const createRiskScenarioSchema = z.object({
  threatId: z.string().guid(),
  vulnerabilityId: z.string().guid().optional(),
  assetId: z.string().guid(),
  riskId: z.string().guid().optional(),
  description: z.string().max(5000).optional(),
});

// ─── Security Incidents ──────────────────────────────────────

export const createIncidentSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().max(10000).optional(),
  severity: incidentSeverity.default("medium"),
  incidentType: z.string().max(100).optional(),
  detectedAt: z.string().datetime().optional(),
  assignedTo: z.string().guid().optional(),
  affectedAssetIds: z.array(z.string().guid()).default([]),
  affectedProcessIds: z.array(z.string().guid()).default([]),
  isDataBreach: z.boolean().default(false),
});

export const updateIncidentSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  description: z.string().max(10000).optional(),
  severity: incidentSeverity.optional(),
  incidentType: z.string().max(100).optional(),
  assignedTo: z.string().guid().nullable().optional(),
  affectedAssetIds: z.array(z.string().guid()).optional(),
  affectedProcessIds: z.array(z.string().guid()).optional(),
  isDataBreach: z.boolean().optional(),
  rootCause: z.string().max(10000).optional(),
  remediationActions: z.string().max(10000).optional(),
  lessonsLearned: z.string().max(10000).optional(),
});

// ─── Incident Status Transition ──────────────────────────────

export const incidentStatusTransitions: Record<string, string[]> = {
  detected: ["triaged"],
  triaged: ["contained", "eradicated"],
  contained: ["eradicated"],
  eradicated: ["recovered"],
  recovered: ["lessons_learned"],
  lessons_learned: ["closed"],
  closed: ["detected"], // reopen
};

export function isValidIncidentTransition(from: string, to: string): boolean {
  return incidentStatusTransitions[from]?.includes(to) ?? false;
}

export const incidentStatusTransitionSchema = z.object({
  status: incidentStatus,
});

// ─── Incident Timeline ───────────────────────────────────────

export const createIncidentTimelineEntrySchema = z.object({
  actionType: z.enum([
    "detection",
    "triage",
    "containment",
    "communication",
    "escalation",
    "recovery",
    "eradication",
    "lessons_learned",
    "other",
  ]),
  description: z.string().min(1).max(5000),
  occurredAt: z.string().datetime().optional(),
});

// Sprint 5b: ISMS Assessment schemas

const assessmentScopeTypeValues = [
  "full",
  "department",
  "asset_group",
  "custom",
] as const;
const evalResultValues = [
  "effective",
  "partially_effective",
  "ineffective",
  "not_applicable",
  "not_evaluated",
] as const;
const riskDecisionValues = [
  "accept",
  "mitigate",
  "transfer",
  "avoid",
  "pending",
] as const;
const soaApplicabilityValues = [
  "applicable",
  "not_applicable",
  "partially_applicable",
] as const;
const soaImplementationValues = [
  "implemented",
  "partially_implemented",
  "planned",
  "not_implemented",
] as const;
const reviewStatusValues = [
  "planned",
  "in_progress",
  "completed",
  "cancelled",
] as const;

const maturityScale = z.number().int().min(1).max(5);

// ─── Assessment Run ────────────────────────────────────────────

export const createAssessmentRunSchema = z
  .object({
    name: z.string().min(1).max(500),
    description: z.string().max(5000).optional(),
    scopeType: z.enum(assessmentScopeTypeValues).default("full"),
    scopeFilter: z.record(z.string(), z.unknown()).optional(),
    framework: z.string().max(100).default("iso27001"),
    periodStart: z.string().min(1),
    periodEnd: z.string().min(1),
    leadAssessorId: z.string().guid().optional(),
  })
  .refine((data) => data.periodEnd >= data.periodStart, {
    message: "periodEnd must be >= periodStart",
    path: ["periodEnd"],
  });

// ─── Setup wizard (ADR-014 Phase 3 ISMS Sprint 1.1) ────────────
//
// 3-step wizard input: a more complete structure than createAssessmentRun.
// Contains: basics, scope filter structuring, team.
// The route /setup-wizard validates that gate G1 CAN be met after saving
// (it does not have to be -- the wizard can also be saved partially and
// finalised later).

export const assessmentSetupWizardSchema = z
  .object({
    // Step 1: Basics
    name: z.string().min(1).max(500),
    // Scope statement -- min. 200 characters for gate G1 (finalise), here
    // only >=1, so that the wizard can be saved in between.
    description: z.string().min(1).max(5000),
    // Multi-framework support: one run can cover several frameworks at once
    // via cross-framework mappings.
    frameworks: z.array(z.string().max(100)).min(1).max(10),

    // Step 2: Scope
    scopeType: z.enum(assessmentScopeTypeValues).default("full"),
    scopeFilter: z
      .object({
        assetIds: z.array(z.string().guid()).optional(),
        processIds: z.array(z.string().guid()).optional(),
        unitIds: z.array(z.string().guid()).optional(),
        locationIds: z.array(z.string().guid()).optional(),
        contextFactors: z.string().max(2000).optional(),
      })
      .optional(),

    // Step 3: Team + Timeline
    leadAssessorId: z.string().guid(),
    periodStart: z.string().min(1),
    periodEnd: z.string().min(1),
  })
  .refine((data) => data.periodEnd >= data.periodStart, {
    message: "periodEnd must be >= periodStart",
    path: ["periodEnd"],
  })
  .refine(
    (data) => {
      const diffMs =
        new Date(data.periodEnd).getTime() -
        new Date(data.periodStart).getTime();
      return diffMs >= 14 * 24 * 60 * 60 * 1000;
    },
    {
      message: "The assessment period must cover at least 14 days",
      path: ["periodEnd"],
    },
  );

export type AssessmentSetupWizardInput = z.infer<
  typeof assessmentSetupWizardSchema
>;

// ─── Control Evaluation ────────────────────────────────────────

export const submitControlEvalSchema = z.object({
  controlId: z.string().guid(),
  assetId: z.string().guid().optional(),
  result: z.enum(evalResultValues),
  evidence: z.string().max(10000).optional(),
  notes: z.string().max(5000).optional(),
  evidenceDocumentIds: z.array(z.string().guid()).default([]),
  currentMaturity: maturityScale.optional(),
  targetMaturity: maturityScale.optional(),
});

// ─── Risk Evaluation ───────────────────────────────────────────

export const submitRiskEvalSchema = z.object({
  riskScenarioId: z.string().guid(),
  residualLikelihood: z.number().int().min(1).max(5).optional(),
  residualImpact: z.number().int().min(1).max(5).optional(),
  decision: z.enum(riskDecisionValues),
  justification: z.string().max(5000).optional(),
});

// ─── SoA (Statement of Applicability) ──────────────────────────

export const updateSoaEntrySchema = z.object({
  controlId: z.string().guid().nullable().optional(),
  applicability: z.enum(soaApplicabilityValues).optional(),
  applicabilityJustification: z.string().max(5000).optional(),
  implementation: z.enum(soaImplementationValues).optional(),
  implementationNotes: z.string().max(5000).optional(),
  responsibleId: z.string().guid().nullable().optional(),
});

export const bulkUpdateSoaSchema = z.object({
  entries: z
    .array(
      z.object({
        catalogEntryId: z.string().guid(),
        controlId: z.string().guid().nullable().optional(),
        applicability: z.enum(soaApplicabilityValues).optional(),
        applicabilityJustification: z.string().max(5000).optional(),
        implementation: z.enum(soaImplementationValues).optional(),
        implementationNotes: z.string().max(5000).optional(),
        responsibleId: z.string().guid().nullable().optional(),
      }),
    )
    .min(1)
    .max(200),
});

// ─── Management Review ─────────────────────────────────────────

export const createManagementReviewSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().max(10000).optional(),
  reviewDate: z.string().min(1),
  chairId: z.string().guid().optional(),
  participantIds: z.array(z.string().guid()).default([]),
  nextReviewDate: z.string().optional(),
  // Cockpit: optional review period for the 9.3 input aggregation
  periodStart: z.string().optional(),
  periodEnd: z.string().optional(),
});

export const updateManagementReviewSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  description: z.string().max(10000).optional(),
  reviewDate: z.string().optional(),
  status: z.enum(reviewStatusValues).optional(),
  chairId: z.string().guid().nullable().optional(),
  participantIds: z.array(z.string().guid()).optional(),
  changesInContext: z.string().max(10000).optional(),
  performanceFeedback: z.string().max(10000).optional(),
  riskAssessmentResults: z.string().max(10000).optional(),
  auditResults: z.string().max(10000).optional(),
  improvementOpportunities: z.string().max(10000).optional(),
  decisions: z.record(z.string(), z.unknown()).optional(),
  actionItems: z.record(z.string(), z.unknown()).optional(),
  minutes: z.string().max(50000).optional(),
  nextReviewDate: z.string().nullable().optional(),
  // Cockpit: optional review period for the 9.3 input aggregation
  periodStart: z.string().nullable().optional(),
  periodEnd: z.string().nullable().optional(),
});

// ─── Management Review Items (Cockpit, ISO 27001 9.3.2) ───────

// Input categories for review items. Covers the mandatory 9.3.2 inputs
// (a–f) plus the cockpit data sources (documents, KPIs).
export const MANAGEMENT_REVIEW_ITEM_CATEGORIES = [
  "previous_actions", // 9.3.2 a) status of actions from the previous review
  "context_changes", // 9.3.2 b) changes in external/internal issues
  "risks", // 9.3.2 e) risk assessment / risk treatment plan status
  "findings", // 9.3.2 c1) nonconformities & corrective actions
  "audits", // 9.3.2 c4) audit results
  "control_effectiveness", // 9.3.2 c2) monitoring and measurement results
  "incidents", // security incidents in the period
  "documents", // overdue document reviews (document control)
  "kpis", // key figures / KRIs
  "improvement", // 9.3.2 f) opportunities for continual improvement
  "other",
] as const;

export type ManagementReviewItemCategory =
  (typeof MANAGEMENT_REVIEW_ITEM_CATEGORIES)[number];

// Optional action: creates a work_item (typeKey management_review_action) on
// create/update and links it.
const reviewItemActionSchema = z.object({
  title: z.string().min(1).max(500),
  responsibleId: z.string().guid().optional(),
  dueDate: z.string().optional(),
});

export const createManagementReviewItemSchema = z.object({
  category: z.enum(MANAGEMENT_REVIEW_ITEM_CATEGORIES),
  content: z.string().min(1).max(10000),
  decision: z.string().max(10000).optional(),
  sortOrder: z.number().int().min(0).optional(),
  action: reviewItemActionSchema.optional(),
});

export const updateManagementReviewItemSchema = z.object({
  category: z.enum(MANAGEMENT_REVIEW_ITEM_CATEGORIES).optional(),
  content: z.string().min(1).max(10000).optional(),
  decision: z.string().max(10000).nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
  action: reviewItemActionSchema.optional(),
});

// ─── Maturity Rating ───────────────────────────────────────────

export const rateMaturitySchema = z.object({
  controlId: z.string().guid(),
  assessmentRunId: z.string().guid().optional(),
  currentMaturity: maturityScale,
  targetMaturity: maturityScale,
  justification: z.string().max(5000).optional(),
});
