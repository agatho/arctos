// Sprint 79: VaR Calculation Runner
// Processes queued VaR calculations.
//
// [OP-521] The runner used to simulate every FAIR risk of the organisation
// with Monte Carlo, whatever the calculation asked for: its methodology and
// its risk selection changed nothing. It now computes over the stored
// selection (`risk_ids`; NULL means every FAIR risk) by the stored method
// (`monte_carlo` or the analytical `fair`), through the engine in
// @grc/shared (lib/risk-quant-engine.ts, which documents both algorithms),
// seeded with the calculation id so a result can be reproduced. It also
// fills the histogram, the loss exceedance curve and the per-risk
// contributions, which the table carried and nothing wrote.

import { db, riskVarCalculation } from "@grc/db";
import { computeVar } from "@grc/shared";
import { eq } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { claimRow } from "../lib/job-runtime";
import { loadFairRisks } from "../lib/risk-quant-inputs";

interface VarCalculationRunnerResult {
  queued: number;
  completed: number;
  failed: number;
}

export const processVarCalculationRunner = withCronInstrumentation(
  "var-calculation-runner",
  async (): Promise<VarCalculationRunnerResult> => {
    const result: VarCalculationRunnerResult = {
      queued: 0,
      completed: 0,
      failed: 0,
    };

    // Get pending calculations
    const pending = await db
      .select()
      .from(riskVarCalculation)
      .where(eq(riskVarCalculation.status, "pending"))
      .limit(5);

    result.queued = pending.length;

    for (const calc of pending) {
      // [WP9 · S10-09] Guarded claim: the unconditional `SET
      // status='running'` let two workers compute — and later persist —
      // the same VaR calculation twice.
      const claimed = await claimRow({
        table: "risk_var_calculation",
        id: calc.id,
        expectedStatus: "pending",
        nextStatus: "running",
        touchColumns: [],
      });
      if (!claimed) continue;

      try {
        const risks = await loadFairRisks(calc.orgId, calc.riskIds ?? null);
        if (typeof risks === "string") throw new Error(risks);

        const r = computeVar(risks, {
          methodology: calc.methodology,
          iterations: calc.iterations,
          seed: calc.id,
        });

        await db
          .update(riskVarCalculation)
          .set({
            status: "completed",
            riskCount: r.riskCount,
            varP50: r.varP50.toFixed(2),
            varP75: r.varP75.toFixed(2),
            varP90: r.varP90.toFixed(2),
            varP95: r.varP95.toFixed(2),
            varP99: r.varP99.toFixed(2),
            expectedLoss: r.expectedLoss.toFixed(2),
            standardDeviation: r.standardDeviation.toFixed(2),
            histogram: r.histogram,
            lossExceedance: r.lossExceedance,
            riskContributions: r.riskContributions,
            computedAt: new Date(),
            error: null,
          })
          .where(eq(riskVarCalculation.id, calc.id));

        result.completed++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await db
          .update(riskVarCalculation)
          .set({ status: "failed", error: message })
          .where(eq(riskVarCalculation.id, calc.id));
        result.failed++;
      }
    }

    return result;
  },
);
