import { z } from "zod";
import { MAX_ATTRIBUTE_SAMPLE_SIZE } from "../lib/attribute-sampling";

// [OP-472] Audit sampling (table `audit_sample`, migration 0079). The
// statistics live in `lib/attribute-sampling.ts`; this file holds the API
// contract and the status workflow.

export const AUDIT_SAMPLE_METHODS = [
  "random",
  "systematic",
  "stratified",
  "judgmental",
  "monetary_unit",
] as const;

export const AUDIT_SAMPLE_STATUSES = [
  "planned",
  "in_progress",
  "completed",
  "failed",
] as const;
type AuditSampleStatus = (typeof AUDIT_SAMPLE_STATUSES)[number];

/**
 *   planned --draw--> in_progress --results--> completed | failed
 *                         |
 *                         +--reset--> planned
 *
 * `completed` (the sample supports reliance on the control) and `failed`
 * (the upper deviation limit exceeds the tolerable rate) are conclusions
 * and therefore final.
 */
export const AUDIT_SAMPLE_TRANSITIONS: Record<
  AuditSampleStatus,
  AuditSampleStatus[]
> = {
  planned: ["in_progress"],
  in_progress: ["completed", "failed", "planned"],
  completed: [],
  failed: [],
};

export function canTransitionAuditSample(from: string, to: string): boolean {
  const allowed = AUDIT_SAMPLE_TRANSITIONS[from as AuditSampleStatus];
  return !!allowed && allowed.includes(to as AuditSampleStatus);
}

/** Items an auditor can hand-pick in one judgmental selection. */
export const MAX_JUDGMENTAL_SAMPLE_SIZE = 1000;

const percent = (min: number, max: number) => z.number().min(min).max(max);

const samplingParameters = {
  populationSize: z.number().int().min(1).max(10_000_000),
  confidenceLevel: percent(80, 99.9).default(95),
  tolerableDeviationRate: percent(0.1, 50).default(5),
  expectedDeviationRate: percent(0, 49.9).default(0),
};

export const calculateSampleSizeSchema = z
  .object(samplingParameters)
  .refine((v) => v.expectedDeviationRate < v.tolerableDeviationRate, {
    message: "expectedDeviationRate must be below tolerableDeviationRate",
    path: ["expectedDeviationRate"],
  });

export const createAuditSampleSchema = z
  .object({
    controlId: z.string().guid().optional(),
    auditId: z.string().guid().optional(),
    campaignId: z.string().guid().optional(),
    sampleMethod: z.enum(AUDIT_SAMPLE_METHODS).default("random"),
    ...samplingParameters,
    /**
     * Explicit sample size. Optional for the statistical methods (it is
     * calculated when omitted and may only be raised above the calculated
     * size, never lowered); required for judgmental sampling.
     */
    sampleSize: z
      .number()
      .int()
      .min(1)
      .max(MAX_ATTRIBUTE_SAMPLE_SIZE)
      .optional(),
  })
  .refine((v) => v.expectedDeviationRate < v.tolerableDeviationRate, {
    message: "expectedDeviationRate must be below tolerableDeviationRate",
    path: ["expectedDeviationRate"],
  })
  .refine(
    (v) => v.sampleSize === undefined || v.sampleSize <= v.populationSize,
    {
      message: "sampleSize cannot exceed populationSize",
      path: ["sampleSize"],
    },
  )
  .refine(
    (v) => v.sampleMethod !== "judgmental" || v.sampleSize !== undefined,
    {
      message: "judgmental sampling needs an explicit sampleSize",
      path: ["sampleSize"],
    },
  )
  .refine(
    (v) =>
      v.sampleMethod !== "judgmental" ||
      (v.sampleSize ?? 0) <= MAX_JUDGMENTAL_SAMPLE_SIZE,
    {
      message: `a judgmental sample holds at most ${MAX_JUDGMENTAL_SAMPLE_SIZE} items`,
      path: ["sampleSize"],
    },
  );

/** Editable while the sample is still `planned`. */
export const updateAuditSampleSchema = z
  .object({
    controlId: z.string().guid().nullable().optional(),
    auditId: z.string().guid().nullable().optional(),
    campaignId: z.string().guid().nullable().optional(),
    sampleMethod: z.enum(AUDIT_SAMPLE_METHODS).optional(),
    populationSize: samplingParameters.populationSize.optional(),
    confidenceLevel: percent(80, 99.9).optional(),
    tolerableDeviationRate: percent(0.1, 50).optional(),
    expectedDeviationRate: percent(0, 49.9).optional(),
    sampleSize: z
      .number()
      .int()
      .min(1)
      .max(MAX_ATTRIBUTE_SAMPLE_SIZE)
      .nullable()
      .optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "At least one field must be provided",
  });

const populationItemSchema = z.object({
  ref: z.string().trim().min(1).max(200),
  amount: z.number().min(0).optional(),
  stratum: z.string().trim().min(1).max(100).optional(),
});

/**
 * Draw the sample. The population listing is data, not a bulk operation:
 * it is capped at 10 000 entries so a request stays bounded. Without a
 * listing, random and systematic selection pick item positions 1..N of the
 * population the auditor numbers outside the platform.
 */
export const drawAuditSampleSchema = z.object({
  seed: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[\w.:-]+$/, "seed may contain letters, digits and . _ : - only")
    .optional(),
  population: z.array(populationItemSchema).min(1).max(10_000).optional(),
  /** Judgmental sampling: the positions the auditor selected. */
  selectedPositions: z
    .array(z.number().int().min(1))
    .min(1)
    .max(MAX_JUDGMENTAL_SAMPLE_SIZE)
    .optional(),
});

/**
 * Test results for drawn items, by position. Results are merged across calls
 * (a large sample is recorded in batches of up to 1 000); the sample is
 * concluded once every drawn item has a result.
 */
export const recordAuditSampleResultsSchema = z.object({
  results: z
    .array(
      z.object({
        position: z.number().int().min(1),
        exception: z.boolean(),
        note: z.string().max(2000).optional(),
      }),
    )
    .min(1)
    .max(1000),
});
