// Integration test against a REAL PostgreSQL.
//
// [OP-416] Every evidence review job failed with "not implemented". The
// review is rule-based now: each evidence item of the controls in scope is
// graded, and controls without evidence or with only outdated evidence
// become gaps.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database;
// skipped otherwise, like the other *.db.test.ts files in this package.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

suite("evidence review processor against PostgreSQL (OP-416)", () => {
  let sql: ReturnType<typeof postgres>;
  let orgId = "";
  let userId = "";
  let jobId = "";
  const ctl: Record<string, string> = {};
  const suffix = Date.now();

  beforeAll(async () => {
    sql = postgres(URL!, { max: 4 });
    const { processEvidenceReviewJobs } =
      await import("../../src/crons/evidence-review-processor");
    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Evidence Review Org " + suffix}, ${"ERV" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org!.id;
    const [user] = await sql<{ id: string }[]>`
      INSERT INTO "user" (email, name, password_hash)
      VALUES (${`op416-${suffix}@test.dev`}, 'OP416 reviewer', 'x') RETURNING id`;
    userId = user!.id;

    const control = async (title: string, frequency: string) => {
      const [c] = await sql<{ id: string }[]>`
        INSERT INTO control (org_id, title, control_type, frequency)
        VALUES (${orgId}::uuid, ${title}, 'preventive', ${frequency})
        RETURNING id`;
      return c!.id;
    };
    ctl.access = await control("Quarterly access review", "quarterly");
    ctl.backup = await control("Annual restore test", "annually");
    ctl.patch = await control("Monthly patch report", "monthly");

    const evidence = async (controlId: string, file: string, days: number) => {
      await sql`
        INSERT INTO evidence (org_id, entity_type, entity_id, category, file_name,
          file_path, file_size, mime_type, description, uploaded_by, created_at)
        VALUES (${orgId}::uuid, 'control', ${controlId}::uuid, 'report', ${file},
          ${"evidence/" + file}, 42000, 'application/pdf',
          'Signed report of the latest execution of the control',
          ${userId}::uuid, now() - make_interval(days => ${days}))`;
    };
    await evidence(ctl.access, "access-review-q3.pdf", 20);
    await evidence(ctl.patch, "patch-report-march.pdf", 200);

    const [job] = await sql<{ id: string }[]>`
      INSERT INTO evidence_review_job (org_id, name, scope, status, created_by)
      VALUES (${orgId}::uuid, 'OP416 review', 'all', 'pending', ${userId}::uuid)
      RETURNING id`;
    jobId = job!.id;

    await processEvidenceReviewJobs();
  }, 180_000);

  afterAll(async () => {
    if (!URL) return;
    if (orgId) {
      await sql`SET session_replication_role = 'replica'`;
      for (const table of [
        "evidence_review_gap",
        "evidence_review_result",
        "evidence_review_job",
        "evidence",
        "control",
        "audit_log",
      ]) {
        await sql.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
      }
      await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
      if (userId) await sql`DELETE FROM "user" WHERE id = ${userId}::uuid`;
      await sql`SET session_replication_role = 'origin'`;
    }
    await sql.end({ timeout: 5 });
  }, 180_000);

  it("completes the job with what it reviewed", async () => {
    const [job] = await sql<
      {
        status: string;
        reviewed: number;
        compliant: number;
        nonCompliant: number;
        gaps: number;
        model: string;
      }[]
    >`
      SELECT status, reviewed_artifacts AS reviewed,
             compliant_artifacts AS compliant,
             non_compliant_artifacts AS "nonCompliant",
             gaps_identified AS gaps, model
        FROM evidence_review_job WHERE id = ${jobId}::uuid`;
    expect(job).toEqual({
      status: "completed",
      reviewed: 2,
      compliant: 1,
      nonCompliant: 1,
      gaps: 2,
      model: "rules-v1",
    });
  });

  it("grades each evidence item against its control", async () => {
    const rows = await sql<{ controlId: string; classification: string }[]>`
      SELECT control_id AS "controlId", classification
        FROM evidence_review_result WHERE job_id = ${jobId}::uuid`;
    const byControl = Object.fromEntries(
      rows.map((r) => [r.controlId, r.classification]),
    );
    expect(byControl[ctl.access!]).toBe("compliant");
    // 200 days old for a monthly control: older than two periods.
    expect(byControl[ctl.patch!]).toBe("non_compliant");
  });

  it("reports missing and outdated evidence as gaps", async () => {
    const gaps = await sql<{ controlId: string; gapType: string }[]>`
      SELECT control_id AS "controlId", gap_type AS "gapType"
        FROM evidence_review_gap WHERE job_id = ${jobId}::uuid`;
    expect(
      Object.fromEntries(gaps.map((g) => [g.controlId, g.gapType])),
    ).toEqual({ [ctl.backup!]: "missing_evidence", [ctl.patch!]: "outdated" });
  });
});
