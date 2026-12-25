import { z } from "zod";

// ─── TCFD Climate Risk Scenarios ───────────────────────────

export const createClimateRiskScenarioSchema = z.object({
  name: z.string().min(1).max(500),
  description: z.string().max(10000).optional(),
  scenario_type: z.enum(["physical", "transition"]),
  risk_category: z.string().min(1).max(50),
  temperature_pathway: z.enum(["1.5", "2.0", "3.0", "4.0"]),
  time_horizon: z.enum(["short", "medium", "long"]),
  likelihood_score: z.number().int().min(1).max(5).optional(),
  impact_score: z.number().int().min(1).max(5).optional(),
  financial_impact_min: z.number().min(0).optional(),
  financial_impact_max: z.number().min(0).optional(),
  financial_impact_currency: z.string().max(3).default("EUR"),
  affected_assets: z.string().max(5000).optional(),
  affected_business_lines: z.array(z.string()).max(50).optional(),
  geographic_scope: z.string().max(200).optional(),
  adaptation_measures: z.string().max(10000).optional(),
  mitigation_strategy: z.string().max(10000).optional(),
  residual_risk_score: z.number().int().min(1).max(5).optional(),
  tcfd_category: z
    .enum(["governance", "strategy", "risk_management", "metrics_targets"])
    .optional(),
  esrs_disclosure: z.string().max(20).optional(),
  sbti_relevance: z.boolean().default(false),
});

export const updateClimateRiskScenarioSchema = createClimateRiskScenarioSchema
  .partial()
  .extend({
    status: z
      .enum(["draft", "identified", "assessed", "mitigated", "closed"])
      .optional(),
  });

// Sprint 73: EU AI Act Governance Module Zod Schemas

// ─── AI System ──────────────────────────────────────────────

export const createAiSystemSchema = z.object({
  systemCode: z.string().min(1).max(30),
  name: z.string().min(1).max(500),
  description: z.string().max(5000).optional(),
  purpose: z.string().max(5000).optional(),
  aiTechnique: z
    .enum([
      "machine_learning",
      "deep_learning",
      "nlp",
      "computer_vision",
      "expert_system",
      "generative_ai",
    ])
    .optional(),
  riskClassification: z.enum(["unacceptable", "high", "limited", "minimal"]),
  riskJustification: z.string().max(5000).optional(),
  annexCategory: z
    .enum(["annex_i", "annex_ii", "annex_iii", "annex_iv", "none"])
    .optional(),
  providerOrDeployer: z.enum(["provider", "deployer", "both"]),
  providerName: z.string().max(500).optional(),
  providerJurisdiction: z.string().max(100).optional(),
  deploymentDate: z.string().optional(),
  humanOversightRequired: z.boolean().default(false),
  ownerId: z.string().guid().optional(),
});

export const updateAiSystemSchema = createAiSystemSchema.partial().extend({
  status: z
    .enum([
      "draft",
      "registered",
      "under_review",
      "compliant",
      "non_compliant",
      "decommissioned",
    ])
    .optional(),
  trainingData: z.record(z.string(), z.unknown()).optional(),
  inputData: z.record(z.string(), z.unknown()).optional(),
  outputData: z.record(z.string(), z.unknown()).optional(),
  affectedPersons: z
    .array(
      z.object({
        category: z.string(),
        count: z.number(),
        vulnerableGroup: z.boolean(),
      }),
    )
    .max(50)
    .optional(),
  technicalDocumentation: z.record(z.string(), z.unknown()).optional(),
  transparencyObligations: z.array(z.string()).max(20).optional(),
});

export const aiSystemQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  riskClassification: z
    .enum(["unacceptable", "high", "limited", "minimal"])
    .optional(),
  status: z
    .enum([
      "draft",
      "registered",
      "under_review",
      "compliant",
      "non_compliant",
      "decommissioned",
    ])
    .optional(),
  providerOrDeployer: z.enum(["provider", "deployer", "both"]).optional(),
});

// ─── Conformity Assessment ──────────────────────────────────

export const createAiConformityAssessmentSchema = z.object({
  aiSystemId: z.string().guid(),
  assessmentCode: z.string().min(1).max(30),
  assessmentType: z.enum(["self_assessment", "third_party", "notified_body"]),
  assessorName: z.string().max(500).optional(),
  requirements: z
    .array(
      z.object({
        requirementId: z.string(),
        description: z.string(),
        status: z.string(),
        evidence: z.string().optional(),
        notes: z.string().optional(),
      }),
    )
    .max(100)
    .optional(),
});

export const updateAiConformityAssessmentSchema = z.object({
  overallResult: z.enum(["pass", "fail", "conditional", "pending"]).optional(),
  findings: z
    .array(
      z.object({
        severity: z.string(),
        description: z.string(),
        recommendation: z.string(),
      }),
    )
    .max(100)
    .optional(),
  certificateRef: z.string().max(200).optional(),
  validFrom: z.string().optional(),
  validUntil: z.string().optional(),
  status: z.enum(["draft", "in_progress", "completed", "expired"]).optional(),
  requirements: z
    .array(
      z.object({
        requirementId: z.string(),
        description: z.string(),
        status: z.string(),
        evidence: z.string().optional(),
        notes: z.string().optional(),
      }),
    )
    .max(100)
    .optional(),
});

export const aiConformityQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  aiSystemId: z.string().guid().optional(),
  overallResult: z.enum(["pass", "fail", "conditional", "pending"]).optional(),
  status: z.enum(["draft", "in_progress", "completed", "expired"]).optional(),
});

// ─── Human Oversight Log ────────────────────────────────────

export const createAiOversightLogSchema = z.object({
  aiSystemId: z.string().guid(),
  logType: z.enum([
    "decision_override",
    "intervention",
    "monitoring_check",
    "bias_review",
    "performance_review",
  ]),
  description: z.string().min(1).max(5000),
  aiDecision: z.string().max(5000).optional(),
  humanDecision: z.string().max(5000).optional(),
  overrideReason: z.string().max(5000).optional(),
  affectedCount: z.number().int().min(0).optional(),
  riskLevel: z.enum(["low", "medium", "high", "critical"]).optional(),
  reviewedAt: z.string().datetime(),
});

export const aiOversightLogQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  aiSystemId: z.string().guid().optional(),
  logType: z
    .enum([
      "decision_override",
      "intervention",
      "monitoring_check",
      "bias_review",
      "performance_review",
    ])
    .optional(),
  since: z.string().datetime().optional(),
});

// ─── Transparency Entry ─────────────────────────────────────

export const createAiTransparencyEntrySchema = z.object({
  aiSystemId: z.string().guid(),
  entryType: z.enum([
    "eu_database_registration",
    "public_disclosure",
    "user_notification",
    "marking_labeling",
  ]),
  title: z.string().min(1).max(500),
  content: z.string().min(1).max(10000),
  publicUrl: z.string().url().max(2000).optional(),
  registrationRef: z.string().max(200).optional(),
});

export const updateAiTransparencyEntrySchema = z.object({
  title: z.string().min(1).max(500).optional(),
  content: z.string().min(1).max(10000).optional(),
  publicUrl: z.string().url().max(2000).optional(),
  status: z.enum(["draft", "published", "updated", "withdrawn"]).optional(),
});

// ─── FRIA ───────────────────────────────────────────────────

export const createAiFriaSchema = z.object({
  aiSystemId: z.string().guid(),
  assessmentCode: z.string().min(1).max(30),
  rightsAssessed: z
    .array(
      z.object({
        right: z.string(),
        impact: z.string(),
        mitigation: z.string(),
        residualRisk: z.string(),
      }),
    )
    .max(50)
    .optional(),
  overallImpact: z.enum(["high", "medium", "low", "negligible"]),
  mitigationPlan: z.string().max(10000).optional(),
});

export const updateAiFriaSchema = z.object({
  rightsAssessed: z
    .array(
      z.object({
        right: z.string(),
        impact: z.string(),
        mitigation: z.string(),
        residualRisk: z.string(),
      }),
    )
    .max(50)
    .optional(),
  discriminationRisk: z.record(z.string(), z.unknown()).optional(),
  dataProtectionImpact: z.record(z.string(), z.unknown()).optional(),
  accessToJustice: z.record(z.string(), z.unknown()).optional(),
  overallImpact: z.enum(["high", "medium", "low", "negligible"]).optional(),
  mitigationPlan: z.string().max(10000).optional(),
  consultationResults: z
    .array(
      z.object({
        stakeholder: z.string(),
        feedback: z.string(),
        incorporated: z.boolean(),
      }),
    )
    .max(50)
    .optional(),
  status: z.enum(["draft", "in_progress", "completed", "approved"]).optional(),
});

// ─── Framework Mapping ──────────────────────────────────────

export const createAiFrameworkMappingSchema = z.object({
  framework: z.enum(["iso_42001", "nist_ai_rmf", "eu_ai_act"]),
  controlRef: z.string().min(1).max(100),
  controlTitle: z.string().min(1).max(500),
  aiActArticle: z.string().max(100).optional(),
  implementationStatus: z
    .enum(["not_started", "in_progress", "implemented", "not_applicable"])
    .default("not_started"),
  evidence: z.array(z.record(z.string(), z.unknown())).max(20).optional(),
  notes: z.string().max(5000).optional(),
});

export const updateAiFrameworkMappingSchema =
  createAiFrameworkMappingSchema.partial();

export const aiFrameworkMappingQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  framework: z.enum(["iso_42001", "nist_ai_rmf", "eu_ai_act"]).optional(),
  implementationStatus: z
    .enum(["not_started", "in_progress", "implemented", "not_applicable"])
    .optional(),
});

// ─── Option lists shared with the pages ───────────────────
//
// [OP-540] The AI Act pages offered values their API rejected with 422:
// incident status "mitigating" (API: "mitigated"), corrective action type
// "decommission", penalty types "market_restriction" and "withdrawal_order",
// authority direction "outgoing"/"incoming" (API: "inbound"/"outbound"),
// GPAI model type "open_source" and the AI-system status list on the GPAI
// form. The pages now render exactly these lists, so a select can no longer
// offer a value the schema does not accept.

export const AI_INCIDENT_STATUSES = [
  "detected",
  "investigating",
  "mitigated",
  "resolved",
  "closed",
] as const;

export const AI_CORRECTIVE_ACTION_TYPES = [
  "corrective",
  "preventive",
  "recall",
  "withdrawal",
  "modification",
  "decommission",
] as const;

export const AI_CORRECTIVE_EFFECTIVENESS_RATINGS = [
  "effective",
  "partially_effective",
  "ineffective",
] as const;

export const AI_PENALTY_TYPES = [
  "fine",
  "warning",
  "market_restriction",
  "withdrawal_order",
  "ban",
  "corrective_order",
  "other",
] as const;

export const AI_AUTHORITY_DIRECTIONS = ["outgoing", "incoming"] as const;

export const AI_GPAI_MODEL_TYPES = [
  "general_purpose",
  "foundation",
  "fine_tuned",
  "open_source",
  "specialized",
] as const;

export const AI_GPAI_MODEL_STATUSES = [
  "draft",
  "registered",
  "active",
  "deprecated",
  "withdrawn",
] as const;

// ─── Authority Communication ───────────────────────────────

export const createAiAuthorityCommunicationSchema = z.object({
  authority_name: z.string().min(1).max(500),
  subject: z.string().min(1).max(1000),
  // [OP-540] The table, its default and the page all use outgoing/incoming;
  // the enum said inbound/outbound, so every form submission was rejected.
  direction: z.enum(AI_AUTHORITY_DIRECTIONS),
  communication_date: z.string().optional(),
  response_deadline: z.string().optional(),
  content: z.string().max(10000).optional(),
  ai_system_id: z.string().guid().optional(),
});

export const updateAiAuthorityCommunicationSchema =
  createAiAuthorityCommunicationSchema.partial().extend({
    status: z.enum(["open", "in_progress", "responded", "closed"]).optional(),
  });

// ─── Corrective Action ─────────────────────────────────────

export const createAiCorrectiveActionSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().max(5000).optional(),
  ai_system_id: z.string().guid().optional(),
  action_type: z.enum(AI_CORRECTIVE_ACTION_TYPES),
  priority: z.enum(["critical", "high", "medium", "low"]),
  due_date: z.string().optional(),
  is_recall: z.boolean().default(false),
  is_withdrawal: z.boolean().default(false),
});

export const updateAiCorrectiveActionSchema = createAiCorrectiveActionSchema
  .partial()
  .extend({
    non_conformity_description: z.string().max(5000).optional(),
    recall_reason: z.string().max(5000).optional(),
    assigned_to: z.string().guid().optional(),
    status: z
      .enum(["open", "in_progress", "completed", "verified", "closed"])
      .optional(),
    authority_notified: z.boolean().optional(),
    authority_notified_at: z.string().optional(),
    authority_reference: z.string().max(200).optional(),
    verification_notes: z.string().max(5000).optional(),
    // [OP-540] The column is a varchar holding the verdict the page offers
    // (effective / partially / ineffective); a 1–5 number never reached it.
    effectiveness_rating: z
      .enum(AI_CORRECTIVE_EFFECTIVENESS_RATINGS)
      .optional(),
  });

// ─── GPAI Model ────────────────────────────────────────────

export const createAiGpaiModelSchema = z.object({
  name: z.string().min(1).max(500),
  provider: z.string().min(1).max(500),
  model_type: z.enum(AI_GPAI_MODEL_TYPES).default("foundation"),
  is_systemic_risk: z.boolean().default(false),
  training_data_summary: z.string().max(10000).optional(),
  energy_consumption_kwh: z.number().min(0).optional(),
  version: z.string().max(50).default("1.0"),
});

export const updateAiGpaiModelSchema = createAiGpaiModelSchema
  .partial()
  .extend({
    systemic_risk_justification: z.string().max(5000).optional(),
    status: z.enum(AI_GPAI_MODEL_STATUSES).optional(),
    // [OP-540] Edited on the detail page, dropped until now (not in the schema).
    release_date: z.string().date().optional(),
    capabilities_summary: z.string().max(10000).optional(),
    limitations_summary: z.string().max(10000).optional(),
    intended_use: z.string().max(5000).optional(),
    computational_resources: z.string().max(5000).optional(),
    cybersecurity_measures: z.string().max(5000).optional(),
    eu_representative_name: z.string().max(500).optional(),
    eu_representative_contact: z.string().max(500).optional(),
    code_of_practice_adherence: z.boolean().optional(),
    code_of_practice_notes: z.string().max(5000).optional(),
  });

// ─── AI Incident ───────────────────────────────────────────

export const createAiIncidentSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().max(10000).optional(),
  ai_system_id: z.string().guid().optional(),
  severity: z.enum(["critical", "high", "medium", "low"]),
  is_serious: z.boolean().default(false),
});

export const updateAiIncidentSchema = createAiIncidentSchema.partial().extend({
  status: z.enum(AI_INCIDENT_STATUSES).optional(),
  // [OP-540] The detail page edits the detection time; the field was not in
  // the schema, so the value was dropped. An ISO timestamp with offset, not
  // in the future (five minutes of clock skew allowed).
  detected_at: z
    .string()
    .datetime({ offset: true })
    .refine(
      (v) => new Date(v).getTime() <= Date.now() + 5 * 60 * 1000,
      "detected_at must not be in the future",
    )
    .optional(),
  affected_persons_count: z.number().int().min(0).optional(),
  root_cause: z.string().max(5000).optional(),
  root_cause_category: z.string().max(200).optional(),
  remediation_actions: z.string().max(10000).optional(),
  preventive_measures: z.string().max(10000).optional(),
  lessons_learned: z.string().max(10000).optional(),
  harm_type: z.string().max(200).optional(),
  harm_description: z.string().max(5000).optional(),
  authority_notified_at: z.string().optional(),
  authority_reference: z.string().max(200).optional(),
});

// ─── Penalty ───────────────────────────────────────────────

export const createAiPenaltySchema = z.object({
  authority: z.string().min(1).max(500),
  penalty_type: z.enum(AI_PENALTY_TYPES),
  fine_amount: z.number().min(0).default(0),
  fine_currency: z.string().max(3).default("EUR"),
  article_reference: z.string().max(200).optional(),
  description: z.string().max(5000).optional(),
  ai_system_id: z.string().guid().optional(),
  appeal_status: z
    .enum(["none", "filed", "pending", "decided"])
    .default("none"),
});

// ─── Prohibited Screening ──────────────────────────────────

export const createAiProhibitedScreeningSchema = z.object({
  ai_system_id: z.string().guid(),
  social_scoring: z.boolean().default(false),
  real_time_biometric: z.boolean().default(false),
  emotion_recognition: z.boolean().default(false),
  predictive_policing: z.boolean().default(false),
  untargeted_scraping: z.boolean().default(false),
  subliminal_manipulation: z.boolean().default(false),
  exploiting_vulnerabilities: z.boolean().default(false),
  biometric_categorization: z.boolean().default(false),
});

// ─── Provider QMS ──────────────────────────────────────────

export const createAiProviderQmsSchema = z.object({
  ai_system_id: z.string().guid(),
  risk_management_procedure: z.boolean().default(false),
  data_governance_procedure: z.boolean().default(false),
  technical_documentation_procedure: z.boolean().default(false),
  record_keeping_procedure: z.boolean().default(false),
  transparency_procedure: z.boolean().default(false),
  human_oversight_procedure: z.boolean().default(false),
  accuracy_procedure: z.boolean().default(false),
  cybersecurity_procedure: z.boolean().default(false),
  conformity_procedure: z.boolean().default(false),
  post_market_procedure: z.boolean().default(false),
  overall_maturity: z.number().int().min(0).max(5).default(0),
  next_audit_date: z.string().optional(),
});
