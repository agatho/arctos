// [OP-521] Sensitivity Analysis Runner
//
// POST /risk-quantification/sensitivity stored parameter ranges, and
// nothing ever filled `baseline_var`, `tornado_data`, `waterfall_data` or
// `computed_at`. This runner computes queued analyses (status `pending`)
// with the engine in @grc/shared (computeSensitivity, lib/risk-quant-
// engine.ts): the baseline VaR at the organisation's confidence level, then
// one re-run per parameter at its low and at its high factor (one at a
// time), and the waterfall from the baseline to all parameters at their
// high factor.
//
// Scope and method: those of the linked VaR calculation (its risk
// selection, methodology and iteration count) when there is one, otherwise
// every FAIR risk of the organisation by its configured method. Monte Carlo
// runs are bounded: one analysis performs up to 3n + 1 simulations for n
// parameters, so the iteration count is reduced until the work stays
// within SENSITIVITY_WORK_BUDGET risk draws, but never below 1,000 and
// never above 10,000. The count used is stored with the tornado.
//
// It runs in the worker rather than in the POST because 50 parameters over
// 500 risks are far more simulation than a request should carry.

import { db, riskSensitivityAnalysis, riskVarCalculation } from "@grc/db";
import {
  computeSensitivity,
  createSensitivityAnalysisSchema,
  type SensitivityParameter,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { claimRow } from "../lib/job-runtime";
import { loadFairRisks, loadQuantConfig } from "../lib/risk-quant-inputs";

const SENSITIVITY_MAX_ITERATIONS = 10_000;
const SENSITIVITY_MIN_ITERATIONS = 1_000;
const SENSITIVITY_WORK_BUDGET = 30_000_000;

interface SensitivityRunnerResult {
  queued: number;
  completed: number;
  failed: number;
}

const scenariosSchema = createSensitivityAnalysisSchema.shape.scenariosJson;

/** The iteration count of one analysis (see the head of this file). */
function boundedIterations(
  requested: number,
  riskCount: number,
  parameterCount: number,
): number {
  const runs = 3 * parameterCount + 1;
  const affordable = Math.floor(
    SENSITIVITY_WORK_BUDGET / Math.max(1, riskCount * runs),
  );
  return Math.max(
    SENSITIVITY_MIN_ITERATIONS,
    Math.min(requested, SENSITIVITY_MAX_ITERATIONS, affordable),
  );
}

export const processSensitivityAnalysisRunner = withCronInstrumentation(
  "sensitivity-analysis-runner",
  async (): Promise<SensitivityRunnerResult> => {
    const result: SensitivityRunnerResult = {
      queued: 0,
      completed: 0,
      failed: 0,
    };

    const pending = await db
      .select()
      .from(riskSensitivityAnalysis)
      .where(eq(riskSensitivityAnalysis.status, "pending"))
      .limit(5);
    result.queued = pending.length;

    for (const analysis of pending) {
      const claimed = await claimRow({
        table: "risk_sensitivity_analysis",
        id: analysis.id,
        expectedStatus: "pending",
        nextStatus: "running",
        touchColumns: [],
      });
      if (!claimed) continue;

      try {
        const parsed = scenariosSchema.safeParse(analysis.scenariosJson);
        if (!parsed.success) {
          throw new Error(
            "the parameters are not ones the engine knows (lef, lm, lef_range, lm_range with factors from 0 to 100, low <= high)",
          );
        }
        const parameters: SensitivityParameter[] = parsed.data;

        const config = await loadQuantConfig(analysis.orgId);
        let methodology = config.methodology;
        let iterations = config.defaultIterations;
        let riskIds: string[] | null = null;
        if (analysis.varCalculationId) {
          const [calc] = await db
            .select({
              methodology: riskVarCalculation.methodology,
              iterations: riskVarCalculation.iterations,
              riskIds: riskVarCalculation.riskIds,
            })
            .from(riskVarCalculation)
            .where(
              and(
                eq(riskVarCalculation.id, analysis.varCalculationId),
                eq(riskVarCalculation.orgId, analysis.orgId),
              ),
            );
          if (!calc) throw new Error("the linked VaR calculation is gone");
          methodology = calc.methodology;
          iterations = calc.iterations;
          riskIds = calc.riskIds ?? null;
        }

        const risks = await loadFairRisks(analysis.orgId, riskIds);
        if (typeof risks === "string") throw new Error(risks);
        if (risks.length === 0) {
          throw new Error("no risk in scope has FAIR parameters");
        }

        const computed = computeSensitivity(risks, parameters, {
          methodology,
          iterations: boundedIterations(
            iterations,
            risks.length,
            parameters.length,
          ),
          seed: analysis.id,
          confidenceLevel: config.confidenceLevel,
        });

        await db
          .update(riskSensitivityAnalysis)
          .set({
            status: "completed",
            baselineVar: computed.baselineVar.toFixed(2),
            tornadoData: computed.tornado,
            waterfallData: computed.waterfall,
            computedAt: new Date(),
            error: null,
          })
          .where(eq(riskSensitivityAnalysis.id, analysis.id));
        result.completed++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await db
          .update(riskSensitivityAnalysis)
          .set({ status: "failed", error: message })
          .where(eq(riskSensitivityAnalysis.id, analysis.id));
        result.failed++;
      }
    }

    return result;
  },
);
