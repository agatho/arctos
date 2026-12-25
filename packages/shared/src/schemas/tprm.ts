import { z } from "zod";

// Sprint 9: TPRM + Contract Management schemas

const vendorStatusValues = [
  "prospect",
  "onboarding",
  "active",
  "under_review",
  "suspended",
  "terminated",
] as const;
const vendorTierValues = [
  "critical",
  "important",
  "standard",
  "low_risk",
] as const;
const vendorCategoryValues = [
  "it_services",
  "cloud_provider",
  "consulting",
  "facility",
  "logistics",
  "raw_materials",
  "financial",
  "hr_services",
  "other",
] as const;
const contractStatusValues = [
  "draft",
  "negotiation",
  "pending_approval",
  "active",
  "renewal",
  "expired",
  "terminated",
  "archived",
] as const;
const contractTypeValues = [
  "master_agreement",
  "service_agreement",
  "nda",
  "dpa",
  "sla",
  "license",
  "maintenance",
  "consulting",
  "other",
] as const;
const obligationStatusValues = [
  "pending",
  "in_progress",
  "completed",
  "overdue",
] as const;
const obligationTypeValues = [
  "deliverable",
  "payment",
  "reporting",
  "compliance",
  "audit_right",
] as const;

// ─── Vendor Status Transitions ───────────────────────────────

export const VALID_VENDOR_TRANSITIONS: Record<string, string[]> = {
  prospect: ["onboarding", "terminated"],
  onboarding: ["active", "suspended", "terminated"],
  active: ["under_review", "suspended", "terminated"],
  under_review: ["active", "suspended", "terminated"],
  suspended: ["active", "under_review", "terminated"],
  terminated: [],
};

export const VALID_CONTRACT_TRANSITIONS: Record<string, string[]> = {
  draft: ["negotiation", "pending_approval", "archived"],
  negotiation: ["pending_approval", "draft", "archived"],
  pending_approval: ["active", "negotiation", "archived"],
  active: ["renewal", "terminated", "expired"],
  renewal: ["active", "terminated", "expired"],
  expired: ["renewal", "archived"],
  terminated: ["archived"],
  archived: [],
};

// ─── Vendor CRUD ─────────────────────────────────────────────

// #WAVE15-P2-05: country must be a *valid* ISO 3166-1 alpha-2 code,
// not just two letters — Cowork QA's failing example was "XX" which
// matches /^[A-Z]{2}$/ but is unassigned. Hard-code the canonical
// list (249 codes as of 2024-04 per ISO Online Browsing Platform);
// the standard updates at ~5-year cadence so a refresh is cheap.
// Uppercase coercion runs first so callers can send "de" or "De".
const ISO_3166_1_ALPHA2_CODES = new Set([
  "AD",
  "AE",
  "AF",
  "AG",
  "AI",
  "AL",
  "AM",
  "AO",
  "AQ",
  "AR",
  "AS",
  "AT",
  "AU",
  "AW",
  "AX",
  "AZ",
  "BA",
  "BB",
  "BD",
  "BE",
  "BF",
  "BG",
  "BH",
  "BI",
  "BJ",
  "BL",
  "BM",
  "BN",
  "BO",
  "BQ",
  "BR",
  "BS",
  "BT",
  "BV",
  "BW",
  "BY",
  "BZ",
  "CA",
  "CC",
  "CD",
  "CF",
  "CG",
  "CH",
  "CI",
  "CK",
  "CL",
  "CM",
  "CN",
  "CO",
  "CR",
  "CU",
  "CV",
  "CW",
  "CX",
  "CY",
  "CZ",
  "DE",
  "DJ",
  "DK",
  "DM",
  "DO",
  "DZ",
  "EC",
  "EE",
  "EG",
  "EH",
  "ER",
  "ES",
  "ET",
  "FI",
  "FJ",
  "FK",
  "FM",
  "FO",
  "FR",
  "GA",
  "GB",
  "GD",
  "GE",
  "GF",
  "GG",
  "GH",
  "GI",
  "GL",
  "GM",
  "GN",
  "GP",
  "GQ",
  "GR",
  "GS",
  "GT",
  "GU",
  "GW",
  "GY",
  "HK",
  "HM",
  "HN",
  "HR",
  "HT",
  "HU",
  "ID",
  "IE",
  "IL",
  "IM",
  "IN",
  "IO",
  "IQ",
  "IR",
  "IS",
  "IT",
  "JE",
  "JM",
  "JO",
  "JP",
  "KE",
  "KG",
  "KH",
  "KI",
  "KM",
  "KN",
  "KP",
  "KR",
  "KW",
  "KY",
  "KZ",
  "LA",
  "LB",
  "LC",
  "LI",
  "LK",
  "LR",
  "LS",
  "LT",
  "LU",
  "LV",
  "LY",
  "MA",
  "MC",
  "MD",
  "ME",
  "MF",
  "MG",
  "MH",
  "MK",
  "ML",
  "MM",
  "MN",
  "MO",
  "MP",
  "MQ",
  "MR",
  "MS",
  "MT",
  "MU",
  "MV",
  "MW",
  "MX",
  "MY",
  "MZ",
  "NA",
  "NC",
  "NE",
  "NF",
  "NG",
  "NI",
  "NL",
  "NO",
  "NP",
  "NR",
  "NU",
  "NZ",
  "OM",
  "PA",
  "PE",
  "PF",
  "PG",
  "PH",
  "PK",
  "PL",
  "PM",
  "PN",
  "PR",
  "PS",
  "PT",
  "PW",
  "PY",
  "QA",
  "RE",
  "RO",
  "RS",
  "RU",
  "RW",
  "SA",
  "SB",
  "SC",
  "SD",
  "SE",
  "SG",
  "SH",
  "SI",
  "SJ",
  "SK",
  "SL",
  "SM",
  "SN",
  "SO",
  "SR",
  "SS",
  "ST",
  "SV",
  "SX",
  "SY",
  "SZ",
  "TC",
  "TD",
  "TF",
  "TG",
  "TH",
  "TJ",
  "TK",
  "TL",
  "TM",
  "TN",
  "TO",
  "TR",
  "TT",
  "TV",
  "TW",
  "TZ",
  "UA",
  "UG",
  "UM",
  "US",
  "UY",
  "UZ",
  "VA",
  "VC",
  "VE",
  "VG",
  "VI",
  "VN",
  "VU",
  "WF",
  "WS",
  "YE",
  "YT",
  "ZA",
  "ZM",
  "ZW",
]);

const isoCountryAlpha2 = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(
    z.string().refine((val) => ISO_3166_1_ALPHA2_CODES.has(val), {
      message:
        "country must be a valid ISO 3166-1 alpha-2 code (e.g. DE, US, GB)",
    }),
  );

export const createVendorSchema = z.object({
  name: z.string().min(1).max(500),
  legalName: z.string().max(500).optional(),
  description: z.string().optional(),
  category: z.enum(vendorCategoryValues).default("other"),
  tier: z.enum(vendorTierValues).default("standard"),
  country: isoCountryAlpha2.optional(),
  address: z.string().optional(),
  website: z.string().max(500).optional(),
  taxId: z.string().max(100).optional(),
  isLksgRelevant: z.boolean().default(false),
  lksgTier: z.string().max(20).optional(),
  ownerId: z.string().guid().optional(),
});

export const updateVendorSchema = z.object({
  name: z.string().min(1).max(500).optional(),
  legalName: z.string().max(500).nullable().optional(),
  description: z.string().nullable().optional(),
  category: z.enum(vendorCategoryValues).optional(),
  tier: z.enum(vendorTierValues).optional(),
  country: isoCountryAlpha2.nullable().optional(),
  address: z.string().nullable().optional(),
  website: z.string().max(500).nullable().optional(),
  taxId: z.string().max(100).nullable().optional(),
  isLksgRelevant: z.boolean().optional(),
  lksgTier: z.string().max(20).nullable().optional(),
  ownerId: z.string().guid().nullable().optional(),
});

export const vendorStatusTransitionSchema = z.object({
  status: z.enum(vendorStatusValues),
});

// ─── Vendor Contact ──────────────────────────────────────────

export const createVendorContactSchema = z.object({
  name: z.string().min(1).max(255),
  email: z.string().email().optional(),
  phone: z.string().max(50).optional(),
  role: z.string().max(255).optional(),
  isPrimary: z.boolean().default(false),
});

export const updateVendorContactSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().max(50).nullable().optional(),
  role: z.string().max(255).nullable().optional(),
  isPrimary: z.boolean().optional(),
});

// ─── Vendor Risk Assessment ──────────────────────────────────

export const createVendorRiskAssessmentSchema = z.object({
  assessmentDate: z.string().min(1),
  inherentRiskScore: z.number().int().min(1).max(25),
  residualRiskScore: z.number().int().min(1).max(25),
  confidentialityScore: z.number().int().min(1).max(5).optional(),
  integrityScore: z.number().int().min(1).max(5).optional(),
  availabilityScore: z.number().int().min(1).max(5).optional(),
  complianceScore: z.number().int().min(1).max(5).optional(),
  financialScore: z.number().int().min(1).max(5).optional(),
  reputationScore: z.number().int().min(1).max(5).optional(),
  controlsApplied: z.array(z.record(z.string(), z.unknown())).optional(),
  riskTrend: z.enum(["improving", "stable", "deteriorating"]).optional(),
  notes: z.string().optional(),
});

// ─── Vendor Due Diligence ────────────────────────────────────

export const createDueDiligenceSchema = z.object({
  questionnaireVersion: z.string().max(50).optional(),
});

export const completeDueDiligenceSchema = z.object({
  responses: z.record(z.string(), z.unknown()),
  riskScore: z.number().int().min(0).max(100).optional(),
});

export const reviewDueDiligenceSchema = z.object({
  riskScore: z.number().int().min(0).max(100),
});

// ─── DD Questions ────────────────────────────────────────────

export const createDdQuestionSchema = z.object({
  category: z.string().min(1).max(100),
  questionText: z.string().min(1),
  answerType: z
    .enum(["text", "yes_no", "scale", "multi_choice", "file_upload"])
    .default("text"),
  riskWeighting: z.number().min(0).max(10).optional(),
  sortOrder: z.number().int().default(0),
});

export const updateDdQuestionSchema = z.object({
  category: z.string().min(1).max(100).optional(),
  questionText: z.string().min(1).optional(),
  answerType: z
    .enum(["text", "yes_no", "scale", "multi_choice", "file_upload"])
    .optional(),
  riskWeighting: z.number().min(0).max(10).optional(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});

// ─── Contract CRUD ───────────────────────────────────────────

// #WAVE14D-P1-02: contract `value` is a decimal-as-string (Postgres
// numeric → JSON-as-string idiom). Wave-14 QA accepted `value: -1000`
// because the field had no value validation. This regex enforces
// non-negative dotted-decimal — rejects "-1000", "abc", "1.234,56",
// accepts "0", "0.00", "1000", "1234.56".
const monetaryString = z
  .string()
  .regex(
    /^\d+(\.\d+)?$/,
    "Monetary value must be a non-negative decimal (e.g. '1000' or '1234.56'); use a dot as the decimal separator",
  );

// #WAVE16-P1-A: Wave-15 QA verified that the value/date validators
// shipped but didn't fire — the contract route uses the verbose
// canonical field names (`totalValue`, `effectiveDate`, `expirationDate`)
// while every reasonable caller (and the Wave-14 QA reproduction)
// sends the natural names: `value`, `startDate`, `endDate`. Zod's
// default-strip then dropped those keys, the refine never saw them,
// and `{value:-5000, startDate:"2027", endDate:"2026"}` slipped
// through as 201.
//
// `.preprocess` rewrites the natural names to the canonical names
// before the object-schema sees the payload. Same pattern as the
// DPIA + audit-activity aliases shipped in Wave 15. Also coerces
// numeric `value` to a string so JS clients can send `-5000` (number)
// and still trip the non-negative monetary-string regex.
const aliasContractInput = z.preprocess((value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }
  const v = value as Record<string, unknown>;
  const out: Record<string, unknown> = { ...v };
  if (typeof v.value !== "undefined" && typeof v.totalValue === "undefined") {
    out.totalValue = typeof v.value === "number" ? String(v.value) : v.value;
  }
  if (
    typeof v.startDate !== "undefined" &&
    typeof v.effectiveDate === "undefined"
  ) {
    out.effectiveDate = v.startDate;
  }
  if (
    typeof v.endDate !== "undefined" &&
    typeof v.expirationDate === "undefined"
  ) {
    out.expirationDate = v.endDate;
  }
  // #WAVE21-W22-C3: Wave-21 QA verified that POST /contracts {name:'X'}
  // still 422'd. Wave-19-P3-01 added the Warning header for legacy
  // names but the schema didn't accept `name` itself. Now mapped:
  // `name` → `title` so the deprecated alias actually works during
  // the v0.2 → v0.3 migration window. Caller-side warning is emitted
  // by apps/web/src/app/api/v1/contracts/route.ts.
  if (typeof v.name !== "undefined" && typeof v.title === "undefined") {
    out.title = v.name;
  }
  delete out.value;
  delete out.startDate;
  delete out.endDate;
  delete out.name;
  return out;
}, z.unknown());

// #WAVE14D-P1-03: refine that rejects expirationDate < effectiveDate
// when both are provided. Returned as a fieldError on expirationDate
// so the UI can highlight the right input.
const expirationAfterEffective = (data: {
  effectiveDate?: string | null;
  expirationDate?: string | null;
}) => {
  if (!data.effectiveDate || !data.expirationDate) return true;
  return (
    new Date(data.expirationDate).getTime() >=
    new Date(data.effectiveDate).getTime()
  );
};

export const createContractSchema = aliasContractInput.pipe(
  z
    .object({
      vendorId: z.string().guid().optional(),
      title: z.string().min(1).max(500),
      description: z.string().optional(),
      contractType: z.enum(contractTypeValues).default("service_agreement"),
      contractNumber: z.string().max(100).optional(),
      effectiveDate: z.string().optional(),
      expirationDate: z.string().optional(),
      noticePeriodDays: z.number().int().min(0).default(90),
      autoRenewal: z.boolean().default(false),
      renewalPeriodMonths: z.number().int().min(1).optional(),
      totalValue: monetaryString.optional(),
      currency: z.string().length(3).default("EUR"),
      annualValue: monetaryString.optional(),
      paymentTerms: z.string().max(255).optional(),
      documentId: z.string().guid().optional(),
      ownerId: z.string().guid().optional(),
      approverId: z.string().guid().optional(),
    })
    .refine(expirationAfterEffective, {
      message: "expirationDate must be on or after effectiveDate",
      path: ["expirationDate"],
    }),
);

export const updateContractSchema = aliasContractInput.pipe(
  z
    .object({
      vendorId: z.string().guid().nullable().optional(),
      title: z.string().min(1).max(500).optional(),
      description: z.string().nullable().optional(),
      contractType: z.enum(contractTypeValues).optional(),
      contractNumber: z.string().max(100).nullable().optional(),
      effectiveDate: z.string().nullable().optional(),
      expirationDate: z.string().nullable().optional(),
      noticePeriodDays: z.number().int().min(0).optional(),
      autoRenewal: z.boolean().optional(),
      renewalPeriodMonths: z.number().int().min(1).nullable().optional(),
      totalValue: monetaryString.nullable().optional(),
      currency: z.string().length(3).optional(),
      annualValue: monetaryString.nullable().optional(),
      paymentTerms: z.string().max(255).nullable().optional(),
      documentId: z.string().guid().nullable().optional(),
      ownerId: z.string().guid().nullable().optional(),
      approverId: z.string().guid().nullable().optional(),
    })
    .refine(expirationAfterEffective, {
      message: "expirationDate must be on or after effectiveDate",
      path: ["expirationDate"],
    }),
);

export const contractStatusTransitionSchema = z.object({
  status: z.enum(contractStatusValues),
});

// ─── Contract Obligation ─────────────────────────────────────

export const createObligationSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().optional(),
  obligationType: z.enum(obligationTypeValues),
  dueDate: z.string().optional(),
  recurring: z.boolean().default(false),
  recurringIntervalMonths: z.number().int().min(1).optional(),
  responsibleId: z.string().guid().optional(),
});

export const updateObligationSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  description: z.string().nullable().optional(),
  obligationType: z.enum(obligationTypeValues).optional(),
  dueDate: z.string().nullable().optional(),
  recurring: z.boolean().optional(),
  recurringIntervalMonths: z.number().int().min(1).nullable().optional(),
  responsibleId: z.string().guid().nullable().optional(),
});

export const obligationStatusTransitionSchema = z.object({
  status: z.enum(obligationStatusValues),
});

// ─── Contract Amendment ──────────────────────────────────────

export const createAmendmentSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().optional(),
  effectiveDate: z.string().optional(),
  documentId: z.string().guid().optional(),
});

// ─── Contract SLA ────────────────────────────────────────────

export const createSlaSchema = z.object({
  metricName: z.string().min(1).max(255),
  targetValue: z.string().min(1),
  unit: z.enum(["%", "hours", "minutes", "days", "count"]),
  measurementFrequency: z.enum(["monthly", "quarterly", "annually"]),
  penaltyClause: z.string().optional(),
});

export const updateSlaSchema = z.object({
  metricName: z.string().min(1).max(255).optional(),
  targetValue: z.string().min(1).optional(),
  unit: z.enum(["%", "hours", "minutes", "days", "count"]).optional(),
  measurementFrequency: z.enum(["monthly", "quarterly", "annually"]).optional(),
  penaltyClause: z.string().nullable().optional(),
});

// ─── SLA Measurement ─────────────────────────────────────────

export const createSlaMeasurementSchema = z.object({
  slaDefinitionId: z.string().guid(),
  periodStart: z.string().min(1),
  periodEnd: z.string().min(1),
  actualValue: z.number(),
  isBreach: z.boolean().default(false),
  evidence: z.string().max(5000).optional(),
  notes: z.string().optional(),
});

// ─── LkSG Assessment ─────────────────────────────────────────

export const createLksgAssessmentSchema = z.object({
  assessmentDate: z.string().min(1),
  lksgTier: z.enum(["direct_supplier", "indirect_supplier", "own_operations"]),
  riskAreas: z.array(z.record(z.string(), z.unknown())).optional(),
  mitigationPlans: z.array(z.record(z.string(), z.unknown())).optional(),
  overallRiskLevel: z.enum(["low", "medium", "high", "critical"]).optional(),
});

export const updateLksgAssessmentSchema = z.object({
  lksgTier: z
    .enum(["direct_supplier", "indirect_supplier", "own_operations"])
    .optional(),
  riskAreas: z.array(z.record(z.string(), z.unknown())).optional(),
  mitigationPlans: z.array(z.record(z.string(), z.unknown())).optional(),
  status: z.enum(["draft", "in_progress", "completed", "reviewed"]).optional(),
  overallRiskLevel: z.enum(["low", "medium", "high", "critical"]).optional(),
  nextReviewDate: z.string().optional(),
});

// ─── Vendor List Query ───────────────────────────────────────

export const vendorListQuerySchema = z.object({
  status: z.enum(vendorStatusValues).optional(),
  tier: z.enum(vendorTierValues).optional(),
  category: z.enum(vendorCategoryValues).optional(),
  search: z.string().max(200).optional(),
  isLksgRelevant: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  page: z
    .string()
    .transform(Number)
    .pipe(z.number().int().min(1))
    .prefault("1"),
  limit: z
    .string()
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .prefault("25"),
});

// ─── Contract List Query ─────────────────────────────────────

export const contractListQuerySchema = z.object({
  status: z.enum(contractStatusValues).optional(),
  contractType: z.enum(contractTypeValues).optional(),
  vendorId: z.string().guid().optional(),
  search: z.string().max(200).optional(),
  expiringWithinDays: z
    .string()
    .transform(Number)
    .pipe(z.number().int().min(1).max(365))
    .optional(),
  page: z
    .string()
    .transform(Number)
    .pipe(z.number().int().min(1))
    .prefault("1"),
  limit: z
    .string()
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .prefault("25"),
});

// Sprint 9b: Supplier Portal & Questionnaire Designer

// ─── Question Option / Conditional ───────────────────────────

export const questionOptionSchema = z.object({
  value: z.string().min(1),
  labelDe: z.string().min(1),
  labelEn: z.string().min(1),
  score: z.number().int().min(0).default(0),
});

export const conditionalSchema = z.object({
  questionId: z.string().guid(),
  operator: z.enum(["eq", "neq", "in", "contains"]),
  value: z.union([z.string(), z.array(z.string())]),
});

// ─── Questionnaire Template ──────────────────────────────────

export const createTemplateSchema = z.object({
  name: z.string().min(1).max(500),
  description: z.string().max(2000).optional(),
  targetTier: z
    .enum(["critical", "important", "standard", "low_risk"])
    .optional(),
  targetTopics: z.array(z.string()).optional(),
  estimatedMinutes: z.number().int().min(5).max(480).default(30),
});

export const updateTemplateSchema = createTemplateSchema.partial();

export const publishTemplateSchema = z.object({
  versionMessage: z.string().max(500).optional(),
});

// ─── Questionnaire Section ───────────────────────────────────

export const createSectionSchema = z.object({
  titleDe: z.string().min(1).max(500),
  titleEn: z.string().min(1).max(500),
  descriptionDe: z.string().max(2000).optional(),
  descriptionEn: z.string().max(2000).optional(),
  sortOrder: z.number().int().min(0),
  weight: z.number().min(0).max(100).default(1),
});

export const updateSectionSchema = createSectionSchema.partial();

// ─── Questionnaire Question ──────────────────────────────────

export const createQuestionSchema = z
  .object({
    questionType: z.enum([
      "single_choice",
      "multi_choice",
      "text",
      "yes_no",
      "number",
      "date",
      "file_upload",
    ]),
    questionDe: z.string().min(3).max(2000),
    questionEn: z.string().min(3).max(2000),
    helpTextDe: z.string().max(1000).optional(),
    helpTextEn: z.string().max(1000).optional(),
    options: z.array(questionOptionSchema).optional(),
    isRequired: z.boolean().default(true),
    isEvidenceRequired: z.boolean().default(false),
    conditionalOn: conditionalSchema.optional(),
    weight: z.number().min(0).max(100).default(1),
    maxScore: z.number().int().min(0).default(0),
    sortOrder: z.number().int().min(0),
  })
  .refine(
    (data) => {
      if (["single_choice", "multi_choice"].includes(data.questionType)) {
        return data.options && data.options.length >= 2;
      }
      return true;
    },
    { message: "Choice questions require at least 2 options" },
  );

export const updateQuestionSchema = z.object({
  questionType: z
    .enum([
      "single_choice",
      "multi_choice",
      "text",
      "yes_no",
      "number",
      "date",
      "file_upload",
    ])
    .optional(),
  questionDe: z.string().min(3).max(2000).optional(),
  questionEn: z.string().min(3).max(2000).optional(),
  helpTextDe: z.string().max(1000).optional(),
  helpTextEn: z.string().max(1000).optional(),
  options: z.array(questionOptionSchema).optional(),
  isRequired: z.boolean().optional(),
  isEvidenceRequired: z.boolean().optional(),
  conditionalOn: conditionalSchema.optional(),
  weight: z.number().min(0).max(100).optional(),
  maxScore: z.number().int().min(0).optional(),
  sortOrder: z.number().int().min(0).optional(),
});

// ─── DD Session / Invitation ─────────────────────────────────

export const inviteVendorSchema = z.object({
  templateId: z.string().guid(),
  supplierEmail: z.string().email(),
  supplierName: z.string().min(1).max(500),
  language: z.enum(["de", "en"]).default("de"),
  deadline: z.string().datetime(),
});

export const extendSessionSchema = z.object({
  newDeadline: z.string().datetime(),
  reason: z.string().max(500).optional(),
});

// ─── Portal (Supplier-facing) ────────────────────────────────

export const portalResponseSchema = z.object({
  questionId: z.string().guid(),
  answerText: z.string().max(5000).optional(),
  answerChoice: z.array(z.string()).optional(),
  answerNumber: z.number().optional(),
  answerDate: z.string().date().optional(),
  answerBoolean: z.boolean().optional(),
});

export const portalSaveResponsesSchema = z.object({
  responses: z.array(portalResponseSchema).min(1).max(200),
});

export const portalSubmitSchema = z.object({
  confirmComplete: z.literal(true, {
    error: "Must confirm completion",
  }),
});

/** MIME types a supplier may upload as due-diligence evidence. */
export const PORTAL_EVIDENCE_ALLOWED_MIMES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "image/png",
  "image/jpeg",
] as const;

/** Largest single evidence file (25 MB). */
export const PORTAL_EVIDENCE_MAX_FILE_SIZE = 25 * 1024 * 1024;

/** Largest total of all evidence files in one DD session (100 MB). */
export const PORTAL_EVIDENCE_SESSION_LIMIT = 100 * 1024 * 1024;

// [OP-475] Validates the metadata of a multipart upload (the route builds it
// from the uploaded File), not a JSON body — the file itself is the payload.
export const portalEvidenceUploadSchema = z.object({
  questionId: z.string().guid().optional(),
  fileName: z.string().min(1).max(500),
  fileType: z.enum(PORTAL_EVIDENCE_ALLOWED_MIMES),
  fileSize: z.number().int().min(1).max(PORTAL_EVIDENCE_MAX_FILE_SIZE),
});

// ─── Questionnaire template lifecycle (OP-475) ───────────────

/** Optional body of POST /questionnaire-templates/:id/duplicate. */
export const duplicateTemplateSchema = z.object({
  name: z.string().trim().min(1).max(500).optional(),
});

// ─── DD session review (OP-475) ──────────────────────────────

/** Optional body of POST /dd-sessions/:id/accept. */
export const acceptDdSessionSchema = z.object({
  comment: z.string().trim().max(2000).optional(),
});

/**
 * [OP-491] Body of POST /dd-sessions/:id/request-clarification. The message
 * goes to the supplier; `questionIds` names the questions it concerns (they
 * must belong to the session's questionnaire, which the route checks).
 * `deadline` optionally sets the new end of the reopened session; without it
 * the route keeps the current deadline or extends it to a minimum window.
 */
export const requestDdClarificationSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  questionIds: z.array(z.string().guid()).max(100).default([]),
  deadline: z.string().datetime().optional(),
});

/** Query of the DD results PDF exports: the language of the report. */
export const ddReportQuerySchema = z.object({
  lang: z.enum(["de", "en"]).optional(),
});
