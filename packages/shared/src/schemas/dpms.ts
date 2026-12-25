import { z } from "zod";

// Sprint 7: Data Protection Management System (DPMS) schemas

const ropaLegalBasisValues = [
  "consent",
  "contract",
  "legal_obligation",
  "vital_interest",
  "public_interest",
  "legitimate_interest",
] as const;
const ropaStatusValues = [
  "draft",
  "active",
  "under_review",
  "archived",
] as const;
const dpiaStatusValues = [
  "draft",
  "in_progress",
  "completed",
  "pending_dpo_review",
  "approved",
  "rejected",
] as const;
const dsrTypeValues = [
  "access",
  "erasure",
  "restriction",
  "portability",
  "objection",
] as const;
const dsrStatusValues = [
  "received",
  "verified",
  "processing",
  "response_sent",
  "closed",
  "rejected",
] as const;
const breachSeverityValues = ["low", "medium", "high", "critical"] as const;
const breachStatusValues = [
  "detected",
  "assessing",
  "notifying_dpa",
  "notifying_individuals",
  "remediation",
  "closed",
] as const;
const tiaLegalBasisValues = ["adequacy", "sccs", "bcrs", "derogation"] as const;
const tiaRiskRatingValues = ["low", "medium", "high"] as const;

// ──────────── ROPA ────────────

export const createRopaEntrySchema = z.object({
  title: z.string().min(1).max(500),
  purpose: z.string().min(1),
  legalBasis: z.enum(ropaLegalBasisValues),
  legalBasisDetail: z.string().optional(),
  controllerOrgId: z.string().guid().optional(),
  processorName: z.string().max(500).optional(),
  processingDescription: z.string().optional(),
  retentionPeriod: z.string().max(255).optional(),
  retentionJustification: z.string().optional(),
  technicalMeasures: z.string().optional(),
  organizationalMeasures: z.string().optional(),
  internationalTransfer: z.boolean().default(false),
  transferCountry: z.string().max(100).optional(),
  transferSafeguard: z.string().max(100).optional(),
  responsibleId: z.string().guid().optional(),
  nextReviewDate: z.string().optional(),
});

export const updateRopaEntrySchema = createRopaEntrySchema.partial();

export const ropaStatusTransitionSchema = z.object({
  status: z.enum(ropaStatusValues),
});

export const VALID_ROPA_STATUS_TRANSITIONS: Record<string, string[]> = {
  draft: ["active", "under_review"],
  active: ["under_review", "archived"],
  under_review: ["active", "archived"],
  archived: ["draft"],
};

export const createRopaDataCategorySchema = z.object({
  category: z.string().min(1).max(255),
});

export const createRopaDataSubjectSchema = z.object({
  subjectCategory: z.string().min(1).max(255),
});

export const createRopaRecipientSchema = z.object({
  recipientName: z.string().min(1).max(500),
  recipientType: z.string().max(100).optional(),
});

// ──────────── DPIA ────────────

export const thirdCountryTransferSchema = z.object({
  country: z.string().min(1),
  legalBasis: z.string().min(1),
  safeguards: z.string().min(1),
});

export const createDpiaSchema = z.object({
  title: z.string().min(1).max(500),
  processingDescription: z.string().optional(),
  legalBasis: z.enum(ropaLegalBasisValues).optional(),
  necessityAssessment: z.string().optional(),
  dpoConsultationRequired: z.boolean().default(false),
  // Art. 35 enhancement fields
  systematicDescription: z.string().optional(),
  dataCategories: z.array(z.string()).max(50).optional(),
  dataSubjectCategories: z.array(z.string()).max(50).optional(),
  recipients: z.array(z.string()).max(50).optional(),
  thirdCountryTransfers: z.array(thirdCountryTransferSchema).max(20).optional(),
  retentionPeriod: z.string().max(255).optional(),
  consultationResult: z.string().optional(),
  consultationDate: z.string().optional(),
  nextReviewDate: z.string().optional(),
  dpoOpinion: z.string().optional(),
  // [OP-525] Codes of the DPIA screening criteria (catalog
  // `arctos_dpia_criteria`) that the pre-screening found to apply.
  prescreenCriteria: z
    .array(z.string().regex(/^[A-Z0-9-]{1,50}$/))
    .max(50)
    .refine((codes) => new Set(codes).size === codes.length, {
      message: "Duplicate criterion",
    })
    .optional(),
});

// [OP-525] `.partial()` alone kept the `.default(false)` of
// dpoConsultationRequired, and Zod 4 applies defaults inside optional
// fields: every PUT that did not name the field reset it to false.
export const updateDpiaSchema = createDpiaSchema
  .extend({ dpoConsultationRequired: z.boolean().optional() })
  .partial();

export const dpiaStatusTransitionSchema = z.object({
  status: z.enum(dpiaStatusValues),
});

// [OP-523] A DPIA in progress leaves only for the DPO's review (Art. 35(2)
// GDPR: the controller seeks the DPO's advice). The former detour through
// `completed` let an assessment be finished without that review; migration
// 0530 moved every `completed` DPIA to `pending_dpo_review`, and the status
// is no longer reachable. The enum value stays for the history.
export const VALID_DPIA_STATUS_TRANSITIONS: Record<string, string[]> = {
  draft: ["in_progress"],
  in_progress: ["pending_dpo_review"],
  completed: [],
  pending_dpo_review: ["approved", "rejected"],
  approved: [],
  rejected: ["draft"],
};

// #WAVE17-P3-DPIA: canonical input field is now `description` —
// matches the rest of the codebase + the renamed DB column (migration
// 0323). The Wave-15 alias direction has flipped: the verbose
// `riskDescription` / `measureDescription` names are now the legacy
// input aliases, kept around so older API consumers don't break
// mid-flight. Drop them in a future major bump.
const aliasLegacyDescription = (
  legacy: "riskDescription" | "measureDescription",
) =>
  z.preprocess((value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const v = value as Record<string, unknown>;
      if (
        typeof v[legacy] === "string" &&
        typeof v.description === "undefined"
      ) {
        // Cast back to the open-record type so `delete` on the
        // dynamic legacy key compiles after the {description}-spread
        // narrows the inferred type.
        const out: Record<string, unknown> = {
          ...v,
          description: v[legacy],
        };
        delete out[legacy];
        return out;
      }
    }
    return value;
  }, z.unknown());

export const createDpiaRiskSchema = aliasLegacyDescription(
  "riskDescription",
).pipe(
  z.object({
    description: z.string().min(1),
    severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
    likelihood: z.enum(["low", "medium", "high", "critical"]).default("medium"),
    impact: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  }),
);

export const createDpiaMeasureSchema = aliasLegacyDescription(
  "measureDescription",
).pipe(
  z.object({
    description: z.string().min(1),
    riskId: z.string().guid().nullable().optional(),
    implementationTimeline: z.string().max(255).optional(),
    costOnetime: z.number().min(0).optional(),
    costAnnual: z.number().min(0).optional(),
    effortHours: z.number().min(0).optional(),
    costCurrency: z.string().max(3).optional(),
    costNote: z.string().optional(),
  }),
);

// ──────────── DSR ────────────

export const createDsrSchema = z.object({
  requestType: z.enum(dsrTypeValues),
  subjectName: z.string().min(1).max(255),
  subjectEmail: z.string().email().optional(),
  notes: z.string().optional(),
});

export const updateDsrSchema = z.object({
  subjectName: z.string().min(1).max(255).optional(),
  subjectEmail: z.string().email().optional(),
  notes: z.string().optional(),
  handlerId: z.string().guid().nullable().optional(),
});

export const dsrStatusTransitionSchema = z.object({
  status: z.enum(dsrStatusValues),
});

// [OP-523] A rejected request can be reopened (e.g. the identity is proven
// after all) or closed.
export const DSR_STATUS_TRANSITIONS: Record<string, string[]> = {
  received: ["verified", "rejected"],
  verified: ["processing"],
  processing: ["response_sent"],
  response_sent: ["closed"],
  rejected: ["received", "closed"],
  closed: [],
};

/**
 * [OP-523] Art. 12(4) GDPR: a controller that does not act on a request
 * informs the data subject of the reasons and of the right to lodge a
 * complaint with a supervisory authority. A rejection therefore needs a
 * written reason and a recorded notice to the data subject.
 */
export function dsrRejectionProblem(input: {
  rejectionReason?: string | null;
  subjectNotified?: boolean | null;
}): "dsr_rejection_reason_required" | "dsr_rejection_notice_required" | null {
  if (!input.rejectionReason || input.rejectionReason.trim() === "") {
    return "dsr_rejection_reason_required";
  }
  if (input.subjectNotified !== true) return "dsr_rejection_notice_required";
  return null;
}

export function isValidDsrTransition(from: string, to: string): boolean {
  return DSR_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

export const createDsrActivitySchema = z.object({
  activityType: z.enum([
    "identity_verification",
    "data_collection",
    "data_review",
    "response_draft",
    "response_sent",
    "extension_requested",
    "note",
    "other",
  ]),
  details: z.string().optional(),
});

// ──────────── Data Breach ────────────

export const createDataBreachSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().optional(),
  severity: z.enum(breachSeverityValues).default("medium"),
  detectedAt: z.string().datetime(),
  incidentId: z.string().guid().optional(),
  dataCategoriesAffected: z.array(z.string()).default([]),
  estimatedRecordsAffected: z.number().int().nonnegative().optional(),
  affectedCountries: z.array(z.string()).default([]),
  isDpaNotificationRequired: z.boolean().default(true),
  isIndividualNotificationRequired: z.boolean().default(false),
  containmentMeasures: z.string().optional(),
  dpoId: z.string().guid().optional(),
  assigneeId: z.string().guid().optional(),
});

export const updateDataBreachSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  description: z.string().optional(),
  severity: z.enum(breachSeverityValues).optional(),
  dataCategoriesAffected: z.array(z.string()).optional(),
  estimatedRecordsAffected: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .optional(),
  affectedCountries: z.array(z.string()).optional(),
  isDpaNotificationRequired: z.boolean().optional(),
  isIndividualNotificationRequired: z.boolean().optional(),
  containmentMeasures: z.string().optional(),
  remediationMeasures: z.string().optional(),
  lessonsLearned: z.string().optional(),
  dpoId: z.string().guid().nullable().optional(),
  assigneeId: z.string().guid().nullable().optional(),
});

export const breachStatusTransitionSchema = z.object({
  status: z.enum(breachStatusValues),
});

// [OP-523] assessing -> closed: the assessment found no notifiable breach
// (e.g. unlikely to result in a risk, Art. 33(1) GDPR). Allowed only with a
// written reason, see `breachClosureNeedsReason`.
export const BREACH_STATUS_TRANSITIONS: Record<string, string[]> = {
  detected: ["assessing"],
  assessing: ["notifying_dpa", "remediation", "closed"],
  notifying_dpa: ["notifying_individuals", "remediation"],
  notifying_individuals: ["remediation"],
  remediation: ["closed"],
  closed: [],
};

export function isValidBreachTransition(from: string, to: string): boolean {
  return BREACH_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * [OP-523] Art. 33(5) GDPR: every breach is documented, including the
 * facts and the reasoning. Closing a breach straight from the assessment,
 * without notification and remediation, needs that reasoning in writing.
 */
export function breachClosureNeedsReason(from: string, to: string): boolean {
  return from === "assessing" && to === "closed";
}

export const createDataBreachNotificationSchema = z.object({
  recipientType: z.enum([
    "dpa",
    "individual",
    "processor",
    "controller",
    "other",
  ]),
  recipientEmail: z.string().email().optional(),
});

// ──────────── TIA ────────────

export const createTiaSchema = z.object({
  title: z.string().min(1).max(500),
  transferCountry: z.string().min(1).max(100),
  legalBasis: z.enum(tiaLegalBasisValues),
  schremsIiAssessment: z.string().optional(),
  riskRating: z.enum(tiaRiskRatingValues).default("medium"),
  supportingDocuments: z.string().optional(),
  responsibleId: z.string().guid().optional(),
  assessmentDate: z.string().optional(),
  nextReviewDate: z.string().optional(),
});

export const updateTiaSchema = createTiaSchema.partial();
