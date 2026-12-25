import { z } from "zod";
import { ASSET_EXPOSURES } from "../attack-paths";

// Sprint 31: Regulatory Simulator + Attack Path Visualization Zod schemas

// ──────────────────────────────────────────────────────────────
// Enums
// ──────────────────────────────────────────────────────────────

export const simulationScenarioTypeValues = [
  "add_requirement",
  "tighten",
  "shorten_deadline",
  "add_reporting",
] as const;

// ──────────────────────────────────────────────────────────────
// Simulation Schemas
// ──────────────────────────────────────────────────────────────

export const runRegulatorySimulationSchema = z.object({
  regulationName: z.string().min(1).max(200),
  scenarioType: z.enum(simulationScenarioTypeValues),
  parameters: z.record(z.string(), z.unknown()),
});

// [OP-378] What each scenario needs. The route computed nothing from the
// parameters (it ignored them) and returned a fixed score of 78.5 with a
// fixed gap list per scenario type. A simulation is now run against one
// framework (a catalog) and the organisation's controls mapped to its
// requirements; the day rate and the effort assumed per gap are inputs,
// never constants of the code.
const effortValue = z.enum(["S", "M", "L", "XL"]);
const simulationBaseParameters = z.object({
  catalogId: z.string().guid(),
  dayRate: z.number().positive().max(100000),
  effortPerGap: effortValue.default("M"),
});
const newRequirements = z
  .array(
    z.object({
      title: z.string().min(1).max(500),
      effort: effortValue.optional(),
    }),
  )
  .min(1)
  .max(50);

export const simulationParametersSchemas = {
  // New obligations that no control covers yet.
  add_requirement: simulationBaseParameters.extend({
    requirements: newRequirements,
  }),
  // New reporting duties; same mechanics as add_requirement.
  add_reporting: simulationBaseParameters.extend({
    requirements: newRequirements,
  }),
  // Stricter reading: a requirement counts as covered only by a control
  // whose status is "effective", not by one that is merely designed or
  // implemented.
  tighten: simulationBaseParameters,
  // The open gaps of the framework must be closed within this many months.
  shorten_deadline: simulationBaseParameters.extend({
    deadlineMonths: z.number().int().min(1).max(60),
  }),
} as const;

export const simulationGapSchema = z.object({
  requirement: z.string().max(1000),
  missingControl: z.string().max(500),
  effort: z.enum(["S", "M", "L", "XL"]),
  estimatedCost: z.number().min(0),
});

export const timelineMilestoneSchema = z.object({
  milestone: z.string().max(500),
  deadline: z.string().max(50),
  status: z.enum(["pending", "at_risk", "in_progress", "completed"]),
});

export const simulationCompareSchema = z.object({
  ids: z.array(z.string().guid()).length(2),
});

// ──────────────────────────────────────────────────────────────
// Attack Path Schemas
// ──────────────────────────────────────────────────────────────

export const computeAttackPathsSchema = z.object({
  maxDepth: z.number().int().min(1).max(20).optional().default(10),
  minRiskScore: z.number().min(0).max(100).optional(),
});

export const attackPathCompareSchema = z.object({
  beforeBatchId: z.string().guid(),
  afterBatchId: z.string().guid(),
});

// [OP-408] Attack surface of an asset and the connections between assets.
export const assetAttackSurfaceSchema = z
  .object({
    exposure: z.enum(ASSET_EXPOSURES).nullable(),
    isCrownJewel: z.boolean(),
  })
  .partial()
  .refine((v) => v.exposure !== undefined || v.isCrownJewel !== undefined, {
    message: "exposure or isCrownJewel is required",
  });

export const assetConnectionSchema = z.object({
  targetAssetId: z.string().guid(),
});
