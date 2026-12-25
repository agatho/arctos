// Integration test against a REAL PostgreSQL.
//
// [OP-405] The simulation runner refused every run since WP9. Runs of
// monte_carlo scenarios are computed now from the scenario parameters
// "frequency" and "impact"; other types fail with the reason, never with an
// invented figure.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database;
// skipped otherwise, like the other *.db.test.ts files in this package.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

suite("simulation runner against PostgreSQL (OP-405)", () => {
  let sql: ReturnType<typeof postgres>;
  let run: typeof import("../../src/crons/simulation-runner").processSimulationRunner;
  let orgId: string;
  const runs: Record<string, string> = {};
  const suffix = Date.now();

  async function scenario(type: string): Promise<string> {
    const [s] = await sql<{ id: string }[]>`
      INSERT INTO scenario_engine_scenario (org_id, simulation_type, name, status)
      VALUES (${orgId}::uuid, ${type}, ${"OP405 " + type}, 'running') RETURNING id`;
    return s!.id;
  }

  beforeAll(async () => {
    sql = postgres(URL!, { max: 4 });
    ({ processSimulationRunner: run } =
      await import("../../src/crons/simulation-runner"));
    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Simulation Test Org " + suffix}, ${"SIM" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org.id;

    const mc = await scenario("monte_carlo");
    await sql`
      INSERT INTO simulation_parameter (org_id, scenario_id, parameter_key, display_name,
                                        min_value, default_value, max_value, distribution, unit) VALUES
        (${orgId}::uuid, ${mc}::uuid, 'frequency', 'Events per year', NULL, 2, NULL, 'fixed', 'per year'),
        (${orgId}::uuid, ${mc}::uuid, 'impact', 'Loss per event', NULL, 1000, NULL, 'fixed', 'EUR')`;
    const [r1] = await sql<{ id: string }[]>`
      INSERT INTO simulation_run (org_id, scenario_id, run_number, iterations, confidence_level, status)
      VALUES (${orgId}::uuid, ${mc}::uuid, 1, 20000, 99, 'running') RETURNING id`;
    runs.mc = r1!.id;

    const whatIf = await scenario("what_if");
    const [r2] = await sql<{ id: string }[]>`
      INSERT INTO simulation_run (org_id, scenario_id, run_number, iterations, status)
      VALUES (${orgId}::uuid, ${whatIf}::uuid, 1, 1000, 'running') RETURNING id`;
    runs.whatIf = r2!.id;

    await run();
  }, 180_000);

  afterAll(async () => {
    if (!URL) return;
    await sql`SET session_replication_role = 'replica'`;
    for (const table of [
      "simulation_run_result",
      "simulation_run",
      "simulation_parameter",
      "scenario_engine_scenario",
      "audit_log",
    ]) {
      await sql.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
    }
    await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
    await sql`SET session_replication_role = 'origin'`;
    await sql.end({ timeout: 5 });
  }, 180_000);

  it("computes a monte_carlo run from its parameters", async () => {
    const [r] = await sql<{ status: string; iterations: number }[]>`
      SELECT status, iterations FROM simulation_run WHERE id = ${runs.mc!}::uuid`;
    expect(r).toEqual({ status: "completed", iterations: 20000 });
    const results = await sql<
      { metric_key: string; mean_value: string; unit: string | null }[]
    >`SELECT metric_key, mean_value::text, unit FROM simulation_run_result
       WHERE run_id = ${runs.mc!}::uuid ORDER BY metric_key`;
    expect(results.map((x) => x.metric_key)).toEqual([
      "annual_loss",
      "event_count",
      "value_at_risk",
    ]);
    const loss = Number(results[0]!.mean_value);
    // Two events a year at 1000 each.
    expect(loss).toBeGreaterThan(1900);
    expect(loss).toBeLessThan(2100);
    expect(results[0]!.unit).toBe("EUR");
    // Poisson(2): P(N <= 5) = 0.983, P(N <= 6) = 0.9955 -> the 99 % VaR is
    // six events. The confidence level is stored in percent.
    expect(Number(results[2]!.mean_value)).toBe(6000);
  });

  it("fails a scenario type without a model and records no result", async () => {
    const [r] = await sql<{ status: string; error_message: string }[]>`
      SELECT status, error_message FROM simulation_run WHERE id = ${runs.whatIf!}::uuid`;
    expect(r!.status).toBe("failed");
    expect(r!.error_message).toContain("what_if");
    const [{ n }] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM simulation_run_result WHERE run_id = ${runs.whatIf!}::uuid`;
    expect(n).toBe(0);
  });
});
