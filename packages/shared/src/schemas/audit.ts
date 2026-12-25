import { z } from "zod";

// Sprint 8: Audit Management schemas

const auditTypeValues = [
  "internal",
  "external",
  "certification",
  "surveillance",
  "follow_up",
] as const;
const auditStatusValues = [
  "planned",
  "preparation",
  "fieldwork",
  "reporting",
  "review",
  "completed",
  "cancelled",
] as const;
// ISO 19011 § 3.4 / ISO/IEC 17021-1 § 9.4.8 — DAkkS/TÜV practice standard.
// positive                    — positive finding / commendation
// conforming                  — conforming (criterion met)
// opportunity_for_improvement — note / OFI (not binding)
// observation                 — finding / observation
// minor_nonconformity         — minor nonconformity (isolated single case)
// major_nonconformity         — major nonconformity (systemic failure)
// nonconforming               — [DEPRECATED] legacy, mapped to minor NC
// not_applicable              — N/A (criterion not applicable)
export const checklistResultValues = [
  "positive",
  "conforming",
  "opportunity_for_improvement",
  "observation",
  "minor_nonconformity",
  "major_nonconformity",
  "nonconforming",
  "not_applicable",
] as const;
export type ChecklistResultValue = (typeof checklistResultValues)[number];

export const auditMethodValues = [
  "interview",
  "document_review",
  "observation",
  "technical_test",
  "sampling",
  "walkthrough",
  "reperformance",
] as const;
export type AuditMethodValue = (typeof auditMethodValues)[number];

export const auditRiskRatingValues = [
  "low",
  "medium",
  "high",
  "critical",
] as const;
export type AuditRiskRatingValue = (typeof auditRiskRatingValues)[number];
const auditConclusionValues = [
  "conforming",
  "minor_nonconformity",
  "major_nonconformity",
  "not_applicable",
] as const;
const universeEntityTypeValues = [
  "process",
  "department",
  "it_system",
  "vendor",
  "custom",
] as const;
const checklistSourceTypeValues = [
  "auto_controls",
  "template",
  "custom",
] as const;

// ─── Audit Status Transitions ────────────────────────────────

export const VALID_AUDIT_STATUS_TRANSITIONS: Record<string, string[]> = {
  planned: ["preparation", "cancelled"],
  preparation: ["fieldwork", "planned", "cancelled"],
  fieldwork: ["reporting", "cancelled"],
  reporting: ["review", "cancelled"],
  review: ["completed", "reporting"],
  completed: [],
  cancelled: [],
};

export function isValidAuditTransition(from: string, to: string): boolean {
  return VALID_AUDIT_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

// ─── Audit Universe Entry ────────────────────────────────────

export const createAuditUniverseEntrySchema = z.object({
  name: z.string().min(1).max(500),
  entityType: z.enum(universeEntityTypeValues),
  entityId: z.string().guid().optional(),
  riskScore: z.number().int().min(0).max(100).optional(),
  lastAuditDate: z.string().optional(),
  auditCycleMonths: z.number().int().min(1).max(120).default(12),
  nextAuditDue: z.string().optional(),
  priority: z.number().int().min(1).max(10).optional(),
  notes: z.string().optional(),
});

export const updateAuditUniverseEntrySchema =
  createAuditUniverseEntrySchema.partial();

// ─── Audit Plan ──────────────────────────────────────────────

export const createAuditPlanSchema = z.object({
  name: z.string().min(1).max(500),
  year: z.number().int().min(2020).max(2100),
  description: z.string().optional(),
  totalPlannedDays: z.number().int().positive().optional(),
});

export const updateAuditPlanSchema = createAuditPlanSchema.partial();

// ─── Audit Plan Item ─────────────────────────────────────────

export const createAuditPlanItemSchema = z.object({
  auditPlanId: z.string().guid(),
  universeEntryId: z.string().guid().optional(),
  title: z.string().min(1).max(500),
  scopeDescription: z.string().optional(),
  plannedStart: z.string().optional(),
  plannedEnd: z.string().optional(),
  estimatedDays: z.number().int().positive().optional(),
  leadAuditorId: z.string().guid().optional(),
});

// ─── Audit ───────────────────────────────────────────────────

export const createAuditSchema = z.object({
  auditPlanItemId: z.string().guid().optional(),
  title: z.string().min(1).max(500),
  description: z.string().optional(),
  auditType: z.enum(auditTypeValues).default("internal"),
  scopeDescription: z.string().optional(),
  scopeProcesses: z.array(z.string()).optional(),
  scopeDepartments: z.array(z.string()).optional(),
  scopeFrameworks: z.array(z.string()).optional(),
  leadAuditorId: z.string().guid().optional(),
  auditorIds: z.array(z.string().guid()).optional(),
  auditeeId: z.string().guid().optional(),
  plannedStart: z.string().optional(),
  plannedEnd: z.string().optional(),
});

export const updateAuditSchema = createAuditSchema.partial();

export const auditStatusTransitionSchema = z.object({
  status: z.enum(auditStatusValues),
  conclusion: z.enum(auditConclusionValues).optional(),
});

// ─── Audit Checklist ─────────────────────────────────────────

export const createAuditChecklistSchema = z.object({
  auditId: z.string().guid(),
  name: z.string().min(1).max(500),
  sourceType: z.enum(checklistSourceTypeValues).optional(),
});

// ─── Checklist import from a framework (OP-498) ──────────────
// POST /api/v1/audit-mgmt/audits/[id]/checklists/import
//
// Exactly one way of choosing the entries:
//   * none of `sectionIds`, `entryIds`, `implementationGroup`: every
//     requirement (leaf entry) of the catalog;
//   * `sectionIds`: every requirement below the chosen sections;
//   * `entryIds`: the chosen requirements;
//   * `implementationGroup`: CIS Controls only — the safeguards flagged for
//     that implementation group.
// `language` decides which language the item texts are written in (the UI
// sends the user's interface language unless the user picks another one).
// `checklistId` adds to an existing checklist of the audit; without it the
// checklist previously imported from the same catalog is reused, or a new
// one is created. Entries the target checklist already holds are skipped.
/** Platform catalogs of audit methodology that every org may import from
 *  without activating them (also served by GET /audit-mgmt/templates). */
export const AUDIT_TEMPLATE_CATALOG_SOURCES = [
  "iia_standards_2024",
  "isae3402_soc2",
  "cobit_2019",
] as const;

export const CHECKLIST_IMPORT_LANGUAGES = ["de", "en"] as const;
export type ChecklistImportLanguage =
  (typeof CHECKLIST_IMPORT_LANGUAGES)[number];

export const importChecklistFromCatalogSchema = z
  .object({
    catalogId: z.string().guid(),
    language: z.enum(CHECKLIST_IMPORT_LANGUAGES),
    sectionIds: z.array(z.string().guid()).min(1).max(100).optional(),
    entryIds: z.array(z.string().guid()).min(1).max(100).optional(),
    implementationGroup: z.enum(["ig1", "ig2", "ig3"]).optional(),
    checklistId: z.string().guid().optional(),
    checklistName: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .refine(
    (v) =>
      [v.sectionIds, v.entryIds, v.implementationGroup].filter(
        (x) => x !== undefined,
      ).length <= 1,
    {
      message:
        "Choose the entries in one way only: sectionIds, entryIds or implementationGroup",
      path: ["entryIds"],
    },
  );
export type ImportChecklistFromCatalogInput = z.infer<
  typeof importChecklistFromCatalogSchema
>;

// ─── Checklist item created by hand (OP-498) ─────────────────
// POST /api/v1/audit-mgmt/audits/[id]/checklists/[checklistId]/items
export const createChecklistItemSchema = z
  .object({
    question: z.string().trim().min(1).max(4000),
    expectedEvidence: z.string().trim().max(4000).optional(),
    criterionReference: z.string().trim().max(200).optional(),
  })
  .strict();
export type CreateChecklistItemInput = z.infer<
  typeof createChecklistItemSchema
>;

// ─── Checklist Item Evaluation ───────────────────────────────
// ISO 19011 § 6.4.5/6.4.7 + ISO/IEC 17021-1 § 9.4.7: audit-proof audit
// working paper. Notes alone are not a working paper — hence we maintain
// criterion, method, interviewee, sample, risk rating, corrective action
// suggestion and deadline separately.

// ── Method entries (ISO 19011 § 6.4.5/6.4.7) ────────────────
// Each entry = one piece of evidence. Entries are stored as an array because
// the same evaluation often requires several pieces of evidence, each with
// its own details (interview WITH person A + document review OF policy X +
// sample FROM the ticket system). A flat method array (0291) was rejected by
// the user as superficial — ISO-compliant working papers need the
// method-specific detail fields directly on the evidence.

const baseMethodFields = {
  id: z.string().min(1), // client-side UUID, so that React keys stay stable
  // YYYY-MM-DD, optional — not every piece of evidence has a date
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  notes: z.string().max(4000).optional(),
};

export const methodEntryInterviewSchema = z.object({
  ...baseMethodFields,
  method: z.literal("interview"),
  interviewee: z.string().max(200).optional(),
  intervieweeRole: z.string().max(200).optional(),
});

export const methodEntryDocumentReviewSchema = z.object({
  ...baseMethodFields,
  method: z.literal("document_review"),
  documents: z
    .array(
      z.object({
        title: z.string().min(1).max(500),
        reference: z.string().max(200).optional(),
        version: z.string().max(50).optional(),
      }),
    )
    .max(50)
    .optional(),
});

export const methodEntryObservationSchema = z.object({
  ...baseMethodFields,
  method: z.literal("observation"),
  location: z.string().max(200).optional(),
  observedProcess: z.string().max(500).optional(),
});

export const methodEntryWalkthroughSchema = z.object({
  ...baseMethodFields,
  method: z.literal("walkthrough"),
  process: z.string().max(500).optional(),
  participants: z.string().max(500).optional(),
});

export const methodEntryTechnicalTestSchema = z.object({
  ...baseMethodFields,
  method: z.literal("technical_test"),
  system: z.string().max(200).optional(),
  testDescription: z.string().max(2000).optional(),
  testResult: z.string().max(2000).optional(),
});

export const methodEntrySamplingSchema = z.object({
  ...baseMethodFields,
  method: z.literal("sampling"),
  populationSize: z.number().int().nonnegative().optional(),
  sampleSize: z.number().int().nonnegative().optional(),
  sampleIds: z.array(z.string().max(200)).max(500).optional(),
  selectionMethod: z.string().max(200).optional(),
});

export const methodEntryReperformanceSchema = z.object({
  ...baseMethodFields,
  method: z.literal("reperformance"),
  activity: z.string().max(500).optional(),
  baseline: z.string().max(500).optional(),
});

export const methodEntrySchema = z.discriminatedUnion("method", [
  methodEntryInterviewSchema,
  methodEntryDocumentReviewSchema,
  methodEntryObservationSchema,
  methodEntryWalkthroughSchema,
  methodEntryTechnicalTestSchema,
  methodEntrySamplingSchema,
  methodEntryReperformanceSchema,
]);
// The `MethodEntry` type lives in `types/audit.ts` (interface union) — do
// not re-export it here, to avoid a barrel collision.
export type MethodEntryFromSchema = z.infer<typeof methodEntrySchema>;

// ── Checklist item evaluation ────────────────────────────────
export const evaluateChecklistItemSchema = z.object({
  result: z.enum(checklistResultValues),
  notes: z.string().optional(),
  evidenceIds: z.array(z.string().guid()).optional(),

  criterionReference: z.string().max(200).optional(),
  methodEntries: z.array(methodEntrySchema).max(20).optional(),

  riskRating: z.enum(auditRiskRatingValues).optional(),
  correctiveActionSuggestion: z.string().max(4000).optional(),
  // YYYY-MM-DD — the DB column is date, not timestamptz.
  remediationDeadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type EvaluateChecklistItemInput = z.infer<
  typeof evaluateChecklistItemSchema
>;
