import { z } from "zod";
// [ARCTOS-FULL-2026-08-31 · OP-001] The letter list already lives in
// `bpm-derived.ts`; a second list here would be exactly the duplicate source
// that STUFE2-E §1.2 describes as a class of defect for `severity`.
import { raciRoleValues } from "./bpm-derived";

// Sprint 3: BPMN Process Modeling schemas

const processNotationValues = ["bpmn", "value_chain", "epc"] as const;
const processStatusValues = [
  "draft",
  "in_review",
  "approved",
  "published",
  "archived",
] as const;
// Prozesslandkarte: value-chain band (management / core / support)
const processMapCategoryValues = ["management", "core", "support"] as const;

// ─── Process CRUD ────────────────────────────────────────────

export const createProcessSchema = z.object({
  name: z.string().min(3, "Name must be at least 3 characters").max(500),
  description: z.string().max(5000).optional().nullable(),
  level: z.number().int().min(1).max(10).default(1),
  parentProcessId: z.string().guid().optional().nullable(),
  processOwnerId: z.string().guid().optional().nullable(),
  reviewerId: z.string().guid().optional().nullable(),
  department: z.string().max(255).optional().nullable(),
  notation: z.enum(processNotationValues).default("bpmn"),
  isEssential: z.boolean().default(false),
  reviewDate: z.string().datetime().optional().nullable(),
  reviewCycleDays: z.number().int().min(1).max(730).optional().nullable(),
});

export const updateProcessSchema = z.object({
  name: z.string().min(3).max(500).optional(),
  description: z.string().max(5000).optional().nullable(),
  level: z.number().int().min(1).max(10).optional(),
  parentProcessId: z.string().guid().optional().nullable(),
  processOwnerId: z.string().guid().optional().nullable(),
  reviewerId: z.string().guid().optional().nullable(),
  department: z.string().max(255).optional().nullable(),
  isEssential: z.boolean().optional(),
  reviewDate: z.string().datetime().nullable().optional(),
  reviewCycleDays: z.number().int().min(1).max(730).nullable().optional(),
  // BPM Overhaul Phase 4 C2
  complianceProfile: z
    .enum([
      "standard",
      "gdpr_ropa",
      "iso_22301_bia",
      "nis2_critical",
      "iso_9001_quality",
      "dora_critical_ict",
    ])
    .optional(),
  isCriticalProcess: z.boolean().optional(),
  criticalityRationale: z.string().max(2000).nullable().optional(),
  defaultLineOfDefense: z
    .enum(["first", "second", "third", "oversight"])
    .nullable()
    .optional(),
  // Process map: null = no category (inherits the parent's band)
  mapCategory: z.enum(processMapCategoryValues).nullable().optional(),
  // Process map: manual order within the band (null = unsorted, ends up
  // after the sorted ones). Bulk re-sorting runs via
  // PUT /processes/map/reorder with reorderProcessMapSchema.
  mapSequence: z.number().int().min(0).max(1_000_000).nullable().optional(),
});

// ─── Prozesslandkarte: Reorder (PUT /processes/map/reorder) ──

export const reorderProcessMapSchema = z.object({
  // "unassigned" is a real band on the map (uncategorized root
  // processes) and stays sortable like the three value-chain bands.
  category: z.enum([...processMapCategoryValues, "unassigned"]),
  orderedIds: z
    .array(z.string().guid())
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "orderedIds must not contain duplicates",
    }),
});

// ─── Process Version ─────────────────────────────────────────

export const createVersionSchema = z.object({
  bpmnXml: z.string().min(50, "BPMN XML too short to be valid"),
  changeSummary: z.string().max(500).optional(),
});

// ─── Process Status Transition ───────────────────────────────

export const transitionProcessStatusSchema = z.object({
  status: z.enum(processStatusValues),
  comment: z.string().max(1000).optional(),
});

// ─── Approval Chain (B2 Release-Cycle) ───────────────────────

export const approvalStepTypeValues = [
  "review",
  "approval",
  "acknowledgment",
] as const;

const approvalStepInputSchema = z
  .object({
    stepType: z.enum(approvalStepTypeValues),
    assigneeUserId: z.string().guid().optional().nullable(),
    assigneeRole: z.string().max(80).optional().nullable(),
    dueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "dueDate must be YYYY-MM-DD")
      .optional()
      .nullable(),
  })
  .refine((s) => Boolean(s.assigneeUserId || s.assigneeRole), {
    message: "Either assigneeUserId or assigneeRole is required",
    path: ["assigneeUserId"],
  })
  // [OP-523] A review or approval gate is never assigned to the auditor
  // role: the third line approves nothing (canDecideApprovalStep).
  .refine(
    (s) => s.stepType === "acknowledgment" || s.assigneeRole !== "auditor",
    {
      message: "Review and approval steps cannot be assigned to the auditor",
      path: ["assigneeRole"],
    },
  );

export const createApprovalStepsSchema = z.object({
  versionNumber: z.number().int().min(1).optional(),
  // Explicit chain; when omitted the default chain is generated
  // (1 reviewer → 1 approver → acknowledgment list).
  steps: z.array(approvalStepInputSchema).min(1).max(100).optional(),
  // Users that must acknowledge the published version (default chain).
  acknowledgmentUserIds: z.array(z.string().guid()).max(100).optional(),
});

export const decideApprovalStepSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    comment: z.string().max(2000).optional(),
  })
  .refine(
    (d) =>
      d.decision !== "reject" ||
      (typeof d.comment === "string" && d.comment.trim().length > 0),
    {
      message: "A comment is required when rejecting",
      path: ["comment"],
    },
  );

export const acknowledgeProcessSchema = z.object({
  comment: z.string().max(1000).optional(),
});

// ─── Risk Linkage ────────────────────────────────────────────

export const linkProcessRiskSchema = z.object({
  riskId: z.string().guid(),
  riskContext: z.string().max(1000).optional(),
});

// ─── AI BPMN Generation ──────────────────────────────────────

export const generateBpmnSchema = z.object({
  name: z.string().min(3).max(200),
  description: z
    .string()
    .min(50, "Description must be at least 50 characters for good results")
    .max(2000),
  industry: z
    .enum([
      "manufacturing",
      "it_services",
      "financial_services",
      "healthcare",
      "generic",
    ])
    .default("generic"),
});

// ─── Process Step Update ─────────────────────────────────────

export const updateProcessStepSchema = z.object({
  responsibleRole: z.string().max(255).optional().nullable(),
  description: z.string().max(2000).optional().nullable(),
  // Call-Activity Drill-Down: linked child process (null = unlink)
  calledProcessId: z.string().guid().optional().nullable(),
});

// ─── Asset Linkage (Gap 1) ────────────────────────────────────

export const linkProcessAssetSchema = z.object({
  assetId: z.string().guid(),
});

// ─── Control Linkage (Gap 3) ──────────────────────────────────

export const linkProcessControlSchema = z.object({
  controlId: z.string().guid(),
  controlContext: z.string().max(1000).optional(),
});

// ─── Document Linkage (Gap 4) ─────────────────────────────────

export const linkProcessDocumentSchema = z.object({
  documentId: z.string().guid(),
  documentType: z
    .enum(["policy", "procedure", "guideline", "sop", "form"])
    .optional(),
  linkContext: z.string().max(1000).optional(),
});

// Sprint 3b: Process Governance schemas

// ─── Comment CRUD ─────────────────────────────────────────────

export const createCommentSchema = z.object({
  processId: z.string().guid(),
  entityType: z.enum(["process", "process_step"]).default("process"),
  entityId: z.string().guid(),
  content: z.string().min(1, "Comment cannot be empty").max(5000),
  parentCommentId: z.string().guid().optional(),
  mentionedUserIds: z.array(z.string().guid()).optional(),
});

export const updateCommentSchema = z.object({
  content: z.string().min(1, "Comment cannot be empty").max(5000),
  isResolved: z.boolean().optional(),
});

export const commentListQuerySchema = z.object({
  processId: z.string().guid(),
  entityType: z.enum(["process", "process_step"]).optional(),
  entityId: z.string().guid().optional(),
  isResolved: z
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
    .prefault("50"),
});

// ─── Review Schedule ──────────────────────────────────────────

export const createReviewScheduleSchema = z.object({
  processId: z.string().guid(),
  reviewIntervalMonths: z.number().int().min(1).max(60),
  nextReviewDate: z.string().min(1, "Next review date is required"),
  assignedReviewerId: z.string().guid().optional(),
  isActive: z.boolean().default(true),
});

// ─── Bulk Operations ──────────────────────────────────────────

export const bulkActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("change_status"),
    processIds: z.array(z.string().guid()).min(1).max(100),
    status: z.enum(processStatusValues),
    comment: z.string().max(1000).optional(),
  }),
  z.object({
    action: z.literal("assign_owner"),
    processIds: z.array(z.string().guid()).min(1).max(100),
    processOwnerId: z.string().guid(),
  }),
  z.object({
    action: z.literal("assign_reviewer"),
    processIds: z.array(z.string().guid()).min(1).max(100),
    reviewerId: z.string().guid(),
  }),
  z.object({
    action: z.literal("change_department"),
    processIds: z.array(z.string().guid()).min(1).max(100),
    department: z.string().max(255),
  }),
  z.object({
    action: z.literal("delete"),
    processIds: z.array(z.string().guid()).min(1).max(100),
  }),
]);

// ─── Version Compare ─────────────────────────────────────────

export const versionCompareQuerySchema = z.object({
  processId: z.string().guid(),
  versionA: z.string().transform(Number).pipe(z.number().int().min(1)),
  versionB: z.string().transform(Number).pipe(z.number().int().min(1)),
});

// ─── BPMN Validation Config ──────────────────────────────────

const validationRuleLevelValues = ["error", "warning", "disabled"] as const;

export const bpmnValidationConfigSchema = z.object({
  missingStartEvent: z.enum(validationRuleLevelValues).default("error"),
  missingEndEvent: z.enum(validationRuleLevelValues).default("error"),
  disconnectedElements: z.enum(validationRuleLevelValues).default("error"),
  gatewayMissingDefault: z.enum(validationRuleLevelValues).default("warning"),
});

// ─── GRC diagram data: maintenance UI ───────────────────────
//
// [ARCTOS-FULL-2026-08-31 · OP-001] Until now the ten tables from
// `docs/bpmn-engine/STUFE2-E-SCHEMA.md` §6.4 could be maintained **only via
// SQL** — measured: 0 rows in all ten, even in the seeded database. These
// schemas are the contract of the first four forms. The value lists are
// literally the CHECK conditions of migrations 0444, 0446, 0447 and 0449; a
// second, diverging list in the application would be exactly the class of
// defect that STUFE2-E §1.2 describes for `severity`.

export const laneCarrierKinds = ["lane", "pool"] as const;

/**
 * The carrier of a lane. Name, kind and order are deliberately NOT here:
 * they come from the BPMN XML and are maintained by the import (OP-002). What
 * a form sets is exactly what is not in the XML.
 */
export const updateProcessLaneSchema = z
  .object({
    orgUnitId: z.string().guid().nullable().optional(),
    customRoleId: z.string().guid().nullable().optional(),
    vendorId: z.string().guid().nullable().optional(),
    isExternal: z.boolean().optional(),
    // ISO 3166-1 alpha-2, upper case — `char(2)` in 0444.
    thirdCountry: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable()
      .optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field must be provided",
  })
  .refine((v) => !(v.thirdCountry != null && v.isExternal === false), {
    // A third country on a lane that is explicitly marked as internal is a
    // contradiction — and F5 would derive a trust boundary from it that the
    // form has just denied.
    message: "thirdCountry requires isExternal",
    path: ["thirdCountry"],
  });

export const sodSeverityValues = ["low", "medium", "high", "critical"] as const;

export const createSodRuleSchema = z.object({
  roleAId: z.string().guid(),
  // Pairing a role with itself is explicitly allowed: "the same role is
  // responsible for both tasks" is the violation an ICS auditor looks for
  // (STUFE2-A2-GRC.md §7.3). No `refine` against roleAId === roleBId.
  roleBId: z.string().guid(),
  severity: z.enum(sodSeverityValues).default("high"),
  rationale: z.string().max(4000).optional(),
  frameworkRef: z.string().max(80).optional(),
  isActive: z.boolean().default(true),
});

export const updateSodRuleSchema = z
  .object({
    severity: z.enum(sodSeverityValues).optional(),
    rationale: z.string().max(4000).nullable().optional(),
    frameworkRef: z.string().max(80).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field must be provided",
  });

/**
 * The RACI assignments of **one** step, replacing them completely.
 *
 * Replacing instead of additive, because otherwise removing an assignment
 * would have no user operation: "role X is no longer to be consulted here"
 * is a statement a form must be able to make.
 */
export const putStepRaciSchema = z.object({
  entries: z
    .array(
      z.object({
        roleId: z.string().guid(),
        raciRole: z.enum(raciRoleValues),
        note: z.string().max(1000).nullable().optional(),
      }),
    )
    .max(200),
});

export const biaCriticalityValues = [
  "very_high",
  "high",
  "medium",
  "low",
] as const;

/**
 * Continuity metrics of a step.
 *
 * Minutes, not hours (STUFE2-E §1.5): an RPO of 15 minutes cannot be
 * represented in hours, and §3.10 computes the breaking point as a minimum
 * over the steps. `workaroundMaxDurationMinutes` explicitly allows 0 — 0
 * means "the workaround does not hold" (§7.4) and is a statement, not a
 * missing value.
 */
export const putStepBiaSchema = z.object({
  criticality: z.enum(biaCriticalityValues),
  mtpdMinutes: z.number().int().min(0).nullable().optional(),
  rtoMinutes: z.number().int().min(0).nullable().optional(),
  rpoMinutes: z.number().int().min(0).nullable().optional(),
  workaround: z.string().max(4000).nullable().optional(),
  workaroundMaxDurationMinutes: z.number().int().min(0).nullable().optional(),
  biaAssessmentId: z.string().guid().nullable().optional(),
});
