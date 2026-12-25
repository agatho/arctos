import { z } from "zod";

// Sprint 10: ESG/CSRD Module schemas

const dataQualityValues = ["measured", "estimated", "calculated"] as const;
const targetTypeValues = ["absolute", "intensity", "relative"] as const;
const esgFrequencyValues = ["annual", "semi_annual", "quarterly"] as const;
const voterTypeValues = [
  "internal",
  "customer",
  "supplier",
  "investor",
  "ngo",
  "regulator",
] as const;

// [OP-536] The reporting year of a materiality assessment. The first CSRD
// reporting year is the floor; the ceiling moves with the calendar (current
// year + 5, computed when a value is validated) instead of a fixed year that
// would one day reject every new assessment. The create dialog uses the same
// helpers for its input bounds.
export const MATERIALITY_MIN_REPORTING_YEAR = 2024;
const MATERIALITY_YEARS_AHEAD = 5;

export function maxMaterialityReportingYear(now: Date = new Date()): number {
  return now.getFullYear() + MATERIALITY_YEARS_AHEAD;
}

export const materialityReportingYearSchema = z
  .number()
  .int()
  .min(MATERIALITY_MIN_REPORTING_YEAR)
  .refine((year) => year <= maxMaterialityReportingYear(), {
    message: `Reporting year must not be more than ${MATERIALITY_YEARS_AHEAD} years ahead`,
  });

export const createMaterialityAssessmentSchema = z.object({
  reportingYear: materialityReportingYearSchema,
});

export const submitVoteSchema = z.object({
  topicId: z.string().guid(),
  impactScore: z.number().min(0).max(10),
  financialScore: z.number().min(0).max(10),
  voterType: z.enum(voterTypeValues),
  voterName: z.string().max(200).optional(),
  comment: z.string().max(2000).optional(),
});

export const createEsrsMetricSchema = z.object({
  datapointId: z.string().guid(),
  name: z.string().min(1).max(500),
  unit: z.string().min(1).max(50),
  frequency: z.enum(esgFrequencyValues).default("annual"),
  collectionMethod: z
    .enum(["manual", "import", "calculated"])
    .default("manual"),
  calculationFormula: z.string().max(2000).optional(),
  responsibleUserId: z.string().guid().optional(),
});

export const recordMeasurementSchema = z.object({
  metricId: z.string().guid(),
  periodStart: z.string().date(),
  periodEnd: z.string().date(),
  value: z.number(),
  unit: z.string().max(50),
  dataQuality: z.enum(dataQualityValues),
  source: z.string().max(200).optional(),
  notes: z.string().max(2000).optional(),
});

export const bulkMeasurementImportSchema = z.object({
  measurements: z.array(recordMeasurementSchema).min(1).max(500),
});

export const createTargetSchema = z.object({
  metricId: z.string().guid(),
  name: z.string().min(1).max(500),
  baselineYear: z.number().int(),
  baselineValue: z.number(),
  targetYear: z.number().int(),
  targetValue: z.number(),
  targetType: z.enum(targetTypeValues).default("absolute"),
  sbtiAligned: z.boolean().default(false),
});

export const verifyMeasurementSchema = z.object({
  verified: z.boolean(),
  notes: z.string().max(2000).optional(),
});

// ─── [OP-473] Path / query parameters and metric updates ─────

/** A reporting year as it arrives in a path segment or query string. */
export const esgReportingYearSchema = z.coerce
  .number()
  .int()
  .min(2000)
  .max(2100);

/** `?year=` on the emissions overview; omitted means the current year. */
export const esgEmissionsQuerySchema = z.object({
  year: esgReportingYearSchema.optional(),
});

/** `?format=` on the annual report export. */
export const esgReportExportQuerySchema = z.object({
  format: z.enum(["json", "pdf"]).default("json"),
  // [OP-497] Language of the PDF; without it, the requester's language.
  lang: z.enum(["de", "en"]).optional(),
});

/**
 * PUT /esg/metrics/:id. Every field is optional, but an empty body is
 * refused so a no-op request does not bump `updatedAt`. Defaults from the
 * create schema are deliberately not inherited: a partial update must never
 * reset a field the caller did not send.
 */
export const updateEsrsMetricSchema = z
  .object({
    name: z.string().min(1).max(500).optional(),
    unit: z.string().min(1).max(50).optional(),
    frequency: z.enum(esgFrequencyValues).optional(),
    collectionMethod: z.enum(["manual", "import", "calculated"]).optional(),
    calculationFormula: z.string().max(2000).nullable().optional(),
    responsibleUserId: z.string().guid().nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });
