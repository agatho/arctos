import { z } from "zod";

// Sprint 79: Unified Risk Quantification Dashboard — Zod schemas

// ──────────────────────────────────────────────────────────────
// Enums
// ──────────────────────────────────────────────────────────────

// [OP-521] The methods the engine (lib/risk-quant-engine.ts) computes:
//   monte_carlo  simulation of the FAIR model, iteration count configurable
//   fair         analytical FAIR: exact mean and variance from the PERT
//                inputs, percentiles from a moment-matched lognormal
// "qualitative" and "hybrid" were offered and stored, but nothing could
// compute them: a VaR is an amount, and the platform has no mapping from
// 1-5 likelihood and impact scores to frequencies and amounts. Migration
// 0527 removed them from the database enum as well.
export const rqMethodologyValues = ["monte_carlo", "fair"] as const;
export const rqCalculationStatusValues = [
  "pending",
  "running",
  "completed",
  "failed",
] as const;
export const rqAppetiteStatusValues = [
  "within_appetite",
  "approaching_limit",
  "exceeds_appetite",
  "critical",
] as const;
export const rqSummaryStatusValues = ["draft", "final", "archived"] as const;

// ──────────────────────────────────────────────────────────────
// Risk Quantification Config
// ──────────────────────────────────────────────────────────────

export const upsertRiskQuantConfigSchema = z.object({
  methodology: z.enum(rqMethodologyValues).default("monte_carlo"),
  defaultIterations: z.number().int().min(1000).max(100000).default(10000),
  confidenceLevel: z.number().min(0.5).max(0.999).default(0.95),
  currencyCode: z.string().length(3).default("EUR"),
  aggregationMethod: z.string().max(50).default("sum"),
  includeCorrelations: z.boolean().default(false),
  correlationMatrix: z
    .record(z.string(), z.record(z.string(), z.number().min(-1).max(1)))
    .optional(),
});

// ──────────────────────────────────────────────────────────────
// VaR Calculation
// ──────────────────────────────────────────────────────────────

export const triggerVarCalculationSchema = z.object({
  entityLabel: z.string().max(300).optional(),
  methodology: z.enum(rqMethodologyValues).optional(),
  iterations: z.number().int().min(1000).max(100000).optional(),
  // [OP-521] Stored with the calculation (risk_var_calculation.risk_ids);
  // without it the calculation covers every FAIR-parameterised risk.
  riskIds: z
    .array(z.string().guid())
    .min(1)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "A risk can only be selected once",
    })
    .optional(),
});

export const listVarCalculationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(rqCalculationStatusValues).optional(),
});

// ──────────────────────────────────────────────────────────────
// Risk Appetite Threshold
// ──────────────────────────────────────────────────────────────

export const createRqRiskAppetiteThresholdSchema = z.object({
  name: z.string().min(1).max(300),
  category: z.string().max(100).optional(),
  appetiteAmount: z.number().min(0),
  toleranceAmount: z.number().min(0).optional(),
  alertEnabled: z.boolean().default(true),
});

export const updateRqRiskAppetiteThresholdSchema =
  createRqRiskAppetiteThresholdSchema.partial();

export const listRiskAppetiteThresholdsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  // [OP-176] `status` (within_appetite, exceeds_appetite, ...) was removed:
  // it is an evaluation, not a stored column, and no code computes it for a
  // threshold row, so the route accepted it and returned every row.
  category: z.string().max(100).optional(),
});

// ──────────────────────────────────────────────────────────────
// Sensitivity Analysis
// ──────────────────────────────────────────────────────────────

// [OP-521] A parameter names the FAIR input it varies; its low and high
// values are factors applied to that input (1 = unchanged):
//   lef        loss event frequency: min, most likely and max x factor
//   lm         loss magnitude: min, most likely and max x factor
//   lef_range  uncertainty of the frequency: the distances of min and max
//              from the most likely value x factor (min floored at 0)
//   lm_range   the same for the loss magnitude
// With `riskId` the factor applies to that risk only, otherwise to every
// risk in scope. Free-text parameters were stored before and computed
// nothing.
export const rqSensitivityParameterValues = [
  "lef",
  "lm",
  "lef_range",
  "lm_range",
] as const;

/** Largest factor a sensitivity parameter accepts. */
export const RQ_SENSITIVITY_MAX_FACTOR = 100;

export const createSensitivityAnalysisSchema = z.object({
  varCalculationId: z.string().guid().optional(),
  name: z.string().min(1).max(300),
  description: z.string().max(5000).optional(),
  scenariosJson: z
    .array(
      z
        .object({
          parameter: z.enum(rqSensitivityParameterValues),
          label: z.string().min(1).max(300),
          riskId: z.string().guid().optional(),
          lowValue: z.number().min(0).max(RQ_SENSITIVITY_MAX_FACTOR),
          highValue: z.number().min(0).max(RQ_SENSITIVITY_MAX_FACTOR),
        })
        .refine((s) => s.lowValue <= s.highValue, {
          message: "The low value must not exceed the high value",
          path: ["highValue"],
        }),
    )
    .min(1)
    .max(50),
});

export const listSensitivityAnalysesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  varCalculationId: z.string().guid().optional(),
});

// ──────────────────────────────────────────────────────────────
// Executive Summary
// ──────────────────────────────────────────────────────────────

const summaryContentShape = {
  title: z.string().min(1).max(500),
  periodLabel: z.string().max(100).optional(),
  executiveSummary: z.string().max(10000).optional(),
  topRisks: z
    .array(
      z.object({
        riskId: z.string().guid(),
        title: z.string().max(500),
        exposure: z.number(),
        trend: z.enum(["up", "down", "stable"]),
      }),
    )
    .max(20),
  keyMetrics: z.record(z.string(), z.unknown()),
  recommendations: z
    .array(
      z.object({
        title: z.string().max(500),
        description: z.string().max(2000),
        priority: z.enum(["critical", "high", "medium", "low"]),
      }),
    )
    .max(20),
};

export const createRiskExecutiveSummarySchema = z.object({
  ...summaryContentShape,
  topRisks: summaryContentShape.topRisks.default([]),
  keyMetrics: summaryContentShape.keyMetrics.default({}),
  recommendations: summaryContentShape.recommendations.default([]),
});

// [OP-521] Built from the shape without defaults: `.partial()` of the create
// schema kept them (zod 4 applies a default inside an optional field), so
// PATCH { status: "final" } emptied the top risks, the key metrics and the
// recommendations of the summary it finalised.
export const updateRiskExecutiveSummarySchema = z
  .object(summaryContentShape)
  .partial()
  .extend({
    status: z.enum(rqSummaryStatusValues).optional(),
  });

// [OP-521] Server-side status rule: a summary is written as a draft,
// finalised once, and archived once it is superseded. There is no way back:
// a finalised summary is what the board received, and an archived one is
// history. Only a draft can be edited.
const RQ_SUMMARY_TRANSITIONS: Readonly<
  Record<(typeof rqSummaryStatusValues)[number], readonly string[]>
> = {
  draft: ["final"],
  final: ["archived"],
  archived: [],
};

/** The statuses a summary in `from` may move to. */
export function rqSummaryNextStatuses(from: string): readonly string[] {
  return (
    RQ_SUMMARY_TRANSITIONS[from as (typeof rqSummaryStatusValues)[number]] ?? []
  );
}

export const listRiskExecutiveSummariesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(rqSummaryStatusValues).optional(),
});

// ──────────────────────────────────────────────────────────────
// Board Export
// ──────────────────────────────────────────────────────────────

export const exportBoardPresentationSchema = z.object({
  summaryId: z.string().guid(),
  // [OP-379] Default was pptx, for which there is no renderer.
  format: z.enum(["pptx", "pdf"]).default("pdf"),
  includeCharts: z.boolean().default(true),
  // [OP-506] No default: without it the route applies the output-language
  // rule (`lang` query, the user's language, the organisation's, German).
  language: z.enum(["de", "en"]).optional(),
});

// ──────────────────────────────────────────────────────────────
// Type exports
// ──────────────────────────────────────────────────────────────

export type UpsertRiskQuantConfigInput = z.infer<
  typeof upsertRiskQuantConfigSchema
>;
export type TriggerVarCalculationInput = z.infer<
  typeof triggerVarCalculationSchema
>;
export type CreateRiskAppetiteThresholdInput = z.infer<
  typeof createRqRiskAppetiteThresholdSchema
>;
export type CreateSensitivityAnalysisInput = z.infer<
  typeof createSensitivityAnalysisSchema
>;
export type CreateRiskExecutiveSummaryInput = z.infer<
  typeof createRiskExecutiveSummarySchema
>;
export type ExportBoardPresentationInput = z.infer<
  typeof exportBoardPresentationSchema
>;
