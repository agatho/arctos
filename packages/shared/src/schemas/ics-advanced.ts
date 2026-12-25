import { z } from "zod";
import { controlAssertionValues } from "./control";

// Sprint 40: ICS Advanced — CCM, SOX, Deficiency, Control Library, 3LoD

// ─── CCM Connectors ─────────────────────────────────────────
// [OP-483] One connector type: an HTTPS endpoint that answers JSON
// (`@grc/shared/lib/ccm-collect`). The enum offered Azure AD, AWS
// CloudTrail, Jira, ServiceNow, Qualys and Nessus as well, for which no
// client existed — and nothing ran any connector at all. A vendor API that
// answers JSON over HTTPS (Jira, ServiceNow and most others do) is reached
// through this type. `threshold` is gone: no rule ever read it.
//
// The credential is write-only: sealed on write (sealSecret) and never
// returned; the API answers `hasCredential` instead.

export const CCM_RULE_OPERATORS = [
  "gte",
  "lte",
  "eq",
  "ne",
  "contains",
  "not_contains",
] as const;
export type CcmRuleOperator = (typeof CCM_RULE_OPERATORS)[number];

/** A header name a credential may travel in (RFC 9110 token). */
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$/;

const ccmConnectorConfigSchema = z
  .object({
    url: z
      .string()
      .max(2000)
      .url()
      .refine((u) => u.startsWith("https://"), "Only HTTPS URLs are allowed"),
    authHeaderName: z.string().regex(HEADER_NAME).optional(),
  })
  .strict();

const ccmRuleSchema = z
  .object({
    field: z.string().trim().min(1).max(200),
    operator: z.enum(CCM_RULE_OPERATORS),
    expectedValue: z.union([z.string().max(500), z.number(), z.boolean()]),
  })
  .strict();

export const createCcmConnectorSchema = z
  .object({
    name: z.string().trim().min(1).max(300),
    connectorType: z.literal("custom_api").default("custom_api"),
    config: ccmConnectorConfigSchema,
    credential: z.string().min(1).max(4000).optional(),
    targetControlIds: z.array(z.string().guid()).min(1).max(50),
    schedule: z.enum(["hourly", "daily", "weekly"]).default("daily"),
    evaluationRules: z.array(ccmRuleSchema).min(1).max(20),
  })
  .strict();

export const updateCcmConnectorSchema = z
  .object({
    name: z.string().trim().min(1).max(300),
    config: ccmConnectorConfigSchema,
    // "" removes the stored credential.
    credential: z.string().max(4000),
    targetControlIds: z.array(z.string().guid()).min(1).max(50),
    schedule: z.enum(["hourly", "daily", "weekly"]),
    evaluationRules: z.array(ccmRuleSchema).min(1).max(20),
    isActive: z.boolean(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

// ─── SOX Scope ──────────────────────────────────────────────
export const createSoxScopeSchema = z.object({
  fiscalYear: z.number().int().min(2020).max(2099),
  inScopeProcessIds: z.array(z.string().guid()).optional(),
  inScopeAccounts: z
    .array(
      z.object({
        name: z.string().min(1),
        significance: z.enum(["significant", "material"]),
        balance: z.number().optional(),
      }),
    )
    .optional(),
  inScopeLocationIds: z.array(z.string().guid()).optional(),
  inScopeItSystemIds: z.array(z.string().guid()).optional(),
  scopingCriteria: z.record(z.string(), z.unknown()).optional(),
});

export const updateSoxScopeSchema = createSoxScopeSchema.partial().extend({
  status: z.enum(["draft", "finalized", "approved"]).optional(),
});

// ─── SOX Walkthrough ────────────────────────────────────────
export const createSoxWalkthroughSchema = z.object({
  controlId: z.string().guid(),
  fiscalYear: z.number().int().min(2020).max(2099),
  narrative: z.string().min(1).max(10000),
  inputs: z.string().max(5000).optional(),
  procedures: z.string().max(10000).optional(),
  outputs: z.string().max(5000).optional(),
  evidenceDescription: z.string().max(5000).optional(),
  controlDesignEffective: z.boolean().optional(),
});

// [OP-407] SOX scope per fiscal year (one row per organisation and year).
const soxScopeList = z.array(z.string().trim().min(1).max(200)).max(100);
export const upsertSoxScopingSchema = z.object({
  fiscalYear: z.number().int().min(2020).max(2099),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  materialityThreshold: z
    .number()
    .nonnegative()
    .max(1e13)
    .nullable()
    .optional(),
  scopedAccounts: soxScopeList.optional(),
  scopedLocations: soxScopeList.optional(),
  scopedAssertions: z.array(z.enum(controlAssertionValues)).max(8).optional(),
});

export const soxScopingStatusSchema = z.object({
  fiscalYear: z.number().int().min(2020).max(2099),
  status: z.enum(["approved", "draft"]),
});
// ─── Control Deficiency ─────────────────────────────────────
export const createDeficiencySchema = z.object({
  controlId: z.string().guid(),
  findingId: z.string().guid().optional(),
  title: z.string().min(1).max(500),
  description: z.string().max(5000).optional(),
  classification: z.enum([
    "deficiency",
    "significant_deficiency",
    "material_weakness",
  ]),
  rootCauseMethod: z.enum(["five_why", "fishbone", "other"]).optional(),
  rootCause: z.string().max(10000).optional(),
  remediationPlan: z.string().max(10000).optional(),
  remediationResponsible: z.string().guid().optional(),
  remediationDeadline: z.string().date().optional(),
});

export const updateDeficiencyStatusSchema = z.object({
  remediationStatus: z.enum([
    "open",
    "in_progress",
    "remediated",
    "retesting",
    "closed",
    "accepted",
  ]),
  retestDate: z.string().date().optional(),
  retestResult: z.enum(["pass", "fail"]).optional(),
});

// ─── Control Library ────────────────────────────────────────
export const adoptControlsSchema = z.object({
  libraryEntryIds: z.array(z.string().guid()).min(1).max(100),
});

// ─── SOX Sample Size ────────────────────────────────────────
export function computeSoxSampleSize(controlFrequency: string): number {
  const SAMPLE_MAP: Record<string, number> = {
    annual: 1,
    quarterly: 2,
    monthly: 3,
    weekly: 5,
    daily: 25,
    continuous: 25,
    multiple_daily: 40,
  };
  return SAMPLE_MAP[controlFrequency] ?? 25;
}

// ─── CCM Evaluation ─────────────────────────────────────────
export interface EvaluationRule {
  field: string;
  operator: "gte" | "lte" | "eq" | "ne" | "contains" | "not_contains";
  expectedValue: unknown;
  threshold?: number;
}

export interface CCMConnectorInterface {
  type: string;
  connect(config: Record<string, unknown>): Promise<void>;
  collectEvidence(controlIds: string[]): Promise<CCMEvidenceResult[]>;
  evaluate(
    evidence: Record<string, unknown>,
    rules: EvaluationRule[],
  ): EvaluationResult;
}

export interface CCMEvidenceResult {
  controlId: string;
  rawData: Record<string, unknown>;
  evaluationResult: "pass" | "fail" | "degraded" | "error";
  evaluationDetail: string;
  score: number;
}

export interface EvaluationResult {
  result: "pass" | "fail" | "degraded" | "error";
  detail: string;
  score: number;
  ruleResults: Array<{ field: string; passed: boolean; actual: unknown }>;
}

// ─── Deficiency State Machine ───────────────────────────────
export const DEFICIENCY_TRANSITIONS: Record<string, string[]> = {
  open: ["in_progress"],
  in_progress: ["remediated", "accepted"],
  remediated: ["retesting"],
  retesting: ["closed", "in_progress"],
  accepted: [],
  closed: [],
};

export function isValidDeficiencyTransition(
  currentStatus: string,
  newStatus: string,
): boolean {
  return DEFICIENCY_TRANSITIONS[currentStatus]?.includes(newStatus) ?? false;
}
