// Integration test against a REAL PostgreSQL.
//
// [OP-366] Three of the ten certification readiness checks were hardcoded in
// both the readiness route and this weekly snapshot job: "significant
// findings closed" and "risk treatment plan current" always passed,
// "awareness training documented" always failed. Every snapshot therefore
// recorded three results nobody had measured. Both now use
// evaluateCertReadinessChecks from @grc/db, which reads the data.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database;
// skipped otherwise, like the other *.db.test.ts files in this package.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

type Check = { id: string; passed: boolean; details?: string };

suite("cert-readiness-snapshot against PostgreSQL (OP-366)", () => {
  let sql: ReturnType<typeof postgres>;
  let processCertReadinessSnapshot: typeof import("../../src/crons/cert-readiness-snapshot").processCertReadinessSnapshot;
  let orgId: string;
  let userId: string;
  let riskId: string;
  let catalogId: string | undefined;
  const suffix = Date.now();

  async function latestChecks(): Promise<Record<string, Check>> {
    const [row] = await sql<{ checks_json: Check[] }[]>`
      SELECT checks_json FROM certification_readiness_snapshot
       WHERE org_id = ${orgId}::uuid ORDER BY created_at DESC, id DESC LIMIT 1`;
    return Object.fromEntries(row.checks_json.map((c) => [c.id, c]));
  }

  beforeAll(async () => {
    sql = postgres(URL!, { max: 4 });
    ({ processCertReadinessSnapshot } =
      await import("../../src/crons/cert-readiness-snapshot"));

    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Cert Readiness Test Org " + suffix}, ${"CRS" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org.id;
    const [u] = await sql<{ id: string }[]>`
      INSERT INTO "user" (email, name, password_hash)
      VALUES (${"op366-" + suffix + "@test.dev"}, 'OP366 User', 'x') RETURNING id`;
    userId = u.id;

    // An open significant nonconformity.
    await sql`
      INSERT INTO finding (org_id, title, severity, status)
      VALUES (${orgId}::uuid, 'Backups not tested', 'significant_nonconformity', 'identified')`;
    // An assessed risk with no treatment and no acceptance.
    const [r] = await sql<{ id: string }[]>`
      INSERT INTO risk (org_id, title, risk_category, risk_source, status)
      VALUES (${orgId}::uuid, 'Ransomware', 'cyber', 'isms', 'assessed') RETURNING id`;
    riskId = r.id;
    // A mandatory awareness course, completed by its only enrollee last month.
    const [c] = await sql<{ id: string }[]>`
      INSERT INTO academy_course (org_id, course_type, title, is_mandatory)
      VALUES (${orgId}::uuid, 'info_security', 'Security basics', true) RETURNING id`;
    await sql`
      INSERT INTO academy_enrollment (org_id, user_id, course_id, status, completed_at)
      VALUES (${orgId}::uuid, ${userId}::uuid, ${c.id}::uuid, 'completed', now() - interval '30 days')`;
  }, 180_000);

  afterAll(async () => {
    if (!URL) return;
    await sql`SET session_replication_role = 'replica'`;
    for (const table of [
      "certification_readiness_snapshot",
      "academy_enrollment",
      "academy_course",
      "risk_treatment",
      "risk",
      "soa_entry",
      "finding",
      "audit_log",
    ]) {
      await sql.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
    }
    await sql`DELETE FROM role_permission WHERE role_id IN (SELECT id FROM custom_role WHERE org_id = ${orgId}::uuid)`;
    await sql`DELETE FROM custom_role WHERE org_id = ${orgId}::uuid`;
    if (catalogId)
      await sql`DELETE FROM control_catalog WHERE id = ${catalogId}::uuid`;
    await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
    await sql`DELETE FROM "user" WHERE id = ${userId}::uuid`;
    await sql`SET session_replication_role = 'origin'`;
    await sql.end({ timeout: 5 });
    const { baseClient } = await import("@grc/db");
    await baseClient.end({ timeout: 5 });
  }, 180_000);

  it("records the three formerly hardcoded checks from the data", async () => {
    await processCertReadinessSnapshot();
    const checks = await latestChecks();
    expect(checks.findings_closed!.passed).toBe(false);
    expect(checks.risk_treatment!.passed).toBe(false);
    expect(checks.awareness!.passed).toBe(true);
  }, 180_000);

  it("passes once the finding is closed and the risk has a treatment", async () => {
    await sql`UPDATE finding SET status = 'closed' WHERE org_id = ${orgId}::uuid`;
    await sql`
      INSERT INTO risk_treatment (org_id, risk_id, description, status)
      VALUES (${orgId}::uuid, ${riskId}::uuid, 'Immutable offline backup', 'in_progress')`;
    await processCertReadinessSnapshot();
    const checks = await latestChecks();
    expect(checks.findings_closed!.passed).toBe(true);
    expect(checks.risk_treatment!.passed).toBe(true);
  }, 180_000);

  it("[OP-459] counts the SoA complete only when every applicable control is addressed", async () => {
    // soa_entry.catalog_entry_id references control_catalog_entry in the
    // database (migration 0014), whatever the Drizzle import name suggests.
    const [cat] = await sql<{ id: string }[]>`
      INSERT INTO control_catalog (name, source)
      VALUES (${"OP-459 catalogue " + suffix}, 'test') RETURNING id`;
    catalogId = cat.id;
    const entries = await sql<{ id: string }[]>`
      INSERT INTO control_catalog_entry (catalog_id, code, title_de, level)
      VALUES (${catalogId}::uuid, 'A.1', 'First', 1), (${catalogId}::uuid, 'A.2', 'Second', 1)
      RETURNING id`;
    await sql`
      INSERT INTO soa_entry (org_id, catalog_entry_id, applicability, implementation)
      VALUES (${orgId}::uuid, ${entries[0].id}::uuid, 'applicable', 'implemented'),
             (${orgId}::uuid, ${entries[1].id}::uuid, 'applicable', 'planned')`;
    await processCertReadinessSnapshot();
    expect((await latestChecks()).soa_complete!.passed).toBe(false);

    await sql`UPDATE soa_entry SET implementation = 'partially_implemented' WHERE org_id = ${orgId}::uuid AND implementation = 'planned'`;
    await processCertReadinessSnapshot();
    expect((await latestChecks()).soa_complete!.passed).toBe(true);
  }, 180_000);
});
