import { z } from "zod";

// [OP-472] Exception reports (table `exception_report`, migration 0079): a
// deviation from an expected value on a GRC object — a breached threshold,
// a failed control, a missed deadline. The object is referenced
// polymorphically (`entity_type` + `entity_id`); the API accepts only the
// types listed here and checks that the object exists in the organisation.

export const EXCEPTION_TYPES = [
  "threshold_breach",
  "data_anomaly",
  "control_failure",
  "compliance_gap",
  "deadline_missed",
  "variance",
] as const;

export const EXCEPTION_SEVERITIES = [
  "critical",
  "high",
  "medium",
  "low",
] as const;

export const EXCEPTION_DETECTION_METHODS = [
  "manual",
  "automated",
  "reconciliation",
  "sampling",
] as const;

export const EXCEPTION_ENTITY_TYPES = [
  "control",
  "finding",
  "risk",
  "kri",
  "audit",
  "security_incident",
  "audit_sample",
] as const;
export type ExceptionEntityType = (typeof EXCEPTION_ENTITY_TYPES)[number];

const reportFields = {
  exceptionType: z.enum(EXCEPTION_TYPES),
  severity: z.enum(EXCEPTION_SEVERITIES),
  title: z.string().trim().min(1).max(500),
  description: z.string().max(10_000),
  detectedMethod: z.enum(EXCEPTION_DETECTION_METHODS),
  expectedValue: z.string().max(2000),
  actualValue: z.string().max(2000),
  /** Deviation in percent, numeric(10,2). */
  deviation: z.number().min(-99_999_999).max(99_999_999),
};

export const createExceptionReportSchema = z.object({
  entityType: z.enum(EXCEPTION_ENTITY_TYPES),
  entityId: z.string().guid(),
  exceptionType: reportFields.exceptionType,
  severity: reportFields.severity.default("medium"),
  title: reportFields.title,
  description: reportFields.description.optional(),
  detectedMethod: reportFields.detectedMethod.default("manual"),
  expectedValue: reportFields.expectedValue.optional(),
  actualValue: reportFields.actualValue.optional(),
  deviation: reportFields.deviation.optional(),
});

/** Editable while the exception is unresolved. */
export const updateExceptionReportSchema = z
  .object({
    exceptionType: reportFields.exceptionType.optional(),
    severity: reportFields.severity.optional(),
    title: reportFields.title.optional(),
    description: reportFields.description.nullable().optional(),
    detectedMethod: reportFields.detectedMethod.optional(),
    expectedValue: reportFields.expectedValue.nullable().optional(),
    actualValue: reportFields.actualValue.nullable().optional(),
    deviation: reportFields.deviation.nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "At least one field must be provided",
  });

export const resolveExceptionReportSchema = z.object({
  resolutionNote: z.string().trim().min(1).max(5000),
});

export const reopenExceptionReportSchema = z.object({
  // Stored in audit_log.metadata, which caps a reason at 500 characters.
  reason: z.string().trim().min(1).max(500),
});
