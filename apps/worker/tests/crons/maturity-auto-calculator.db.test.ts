// Integration test against a REAL PostgreSQL.
//
// [OP-359] The maturity auto-calculator set a model's current level from the
// latest assessment with status "completed". "approved" is the status that
// follows "completed", so the moment an assessment was approved it dropped out
// and the model fell back to an older one. A mocked `@grc/db` ignores the
// WHERE clause, so only a real database shows the difference.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database;
// skipped otherwise, like the other *.db.test.ts files in this package.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

suite("maturity-auto-calculator against PostgreSQL (OP-359)", () => {
  let sql: ReturnType<typeof postgres>;
  let processMaturityAutoCalculator: typeof import("../../src/crons/maturity-auto-calculator").processMaturityAutoCalculator;
  let orgId: string;
  let modelId: string;
  const suffix = Date.now();

  beforeAll(async () => {
    sql = postgres(URL!, { max: 4 });
    ({ processMaturityAutoCalculator } =
      await import("../../src/crons/maturity-auto-calculator"));

    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Maturity Test Org " + suffix}, ${"MAT" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org.id;

    const [model] = await sql<{ id: string }[]>`
      INSERT INTO maturity_model (org_id, module_key, current_level, auto_calculated)
      VALUES (${orgId}::uuid, 'isms', 'initial', true)
      RETURNING id`;
    modelId = model.id;

    // Older and completed: score 2.8 -> "defined".
    await sql`
      INSERT INTO maturity_assessment (org_id, module_key, status, overall_score, created_at)
      VALUES (${orgId}::uuid, 'isms', 'completed', 2.8, now() - interval '200 days')`;
    // Newer and approved: score 3.8 -> "quantitatively_managed".
    await sql`
      INSERT INTO maturity_assessment (org_id, module_key, status, overall_score, created_at)
      VALUES (${orgId}::uuid, 'isms', 'approved', 3.8, now() - interval '10 days')`;
  }, 180_000);

  afterAll(async () => {
    if (!URL) return;
    await sql`SET session_replication_role = 'replica'`;
    await sql`DELETE FROM maturity_assessment WHERE org_id = ${orgId}::uuid`;
    await sql`DELETE FROM maturity_model WHERE org_id = ${orgId}::uuid`;
    await sql`DELETE FROM audit_log WHERE org_id = ${orgId}::uuid`;
    await sql`DELETE FROM role_permission WHERE role_id IN (SELECT id FROM custom_role WHERE org_id = ${orgId}::uuid)`;
    await sql`DELETE FROM custom_role WHERE org_id = ${orgId}::uuid`;
    await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
    await sql`SET session_replication_role = 'origin'`;
    await sql.end({ timeout: 5 });
    const { baseClient } = await import("@grc/db");
    await baseClient.end({ timeout: 5 });
  }, 180_000);

  it("takes the level from the latest approved assessment, not an older completed one", async () => {
    await processMaturityAutoCalculator();
    const [row] = await sql<{ current_level: string }[]>`
      SELECT current_level FROM maturity_model WHERE id = ${modelId}::uuid`;
    expect(row.current_level).toBe("quantitatively_managed");
  }, 180_000);
});
