import { z } from "zod";
import type { ModuleKey } from "../modules";
import { USER_ROLES } from "../types/platform";
import { checkWebhookUrl } from "../url-safety";

// [OP-470] Platform administration workflows: approval workflows and
// requests, review cycles, content requests, live data links, data-quality
// rules, messaging integrations and reminder rules.
//
// Tables (all with org_id + RLS): approval_workflow / approval_request /
// approval_decision (0079), review_cycle / review_decision, content_request,
// reminder_rule, messaging_integration (0082), data_link,
// data_validation_rule (0081, run state 0506).

// ─── Entity registry ──────────────────────────────────────────────────
//
// Every feature here points at "some record of some module". The registry is
// the ONLY place where an entity type becomes a table and a field becomes a
// column: routes and the worker build SQL identifiers from these constants,
// never from request input. A type or field that is not listed here cannot
// be addressed at all.

type WorkflowFieldKind = "text" | "enum" | "number" | "date" | "uuid";

interface WorkflowEntityDefinition {
  /** Physical table. */
  table: string;
  /** Column shown as the record's name. */
  labelColumn: string;
  /** Licensable module the records belong to; null = platform. */
  module: ModuleKey | null;
  /** User column that receives reminders; null = no natural recipient. */
  ownerColumn: string | null;
  /** Values of `status` that mark a record as finished (no reminders). */
  inactiveStatuses: readonly string[];
  /** Addressable fields (column name → kind). */
  fields: Readonly<Record<string, WorkflowFieldKind>>;
}

export const WORKFLOW_ENTITY_TYPES = [
  "risk",
  "control",
  "finding",
  "document",
  "process",
  "asset",
  "vendor",
  "contract",
  "task",
] as const;
export type WorkflowEntityType = (typeof WORKFLOW_ENTITY_TYPES)[number];

const AUDIT_DATES = {
  created_at: "date",
  updated_at: "date",
} as const satisfies Record<string, WorkflowFieldKind>;

export const WORKFLOW_ENTITIES: Readonly<
  Record<WorkflowEntityType, WorkflowEntityDefinition>
> = {
  risk: {
    table: "risk",
    labelColumn: "title",
    module: "erm",
    ownerColumn: "owner_id",
    inactiveStatuses: ["closed"],
    fields: {
      title: "text",
      description: "text",
      department: "text",
      status: "enum",
      owner_id: "uuid",
      inherent_likelihood: "number",
      inherent_impact: "number",
      residual_likelihood: "number",
      residual_impact: "number",
      risk_score_inherent: "number",
      risk_score_residual: "number",
      financial_impact_expected: "number",
      review_date: "date",
      next_evaluation_date: "date",
      ...AUDIT_DATES,
    },
  },
  control: {
    table: "control",
    labelColumn: "title",
    module: "ics",
    ownerColumn: "owner_id",
    inactiveStatuses: ["retired"],
    fields: {
      title: "text",
      description: "text",
      objective: "text",
      department: "text",
      status: "enum",
      owner_id: "uuid",
      cost_annual: "number",
      effort_hours: "number",
      review_date: "date",
      evidence_due_at: "date",
      ...AUDIT_DATES,
    },
  },
  finding: {
    table: "finding",
    labelColumn: "title",
    module: "ics",
    ownerColumn: "owner_id",
    inactiveStatuses: ["remediated", "verified", "accepted", "closed"],
    fields: {
      title: "text",
      description: "text",
      remediation_plan: "text",
      severity: "enum",
      status: "enum",
      owner_id: "uuid",
      remediation_due_date: "date",
      ...AUDIT_DATES,
    },
  },
  document: {
    table: "document",
    labelColumn: "title",
    module: "dms",
    ownerColumn: "owner_id",
    inactiveStatuses: ["archived", "expired"],
    fields: {
      title: "text",
      status: "enum",
      owner_id: "uuid",
      reviewer_id: "uuid",
      approver_id: "uuid",
      review_date: "date",
      expires_at: "date",
      ...AUDIT_DATES,
    },
  },
  process: {
    table: "process",
    labelColumn: "name",
    module: "bpm",
    ownerColumn: "process_owner_id",
    inactiveStatuses: ["archived"],
    fields: {
      name: "text",
      description: "text",
      department: "text",
      status: "enum",
      process_owner_id: "uuid",
      reviewer_id: "uuid",
      review_date: "date",
      ...AUDIT_DATES,
    },
  },
  asset: {
    table: "asset",
    labelColumn: "name",
    module: "isms",
    ownerColumn: null,
    inactiveStatuses: [],
    fields: {
      name: "text",
      description: "text",
      contact_person: "text",
      dpo_email: "text",
      default_confidentiality: "number",
      default_integrity: "number",
      default_availability: "number",
      latest_audit_date: "date",
      ...AUDIT_DATES,
    },
  },
  vendor: {
    table: "vendor",
    labelColumn: "name",
    module: "tprm",
    ownerColumn: "owner_id",
    inactiveStatuses: ["terminated"],
    fields: {
      name: "text",
      legal_name: "text",
      country: "text",
      website: "text",
      tax_id: "text",
      status: "enum",
      tier: "enum",
      owner_id: "uuid",
      inherent_risk_score: "number",
      residual_risk_score: "number",
      next_assessment_date: "date",
      ...AUDIT_DATES,
    },
  },
  contract: {
    table: "contract",
    labelColumn: "title",
    module: "contract",
    ownerColumn: "owner_id",
    inactiveStatuses: ["expired", "terminated", "archived"],
    fields: {
      title: "text",
      contract_number: "text",
      status: "enum",
      owner_id: "uuid",
      total_value: "number",
      annual_value: "number",
      notice_period_days: "number",
      effective_date: "date",
      expiration_date: "date",
      ...AUDIT_DATES,
    },
  },
  task: {
    table: "task",
    labelColumn: "title",
    module: null,
    ownerColumn: "assignee_id",
    inactiveStatuses: ["done", "cancelled"],
    fields: {
      title: "text",
      description: "text",
      status: "enum",
      priority: "enum",
      assignee_id: "uuid",
      due_date: "date",
      ...AUDIT_DATES,
    },
  },
};

export const workflowEntityTypeSchema = z.enum(WORKFLOW_ENTITY_TYPES);

/** Kind of `field` on `entityType`, or null when it is not addressable. */
export function workflowFieldKind(
  entityType: WorkflowEntityType,
  field: string,
): WorkflowFieldKind | null {
  const fields = WORKFLOW_ENTITIES[entityType].fields;
  return Object.prototype.hasOwnProperty.call(fields, field)
    ? (fields[field] ?? null)
    : null;
}

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected ISO date (YYYY-MM-DD)");
const fieldNameSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,99}$/, "Expected a column name");

// ─── Approval workflows and requests ──────────────────────────────────

const APPROVAL_WORKFLOW_TYPES = ["sequential", "parallel"] as const;

export const APPROVAL_REQUEST_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "cancelled",
] as const;
type ApprovalRequestStatus = (typeof APPROVAL_REQUEST_STATUSES)[number];

const approvalStepSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    role: z.enum(USER_ROLES).optional(),
    approverIds: z.array(z.guid()).max(20).default([]),
  })
  .refine((s) => s.role !== undefined || s.approverIds.length > 0, {
    message: "A step needs a role or at least one named approver",
  });
export type ApprovalStep = z.infer<typeof approvalStepSchema>;

export const createApprovalWorkflowSchema = z.object({
  name: z.string().trim().min(1).max(255),
  description: z.string().max(5000).optional(),
  workflowType: z.enum(APPROVAL_WORKFLOW_TYPES).default("sequential"),
  // Absent = the workflow can be used for any entity type.
  entityType: workflowEntityTypeSchema.optional(),
  steps: z.array(approvalStepSchema).min(1).max(20),
  isActive: z.boolean().default(true),
});

export const updateApprovalWorkflowSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    description: z.string().max(5000).nullable(),
    workflowType: z.enum(APPROVAL_WORKFLOW_TYPES),
    entityType: workflowEntityTypeSchema.nullable(),
    steps: z.array(approvalStepSchema).min(1).max(20),
    isActive: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: "Nothing to update",
  });

export const createApprovalRequestSchema = z.object({
  workflowId: z.guid(),
  entityType: workflowEntityTypeSchema,
  entityId: z.guid(),
  title: z.string().trim().min(1).max(500),
  description: z.string().max(5000).optional(),
  dueDate: isoDateSchema.optional(),
});

export const approvalDecisionSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    comment: z.string().trim().max(2000).optional(),
  })
  .refine((d) => d.decision === "approved" || (d.comment ?? "").length > 0, {
    message: "A rejection needs a comment",
    path: ["comment"],
  });

/** Parse the stored `steps` jsonb; malformed entries are dropped. */
export function parseApprovalSteps(raw: unknown): ApprovalStep[] {
  if (!Array.isArray(raw)) return [];
  const out: ApprovalStep[] = [];
  for (const entry of raw) {
    const parsed = approvalStepSchema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/** May `userId` (holding `roles` in this org) decide `step`? */
export function isEligibleApprover(
  step: ApprovalStep,
  userId: string,
  roles: readonly string[],
): boolean {
  if (step.approverIds.includes(userId)) return true;
  return step.role !== undefined && roles.includes(step.role);
}

/**
 * Step numbers (0-based) on which a decision may be recorded now.
 * Sequential: only the current one. Parallel: every step not yet approved.
 */
export function openApprovalSteps(
  workflowType: string,
  stepCount: number,
  currentStep: number,
  approvedSteps: readonly number[],
): number[] {
  if (workflowType === "parallel") {
    const open: number[] = [];
    for (let i = 0; i < stepCount; i++) {
      if (!approvedSteps.includes(i)) open.push(i);
    }
    return open;
  }
  return currentStep < stepCount ? [currentStep] : [];
}

/** Request state after a decision on `stepNumber`. */
export function nextApprovalState(input: {
  workflowType: string;
  stepCount: number;
  currentStep: number;
  approvedSteps: readonly number[];
  stepNumber: number;
  decision: "approved" | "rejected";
}): { status: ApprovalRequestStatus; currentStep: number } {
  if (input.decision === "rejected") {
    return { status: "rejected", currentStep: input.currentStep };
  }
  if (input.workflowType === "parallel") {
    const approved = new Set([...input.approvedSteps, input.stepNumber]);
    return {
      status: approved.size >= input.stepCount ? "approved" : "pending",
      currentStep: approved.size,
    };
  }
  const next = input.currentStep + 1;
  return {
    status: next >= input.stepCount ? "approved" : "pending",
    currentStep: next,
  };
}

// ─── Review cycles ────────────────────────────────────────────────────

export const REVIEW_CYCLE_STATUSES = [
  "pending",
  "in_review",
  "approved",
  "rejected",
  "escalated",
  "cancelled",
] as const;
type ReviewCycleStatus = (typeof REVIEW_CYCLE_STATUSES)[number];

/** Server-side transition table; decisions move a cycle on their own. */
const REVIEW_CYCLE_TRANSITIONS: Readonly<
  Record<ReviewCycleStatus, readonly ReviewCycleStatus[]>
> = {
  pending: ["in_review", "cancelled"],
  in_review: ["approved", "rejected", "escalated", "cancelled"],
  escalated: ["in_review", "approved", "rejected", "cancelled"],
  approved: [],
  rejected: [],
  cancelled: [],
};

export function canTransitionReviewCycle(
  from: string,
  to: ReviewCycleStatus,
): boolean {
  const allowed = REVIEW_CYCLE_TRANSITIONS[from as ReviewCycleStatus];
  return allowed !== undefined && allowed.includes(to);
}

const reviewerIdsSchema = z
  .array(z.guid())
  .min(1)
  .max(20)
  .refine((ids) => new Set(ids).size === ids.length, {
    message: "A reviewer can only be listed once",
  });

export const createReviewCycleSchema = z.object({
  name: z.string().trim().min(1).max(255),
  entityType: workflowEntityTypeSchema,
  entityId: z.guid(),
  reviewerIds: reviewerIdsSchema,
  escalationDays: z.number().int().min(1).max(90).default(5),
  escalationTo: z.guid().optional(),
  dueDate: isoDateSchema.optional(),
});

export const updateReviewCycleSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    reviewerIds: reviewerIdsSchema,
    escalationDays: z.number().int().min(1).max(90),
    escalationTo: z.guid().nullable(),
    dueDate: isoDateSchema.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: "Nothing to update",
  });

export const reviewCycleActionSchema = z.object({
  action: z.enum(["start", "cancel"]),
});

export const reviewDecisionSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    comment: z.string().trim().max(2000).optional(),
  })
  .refine((d) => d.decision === "approved" || (d.comment ?? "").length > 0, {
    message: "A rejection needs a comment",
    path: ["comment"],
  });

/** Ordered reviewer ids from the stored `reviewers` jsonb. */
export function parseReviewers(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (r): r is { userId: string; order: number } =>
        typeof r === "object" &&
        r !== null &&
        typeof (r as { userId?: unknown }).userId === "string" &&
        typeof (r as { order?: unknown }).order === "number",
    )
    .sort((a, b) => a.order - b.order)
    .map((r) => r.userId);
}

/** Cycle state after the current reviewer decided. */
export function nextReviewState(
  reviewerCount: number,
  currentIndex: number,
  decision: "approved" | "rejected",
): { status: ReviewCycleStatus; currentIndex: number } {
  if (decision === "rejected") return { status: "rejected", currentIndex };
  const next = currentIndex + 1;
  return {
    status: next >= reviewerCount ? "approved" : "in_review",
    currentIndex: next,
  };
}

/**
 * Is an open cycle due for escalation? `since` is the start of the current
 * reviewer's turn (the last decision, or the start of the cycle).
 */
export function isReviewEscalationDue(input: {
  since: Date;
  escalationDays: number;
  dueDate: string | null;
  now: Date;
}): boolean {
  const deadline = input.since.getTime() + input.escalationDays * 86_400_000;
  if (input.now.getTime() >= deadline) return true;
  if (input.dueDate) {
    return input.dueDate < input.now.toISOString().slice(0, 10);
  }
  return false;
}

// ─── Content requests ─────────────────────────────────────────────────

const CONTENT_REQUEST_PRIORITIES = [
  "low",
  "medium",
  "high",
  "critical",
] as const;
// Stored statuses: pending | in_progress | completed | declined | cancelled.

/** What the admin page shows: overdue is derived, never stored. */
type ContentRequestDisplayStatus =
  "open" | "overdue" | "answered" | "declined" | "cancelled";

export function contentRequestDisplayStatus(
  status: string,
  dueDate: string | null,
  today: string,
): ContentRequestDisplayStatus {
  if (status === "completed") return "answered";
  if (status === "declined") return "declined";
  if (status === "cancelled") return "cancelled";
  return dueDate !== null && dueDate < today ? "overdue" : "open";
}

const requestedFieldSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/, "Expected a field key"),
  label: z.string().trim().min(1).max(200),
  required: z.boolean().default(true),
});
type RequestedField = z.infer<typeof requestedFieldSchema>;

export const createContentRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    description: z.string().max(5000).optional(),
    entityType: workflowEntityTypeSchema.optional(),
    entityId: z.guid().optional(),
    requestedFrom: z.guid(),
    dueDate: isoDateSchema.optional(),
    priority: z.enum(CONTENT_REQUEST_PRIORITIES).default("medium"),
    requestedFields: z.array(requestedFieldSchema).max(50).default([]),
  })
  .refine((v) => (v.entityType === undefined) === (v.entityId === undefined), {
    message: "entityType and entityId go together",
    path: ["entityId"],
  })
  .refine(
    (v) =>
      new Set(v.requestedFields.map((f) => f.key)).size ===
      v.requestedFields.length,
    { message: "Field keys must be unique", path: ["requestedFields"] },
  );

export const updateContentRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    description: z.string().max(5000).nullable(),
    dueDate: isoDateSchema.nullable(),
    priority: z.enum(CONTENT_REQUEST_PRIORITIES),
    status: z.literal("cancelled"),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: "Nothing to update",
  });

export const respondContentRequestSchema = z.object({
  responses: z.record(z.string(), z.string().max(10_000)).default({}),
  comment: z.string().trim().max(2000).optional(),
});

export const declineContentRequestSchema = z.object({
  reason: z.string().trim().min(1).max(2000),
});

/** Problems of a response against the requested fields (empty = valid). */
export function contentResponseProblems(
  fields: readonly RequestedField[],
  responses: Readonly<Record<string, string>>,
): string[] {
  const problems: string[] = [];
  const known = new Set(fields.map((f) => f.key));
  for (const key of Object.keys(responses)) {
    if (!known.has(key)) problems.push(`Unknown field: ${key}`);
  }
  for (const field of fields) {
    if (field.required && !(responses[field.key] ?? "").trim()) {
      problems.push(`Required field missing: ${field.key}`);
    }
  }
  return problems;
}

/** Parse the stored `requested_fields` jsonb; malformed entries dropped. */
export function parseRequestedFields(raw: unknown): RequestedField[] {
  if (!Array.isArray(raw)) return [];
  const out: RequestedField[] = [];
  for (const entry of raw) {
    const parsed = requestedFieldSchema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

// ─── Data links ───────────────────────────────────────────────────────

const DATA_LINK_TYPES = ["reference", "aggregate", "mirror"] as const;

export const createDataLinkSchema = z
  .object({
    sourceType: workflowEntityTypeSchema,
    sourceId: z.guid(),
    sourceField: fieldNameSchema,
    targetType: workflowEntityTypeSchema,
    targetId: z.guid(),
    targetField: fieldNameSchema,
    linkType: z.enum(DATA_LINK_TYPES).default("reference"),
    isBidirectional: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    const sourceKind = workflowFieldKind(v.sourceType, v.sourceField);
    const targetKind = workflowFieldKind(v.targetType, v.targetField);
    if (!sourceKind) {
      ctx.addIssue({
        code: "custom",
        path: ["sourceField"],
        message: `${v.sourceType} has no addressable field ${v.sourceField}`,
      });
    }
    if (!targetKind) {
      ctx.addIssue({
        code: "custom",
        path: ["targetField"],
        message: `${v.targetType} has no addressable field ${v.targetField}`,
      });
    }
    if (
      v.linkType === "mirror" &&
      sourceKind &&
      targetKind &&
      sourceKind !== targetKind
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["targetField"],
        message: "A mirror link needs two fields of the same kind",
      });
    }
    if (
      v.sourceType === v.targetType &&
      v.sourceId === v.targetId &&
      v.sourceField === v.targetField
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["targetField"],
        message: "A field cannot be linked to itself",
      });
    }
  });

export const updateDataLinkSchema = z
  .object({
    isActive: z.boolean(),
    isBidirectional: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: "Nothing to update",
  });

/**
 * [OP-478] What a failed integrity check stores in `last_check_message`: a
 * code the page translates, not an English sentence shown as is in the
 * German interface.
 */
export const DATA_LINK_CHECK_CODES = [
  "source_missing",
  "target_missing",
  "mirror_differs",
  "source_field_not_addressable",
  "target_field_not_addressable",
] as const;
export type DataLinkCheckCode = (typeof DATA_LINK_CHECK_CODES)[number];

/**
 * Outcome of a link's integrity check. `sourceValue`/`targetValue` are null
 * when the record is gone. Mirror links additionally need equal values.
 */
export function dataLinkCheckOutcome(input: {
  linkType: string;
  sourceFound: boolean;
  targetFound: boolean;
  sourceValue: unknown;
  targetValue: unknown;
  /** Kind of the two fields (a mirror link requires the same kind). */
  kind?: WorkflowFieldKind | null;
}): { status: "ok" | "error"; message: DataLinkCheckCode | null } {
  if (!input.sourceFound) {
    return { status: "error", message: "source_missing" };
  }
  if (!input.targetFound) {
    return { status: "error", message: "target_missing" };
  }
  if (input.linkType === "mirror") {
    const a = comparableFieldValue(input.sourceValue, input.kind);
    const b = comparableFieldValue(input.targetValue, input.kind);
    if (a !== b) {
      return { status: "error", message: "mirror_differs" };
    }
  }
  return { status: "ok", message: null };
}

/**
 * [OP-478] A field value in the form two fields of the same kind compare
 * in. The registry gives one kind to columns of different SQL types — a
 * `date` (`finding.remediation_due_date`) and a `timestamptz`
 * (`task.due_date`) are both "date", a `numeric` and an `integer` both
 * "number" — and the driver returns them differently ('2026-12-31' or a
 * Date; '10.00' or 10). Compared as raw strings, a mirror of two equal
 * values always reported a difference. Dates compare as the calendar day
 * (UTC), numbers by value.
 */
function comparableFieldValue(
  value: unknown,
  kind?: WorkflowFieldKind | null,
): string | null {
  if (value == null) return null;
  if (kind === "date") {
    if (value instanceof Date) {
      return Number.isNaN(value.getTime())
        ? null
        : value.toISOString().slice(0, 10);
    }
    const s = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s : d.toISOString().slice(0, 10);
  }
  if (kind === "number") {
    const n = Number(value);
    return Number.isFinite(n) ? String(n) : String(value);
  }
  return String(value);
}

// ─── Data-quality rules ───────────────────────────────────────────────

export const DATA_QUALITY_RULE_TYPES = [
  "range",
  "pattern",
  "required",
  "unique",
] as const;
type DataQualityRuleType = (typeof DATA_QUALITY_RULE_TYPES)[number];
const DATA_QUALITY_SEVERITIES = ["low", "medium", "high", "critical"] as const;

export const dataQualityConfigurationSchema = z
  .object({
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    pattern: z.string().min(1).max(500).optional(),
  })
  .strict();
export type DataQualityConfiguration = z.infer<
  typeof dataQualityConfigurationSchema
>;

/** Which field kinds a rule type can be applied to. */
const RULE_FIELD_KINDS: Record<
  DataQualityRuleType,
  readonly WorkflowFieldKind[]
> = {
  range: ["number"],
  pattern: ["text", "enum"],
  required: ["text", "enum", "number", "date", "uuid"],
  unique: ["text", "number", "uuid"],
};

/** Problems of a rule definition (empty = valid). */
export function dataQualityRuleProblems(rule: {
  entityType: WorkflowEntityType;
  fieldName: string;
  ruleType: DataQualityRuleType;
  configuration: DataQualityConfiguration;
}): string[] {
  const problems: string[] = [];
  const kind = workflowFieldKind(rule.entityType, rule.fieldName);
  if (!kind) {
    problems.push(
      `${rule.entityType} has no addressable field ${rule.fieldName}`,
    );
    return problems;
  }
  if (!RULE_FIELD_KINDS[rule.ruleType].includes(kind)) {
    problems.push(`A ${rule.ruleType} rule cannot check a ${kind} field`);
  }
  const { min, max, pattern } = rule.configuration;
  if (rule.ruleType === "range") {
    if (min === undefined && max === undefined) {
      problems.push("A range rule needs a minimum, a maximum or both");
    }
    if (min !== undefined && max !== undefined && min > max) {
      problems.push("The minimum is greater than the maximum");
    }
  }
  if (rule.ruleType === "pattern") {
    if (!pattern) {
      problems.push("A pattern rule needs a pattern");
    } else {
      try {
        new RegExp(pattern);
      } catch {
        problems.push("The pattern is not a valid regular expression");
      }
    }
  }
  return problems;
}

export const createDataQualityRuleSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    description: z.string().max(5000).optional(),
    entityType: workflowEntityTypeSchema,
    fieldName: fieldNameSchema,
    ruleType: z.enum(DATA_QUALITY_RULE_TYPES),
    configuration: dataQualityConfigurationSchema.default({}),
    severity: z.enum(DATA_QUALITY_SEVERITIES).default("medium"),
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    for (const message of dataQualityRuleProblems(v)) {
      ctx.addIssue({ code: "custom", path: ["configuration"], message });
    }
  });

export const updateDataQualityRuleSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    description: z.string().max(5000).nullable(),
    configuration: dataQualityConfigurationSchema,
    severity: z.enum(DATA_QUALITY_SEVERITIES),
    isActive: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: "Nothing to update",
  });

// ─── Messaging integrations ───────────────────────────────────────────

const MESSAGING_PROVIDERS = ["slack", "teams", "webhook"] as const;
export type MessagingProvider = (typeof MESSAGING_PROVIDERS)[number];

/** Events the worker posts to integrations that subscribe to them. */
export const MESSAGING_EVENT_TYPES = [
  "reminder.triggered",
  "review_cycle.escalated",
  "data_quality.violations",
] as const;
export type MessagingEventType = (typeof MESSAGING_EVENT_TYPES)[number];

/** Problem with a webhook URL for `provider`, or null when acceptable. */
export function messagingWebhookUrlProblem(
  provider: MessagingProvider,
  rawUrl: string,
): string | null {
  const check = checkWebhookUrl(rawUrl);
  if (!check.ok) return check.reason;
  if (provider === "slack" && check.url.hostname !== "hooks.slack.com") {
    return "A Slack incoming webhook URL starts with https://hooks.slack.com/";
  }
  if (provider !== "webhook" && check.url.protocol !== "https:") {
    return "Slack and Microsoft Teams webhooks are only reachable over https";
  }
  return null;
}

const eventTypesSchema = z
  .array(z.enum(MESSAGING_EVENT_TYPES))
  .max(MESSAGING_EVENT_TYPES.length)
  .refine((v) => new Set(v).size === v.length, {
    message: "An event type can only be listed once",
  });

export const createMessagingIntegrationSchema = z
  .object({
    provider: z.enum(MESSAGING_PROVIDERS),
    name: z.string().trim().min(1).max(255),
    webhookUrl: z.string().trim().min(1).max(2000),
    channel: z.string().trim().max(255).optional(),
    eventTypes: eventTypesSchema.default([]),
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    const problem = messagingWebhookUrlProblem(v.provider, v.webhookUrl);
    if (problem) {
      ctx.addIssue({ code: "custom", path: ["webhookUrl"], message: problem });
    }
  });

export const updateMessagingIntegrationSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    // Replaces the stored URL; the stored one is never sent back.
    webhookUrl: z.string().trim().min(1).max(2000),
    channel: z.string().trim().max(255).nullable(),
    eventTypes: eventTypesSchema,
    isActive: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: "Nothing to update",
  });

/**
 * The stored webhook URL carries its secret in the path (Slack, Teams) or
 * in the query. What leaves the server is scheme, host and the last four
 * characters — enough to recognise the integration, not enough to post to it.
 */
export function maskWebhookUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const tail = rawUrl.slice(-4);
    return `${url.protocol}//${url.host}/…${tail}`;
  } catch {
    return "…";
  }
}

/** Request body for `provider`'s incoming-webhook format. */
export function buildMessagingPayload(
  provider: string,
  message: { title: string; text: string; event: string },
): string {
  if (provider === "slack") {
    return JSON.stringify({ text: `*${message.title}*\n${message.text}` });
  }
  if (provider === "teams") {
    // Incoming webhooks and Workflows both accept the MessageCard text form.
    return JSON.stringify({
      "@type": "MessageCard",
      "@context": "https://schema.org/extensions",
      summary: message.title,
      title: message.title,
      text: message.text,
    });
  }
  return JSON.stringify({
    event: message.event,
    title: message.title,
    text: message.text,
    sentAt: new Date().toISOString(),
  });
}

// ─── Reminder rules ───────────────────────────────────────────────────

export const REMINDER_CONDITION_TYPES = [
  "days_before_due",
  "days_overdue",
  "no_activity",
] as const;
export type ReminderConditionType = (typeof REMINDER_CONDITION_TYPES)[number];
export const REMINDER_CHANNELS = ["in_app", "email", "slack", "teams"] as const;
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number];

/** Problems of a reminder rule definition (empty = valid). */
export function reminderRuleProblems(rule: {
  entityType: WorkflowEntityType;
  conditionType: ReminderConditionType;
  conditionField: string;
  channel: ReminderChannel;
}): string[] {
  const problems: string[] = [];
  const def = WORKFLOW_ENTITIES[rule.entityType];
  if (workflowFieldKind(rule.entityType, rule.conditionField) !== "date") {
    problems.push(
      `${rule.entityType} has no date field ${rule.conditionField}`,
    );
  }
  if (
    rule.conditionType === "no_activity" &&
    rule.conditionField !== "updated_at"
  ) {
    problems.push("A no-activity rule measures updated_at");
  }
  if (
    (rule.channel === "in_app" || rule.channel === "email") &&
    def.ownerColumn === null
  ) {
    problems.push(
      `${rule.entityType} records have no owner to notify; use a messaging channel`,
    );
  }
  return problems;
}

export const createReminderRuleSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    entityType: workflowEntityTypeSchema,
    conditionType: z.enum(REMINDER_CONDITION_TYPES),
    conditionField: fieldNameSchema,
    conditionValue: z.number().int().min(0).max(365),
    channel: z.enum(REMINDER_CHANNELS).default("in_app"),
    template: z.string().trim().max(2000).optional(),
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    for (const message of reminderRuleProblems(v)) {
      ctx.addIssue({ code: "custom", path: ["conditionField"], message });
    }
  });

export const updateReminderRuleSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    conditionType: z.enum(REMINDER_CONDITION_TYPES),
    conditionField: fieldNameSchema,
    conditionValue: z.number().int().min(0).max(365),
    channel: z.enum(REMINDER_CHANNELS),
    template: z.string().trim().max(2000).nullable(),
    isActive: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: "Nothing to update",
  });

/**
 * Fill a reminder template. Placeholders: {ruleName}, {entityName},
 * {date}, {days}. Unknown placeholders are left as written.
 */
export function interpolateReminderTemplate(
  template: string,
  values: Readonly<Record<"ruleName" | "entityName" | "date" | "days", string>>,
): string {
  return template.replace(
    /\{(ruleName|entityName|date|days)\}/g,
    (_m, key) => values[key as keyof typeof values],
  );
}
