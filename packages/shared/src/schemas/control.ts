import { z } from "zod";

// Sprint 4: Internal Control System (ICS) schemas

const controlTypeValues = ["preventive", "detective", "corrective"] as const;
const controlFreqValues = [
  "event_driven",
  "continuous",
  "daily",
  "weekly",
  "monthly",
  "quarterly",
  "annually",
  "ad_hoc",
] as const;
const automationLevelValues = [
  "manual",
  "semi_automated",
  "fully_automated",
] as const;
const controlStatusValues = [
  "designed",
  "implemented",
  "effective",
  "ineffective",
  "retired",
] as const;
export const controlAssertionValues = [
  "completeness",
  "accuracy",
  "obligations_and_rights",
  "fraud_prevention",
  "existence",
  "valuation",
  "presentation",
  "safeguarding_of_assets",
] as const;
const testTypeValues = [
  "design_effectiveness",
  "operating_effectiveness",
] as const;
const testResultValues = [
  "effective",
  "ineffective",
  "partially_effective",
  "not_tested",
] as const;
// ISO 19011 § 3.4 — ISO-konforme Werte plus Legacy-Synonyme (Arctos pre-0293).
export const findingSeverityValues = [
  "positive",
  "conforming",
  "opportunity_for_improvement",
  "minor_nonconformity",
  "major_nonconformity",
  "observation",
  "recommendation",
  "improvement_requirement",
  "insignificant_nonconformity",
  "significant_nonconformity",
] as const;
export type FindingSeverityValue = (typeof findingSeverityValues)[number];

// Map from legacy → ISO — the UI shows the ISO label, old data stays readable.
export function normalizeFindingSeverity(
  v: string | null | undefined,
): FindingSeverityValue | null {
  switch (v) {
    case "significant_nonconformity":
      return "major_nonconformity";
    case "insignificant_nonconformity":
      return "minor_nonconformity";
    case "improvement_requirement":
      return "opportunity_for_improvement";
    case null:
    case undefined:
      return null;
    default:
      return v as FindingSeverityValue;
  }
}

// Map checklist item result → finding severity (ISO-compliant).
// Enables the auto-prefill on "Create finding" from an NC evaluation.
export function checklistResultToFindingSeverity(
  r: string | null | undefined,
): FindingSeverityValue | null {
  switch (r) {
    case "major_nonconformity":
      return "major_nonconformity";
    case "minor_nonconformity":
      return "minor_nonconformity";
    case "nonconforming":
      // Legacy from pre-0290 items — map to minor (conservative).
      return "minor_nonconformity";
    case "opportunity_for_improvement":
      return "opportunity_for_improvement";
    case "observation":
      return "observation";
    default:
      return null;
  }
}
// #WAVE19-P1-01: exported (was private const) so the [id]/route.ts
// updateFindingSchema can re-use the canonical enum instead of
// duplicating a stale subset. Wave-18 QA hit a 422 because the
// PUT-side enum still listed only the legacy 5 severities.
export const findingStatusValues = [
  "identified",
  "in_remediation",
  "remediated",
  "verified",
  "accepted",
  "closed",
] as const;
export type FindingStatusValue = (typeof findingStatusValues)[number];
export const findingSourceValues = [
  "control_test",
  "audit",
  "incident",
  "self_assessment",
  "external",
] as const;
export type FindingSourceValue = (typeof findingSourceValues)[number];
const evidenceCategoryValues = [
  "screenshot",
  "document",
  "log_export",
  "email",
  "certificate",
  "report",
  "photo",
  "config_export",
  "other",
] as const;

// ─── Status Transition Maps ──────────────────────────────────

export const VALID_CONTROL_TRANSITIONS: Record<string, string[]> = {
  designed: ["implemented", "retired"],
  implemented: ["effective", "ineffective", "retired"],
  effective: ["ineffective", "retired"],
  ineffective: ["implemented", "retired"],
  retired: [],
};

export const VALID_FINDING_TRANSITIONS: Record<string, string[]> = {
  identified: ["in_remediation", "accepted", "closed"],
  in_remediation: ["remediated", "identified"],
  remediated: ["verified", "in_remediation"],
  verified: ["closed", "in_remediation"],
  accepted: ["closed", "in_remediation"],
  closed: [],
};

export const VALID_DOCUMENT_TRANSITIONS: Record<string, string[]> = {
  draft: ["in_review", "archived"],
  in_review: ["approved", "draft"],
  approved: ["published", "draft"],
  published: ["archived", "expired"],
  archived: ["draft"],
  expired: ["draft", "archived"],
};

// ─── Control CRUD ────────────────────────────────────────────

export const createControlSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().optional(),
  controlType: z.enum(controlTypeValues),
  frequency: z.enum(controlFreqValues).default("event_driven"),
  automationLevel: z.enum(automationLevelValues).default("manual"),
  assertions: z.array(z.enum(controlAssertionValues)).default([]),
  ownerId: z.string().guid().optional(),
  department: z.string().max(255).optional(),
  objective: z.string().optional(),
  testInstructions: z.string().optional(),
  reviewDate: z.string().optional(),
  // Cost tracking
  costOnetime: z.number().nonnegative().optional(),
  costAnnual: z.number().nonnegative().optional(),
  effortHours: z.number().nonnegative().optional(),
  budgetId: z.string().guid().optional(),
  costNote: z.string().optional(),
});

export const updateControlSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  description: z.string().optional(),
  controlType: z.enum(controlTypeValues).optional(),
  frequency: z.enum(controlFreqValues).optional(),
  automationLevel: z.enum(automationLevelValues).optional(),
  assertions: z.array(z.enum(controlAssertionValues)).optional(),
  ownerId: z.string().guid().nullable().optional(),
  department: z.string().max(255).optional(),
  objective: z.string().optional(),
  testInstructions: z.string().optional(),
  reviewDate: z.string().nullable().optional(),
  // Cost tracking
  costOnetime: z.number().nonnegative().nullable().optional(),
  costAnnual: z.number().nonnegative().nullable().optional(),
  effortHours: z.number().nonnegative().nullable().optional(),
  budgetId: z.string().guid().nullable().optional(),
  costNote: z.string().nullable().optional(),
});

export const controlStatusTransitionSchema = z.object({
  status: z.enum(controlStatusValues),
});

// ─── Campaign ────────────────────────────────────────────────

export const createCampaignSchema = z
  .object({
    name: z.string().min(1).max(500),
    description: z.string().optional(),
    periodStart: z.string().min(1),
    periodEnd: z.string().min(1),
    responsibleId: z.string().guid().optional(),
  })
  .refine((data) => data.periodEnd >= data.periodStart, {
    message: "periodEnd must be >= periodStart",
    path: ["periodEnd"],
  });

// ─── Control Test ────────────────────────────────────────────

export const executeTestSchema = z.object({
  controlId: z.string().guid(),
  campaignId: z.string().guid().optional(),
  testType: z.enum(testTypeValues),
  todResult: z.enum(testResultValues).optional(),
  toeResult: z.enum(testResultValues).optional(),
  testDate: z.string().optional(),
  sampleSize: z.number().int().positive().optional(),
  sampleDescription: z.string().optional(),
  conclusion: z.string().optional(),
});

// ─── Finding ─────────────────────────────────────────────────

export const createFindingSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().optional(),
  severity: z.enum(findingSeverityValues),
  source: z.enum(findingSourceValues).default("control_test"),
  controlId: z.string().guid().optional(),
  controlTestId: z.string().guid().optional(),
  riskId: z.string().guid().optional(),
  auditId: z.string().guid().optional(),
  ownerId: z.string().guid().optional(),
  remediationPlan: z.string().optional(),
  remediationDueDate: z.string().optional(),
});

export const findingStatusTransitionSchema = z.object({
  status: z.enum(findingStatusValues),
});

// #WAVE19-P1-01: PUT/PATCH-side update schema. Lives next to
// createFindingSchema so future enum additions automatically flow
// into the update path — Wave-18 QA hit a 422 because the previous
// inline schema in [id]/route.ts hadn't been updated when the
// canonical enum gained the ISO-19011 values
// (major_nonconformity, minor_nonconformity, etc.). Includes auditId
// (was missing) so callers can backfill the cross-module link after
// the fact. Status transitions still go through /findings/[id]/status
// — this schema deliberately omits `status` to keep the state-machine
// path authoritative.
export const updateFindingSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  description: z.string().nullable().optional(),
  severity: z.enum(findingSeverityValues).optional(),
  source: z.enum(findingSourceValues).optional(),
  controlId: z.string().guid().nullable().optional(),
  controlTestId: z.string().guid().nullable().optional(),
  riskId: z.string().guid().nullable().optional(),
  auditId: z.string().guid().nullable().optional(),
  ownerId: z.string().guid().nullable().optional(),
  remediationPlan: z.string().nullable().optional(),
  remediationDueDate: z.string().nullable().optional(),
});

// ─── Evidence ────────────────────────────────────────────────

// [OP-495] The objects evidence can be attached to. The route checks that
// the object exists in the caller's organisation; the column itself is
// polymorphic and has no foreign key.
export const EVIDENCE_ENTITY_TYPES = [
  "control",
  "control_test",
  "finding",
] as const;
export type EvidenceEntityType = (typeof EVIDENCE_ENTITY_TYPES)[number];

/** Largest evidence file (50 MB, the same limit as DMS uploads). */
export const EVIDENCE_MAX_FILE_SIZE = 50 * 1024 * 1024;

/** MIME types accepted as evidence files. */
export const EVIDENCE_ALLOWED_MIMES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "image/png",
  "image/jpeg",
  "text/plain",
  "text/csv",
  "application/json",
  "application/xml",
  "text/xml",
  "message/rfc822",
] as const;
type EvidenceMime = (typeof EVIDENCE_ALLOWED_MIMES)[number];

// Browsers send no type (or a generic one) for log, config and mail
// exports; for these the allow-listed extension decides.
const EVIDENCE_MIME_BY_EXTENSION: Record<string, EvidenceMime> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx":
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".txt": "text/plain",
  ".log": "text/plain",
  ".conf": "text/plain",
  ".cfg": "text/plain",
  ".ini": "text/plain",
  ".yaml": "text/plain",
  ".yml": "text/plain",
  ".csv": "text/csv",
  ".json": "application/json",
  ".xml": "application/xml",
  ".eml": "message/rfc822",
};

/**
 * The MIME type an evidence upload is validated as: the declared type when
 * the browser sent a specific one, otherwise the type of an allow-listed
 * extension. Returns the declared value unchanged when neither applies, so
 * the schema rejects it.
 */
export function evidenceMimeFor(fileName: string, declared: string): string {
  if (declared !== "" && declared !== "application/octet-stream") {
    return declared;
  }
  const dot = fileName.lastIndexOf(".");
  const ext = dot >= 0 ? fileName.slice(dot).toLowerCase() : "";
  return EVIDENCE_MIME_BY_EXTENSION[ext] ?? declared;
}

const evidenceEntityFields = {
  entityType: z.enum(EVIDENCE_ENTITY_TYPES),
  entityId: z.string().guid(),
  category: z.enum(evidenceCategoryValues).default("other"),
  description: z.string().max(5000).optional(),
};

// Reference evidence (JSON body): `filePath` names where the evidence is kept
// (a URL, a ticket, a path in another system); no file is stored.
export const createEvidenceSchema = z.object({
  ...evidenceEntityFields,
  fileName: z.string().trim().min(1).max(500),
  filePath: z.string().trim().min(1).max(1000),
  fileSize: z.number().int().positive().optional(),
  mimeType: z.string().max(255).optional(),
});

// [OP-495] Metadata of a multipart evidence upload. The route builds it from
// the form fields and the uploaded File; the file itself is the payload.
export const evidenceUploadSchema = z.object({
  ...evidenceEntityFields,
  fileName: z.string().min(1).max(500),
  fileType: z.enum(EVIDENCE_ALLOWED_MIMES),
  fileSize: z.number().int().min(1).max(EVIDENCE_MAX_FILE_SIZE),
});

// Sprint 4: Document Management System (DMS) schemas

const documentCategoryValues = [
  "policy",
  "procedure",
  "guideline",
  "template",
  "record",
  "tom",
  "dpa",
  "bcp",
  "soa",
  "other",
] as const;
const documentStatusValues = [
  "draft",
  "in_review",
  "approved",
  "published",
  "archived",
  "expired",
] as const;

// ─── Document CRUD ───────────────────────────────────────────

export const createDocumentSchema = z.object({
  title: z.string().min(1).max(500),
  content: z.string().optional(),
  category: z.enum(documentCategoryValues).default("other"),
  requiresAcknowledgment: z.boolean().default(false),
  tags: z.array(z.string()).default([]),
  ownerId: z.string().guid().optional(),
  reviewerId: z.string().guid().optional(),
  approverId: z.string().guid().optional(),
  expiresAt: z.string().datetime().optional(),
  reviewDate: z.string().datetime().optional(),
});

export const updateDocumentSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  content: z.string().optional(),
  category: z.enum(documentCategoryValues).optional(),
  requiresAcknowledgment: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  ownerId: z.string().guid().nullable().optional(),
  reviewerId: z.string().guid().nullable().optional(),
  approverId: z.string().guid().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  reviewDate: z.string().datetime().nullable().optional(),
  // D3: retention assignment + legal hold
  retentionPolicyId: z.string().guid().nullable().optional(),
  legalHold: z.boolean().optional(),
});

export const documentStatusTransitionSchema = z.object({
  status: z.enum(documentStatusValues),
});

// ─── Document Versioning (D1) ────────────────────────────────

// GET /documents/[id]/versions/at?date=ISO — accepts full ISO datetimes
// (with or without offset) and plain dates ("2026-01-31").
export const documentVersionAtQuerySchema = z.object({
  date: z
    .string()
    .min(1)
    .refine((v) => !Number.isNaN(Date.parse(v)), {
      message: "date must be a valid ISO 8601 date or datetime",
    }),
});

export const restoreDocumentVersionSchema = z.object({
  changeSummary: z.string().max(1000).optional(),
});

// ─── Document Approval Steps (D2) ────────────────────────────

export const createDocumentApprovalStepsSchema = z.object({
  steps: z
    .array(
      z.object({
        stepOrder: z.number().int().min(1),
        stepType: z.enum(["review", "approval"]).default("review"),
        assigneeUserId: z.string().guid(),
      }),
    )
    .min(1)
    .max(20),
});

export const decideDocumentApprovalStepSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  comment: z.string().max(2000).optional(),
});

// ─── Retention Policies (D3) ─────────────────────────────────

const retentionBasisValues = ["created", "published", "expired"] as const;

export const createRetentionPolicySchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(2000).optional(),
  retentionYears: z.number().int().min(1).max(100),
  basis: z.enum(retentionBasisValues).default("created"),
});

export const updateRetentionPolicySchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().max(2000).nullable().optional(),
  retentionYears: z.number().int().min(1).max(100).optional(),
  basis: z.enum(retentionBasisValues).optional(),
});

// ─── GDPR Erasure (D3) ───────────────────────────────────────

export const eraseDocumentSchema = z.object({
  // Mandatory justification — lands in the audit log before deletion.
  reason: z.string().min(10).max(2000),
});

// ─── Document Entity Link ────────────────────────────────────

export const createDocumentEntityLinkSchema = z.object({
  documentId: z.string().guid(),
  entityType: z.string().min(1).max(100),
  entityId: z.string().guid(),
  linkDescription: z.string().optional(),
});
