// Sprint 85: Simulation Runner Worker
//
// [ARCTOS-FULL-2026-08-31 / WP9 · S10-15, S10-09]
//
// The removed block wrote, under the comment "Insert placeholder results":
//
//     meanValue:   String(Math.random() * 1000000),
//     medianValue: String(Math.random() *  900000),
//     p5Value:     String(Math.random() *  200000),
//     p95Value:    String(Math.random() * 1800000),
//     unit: "EUR",
//
// and then set the run and its scenario to `completed`. Those are
// Monte-Carlo / value-at-risk figures denominated in euros: a risk
// committee reading `simulation_run_result` sees a p95 loss estimate that
// came out of a random number generator, on a run marked completed, with
// nothing in the record suggesting otherwise. WP9 replaced it with a
// refusal.
//
// [OP-405] Runs of scenarios of type monte_carlo are computed now
// (@grc/shared/monte-carlo: annual loss from the scenario parameters
// "frequency" and "impact", seeded with the run id). The results are the
// annual loss, the event count and the value at risk at the run's
// confidence level. Other simulation types have no model and fail with
// that reason; the run route refuses to start them.
//
// Concurrency (S10-09): a run is created as `running` and the status enum
// has no "claimed" value, so each run is computed inside a transaction that
// holds its row with FOR UPDATE SKIP LOCKED and only proceeds while it is
// still `running`: two workers never compute the same run.

import { db, simulationRun, simulationRunResult } from "@grc/db";
import { monteCarloInput, simulateAnnualLoss } from "@grc/shared";
import { eq, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { createRunReport } from "../lib/job-runtime";

const MAX_ITERATIONS = 200_000;

interface LockedRun {
  id: string;
  org_id: string;
  scenario_id: string;
  iterations: number;
  confidence_level: string | null;
  simulation_type: string | null;
}

export const processSimulationRunner = withCronInstrumentation(
  "simulation-runner",
  async (): Promise<{
    runsProcessed: number;
    runsCompleted: number;
    runsFailed: number;
    ok: boolean;
    failed: number;
    errors: string[];
  }> => {
    const report = createRunReport("simulation-runner");
    const pendingRuns = await db
      .select({ id: simulationRun.id })
      .from(simulationRun)
      .where(eq(simulationRun.status, "running"))
      .limit(25);

    let runsCompleted = 0;
    let runsFailed = 0;
    for (const { id } of pendingRuns) {
      try {
        const outcome = await db.transaction(async (tx) => {
          const [run] = (await tx.execute(sql`
            SELECT r.id, r.org_id, r.scenario_id, r.iterations,
                   r.confidence_level::text AS confidence_level,
                   s.simulation_type::text AS simulation_type
              FROM simulation_run r
              LEFT JOIN scenario_engine_scenario s ON s.id = r.scenario_id
             WHERE r.id = ${id} AND r.status = 'running'
               FOR UPDATE OF r SKIP LOCKED
          `)) as unknown as LockedRun[];
          if (!run) return "skipped" as const;
          await tx.execute(
            sql`SELECT set_config('app.current_org_id', ${run.org_id}, true)`,
          );
          const started = Date.now();
          const fail = async (message: string) => {
            await tx
              .update(simulationRun)
              .set({
                status: "failed",
                errorMessage: message,
                durationMs: Date.now() - started,
                completedAt: new Date(),
              })
              .where(eq(simulationRun.id, run.id));
            await tx.execute(sql`
              UPDATE scenario_engine_scenario SET status = 'failed', updated_at = now()
               WHERE id = ${run.scenario_id} AND org_id = ${run.org_id}`);
            return "failed" as const;
          };

          if (run.simulation_type !== "monte_carlo") {
            return fail(
              `Simulation type "${run.simulation_type ?? "unknown"}" has no model in ` +
                `this build; only monte_carlo is computed. No result was recorded.`,
            );
          }
          const params = (await tx.execute(sql`
            SELECT parameter_key AS "parameterKey", min_value AS "minValue",
                   max_value AS "maxValue", default_value AS "defaultValue",
                   distribution, unit
              FROM simulation_parameter
             WHERE scenario_id = ${run.scenario_id} AND org_id = ${run.org_id}
          `)) as unknown as Parameters<typeof monteCarloInput>[0];
          const input = monteCarloInput(params);
          if (typeof input === "string") {
            return fail(`The scenario cannot be simulated: ${input}.`);
          }
          const iterations = Math.min(
            Math.max(Math.trunc(run.iterations || 0), 100),
            MAX_ITERATIONS,
          );
          // confidence_level is stored in percent (startSimulationRunSchema:
          // 50 to 99.99, default 95).
          const percent = Number(run.confidence_level ?? 95);
          const confidence =
            percent > 0 && percent < 100 ? percent / 100 : 0.95;
          const result = simulateAnnualLoss(
            input,
            iterations,
            confidence,
            run.id,
          );
          const unit = input.impact.unit;
          const row = (
            metricKey: string,
            metricName: string,
            m: (typeof result)["annualLoss"],
            u: string | null,
          ) => ({
            orgId: run.org_id,
            runId: run.id,
            metricKey,
            metricName,
            meanValue: String(m.mean),
            medianValue: String(m.median),
            p5Value: String(m.p5),
            p95Value: String(m.p95),
            minValue: String(m.min),
            maxValue: String(m.max),
            stdDev: String(m.stdDev),
            histogramJson: m.histogram,
            unit: u,
          });
          await tx.insert(simulationRunResult).values([
            row("annual_loss", "Annual loss", result.annualLoss, unit),
            row("event_count", "Loss events per year", result.eventCount, null),
            {
              orgId: run.org_id,
              runId: run.id,
              metricKey: "value_at_risk",
              metricName: `Value at risk (${Math.round(confidence * 1000) / 10} %)`,
              meanValue: String(result.valueAtRisk),
              unit,
            },
          ]);
          await tx
            .update(simulationRun)
            .set({
              status: "completed",
              iterations,
              durationMs: Date.now() - started,
              completedAt: new Date(),
              errorMessage: null,
            })
            .where(eq(simulationRun.id, run.id));
          await tx.execute(sql`
            UPDATE scenario_engine_scenario SET status = 'completed', updated_at = now()
             WHERE id = ${run.scenario_id} AND org_id = ${run.org_id}`);
          return "completed" as const;
        });
        if (outcome === "completed") runsCompleted++;
        // A run the scenario cannot support is recorded on the run itself;
        // it is not a failure of this job.
        if (outcome === "failed") runsFailed++;
      } catch (err) {
        report.fail(`run ${id}`, err);
      }
    }

    return report.toResult({
      runsProcessed: pendingRuns.length,
      runsCompleted,
      runsFailed,
    });
  },
);
