// Integration test against a REAL PostgreSQL.
//
// [OP-404] Applying a template pack queued an import job that the worker
// could only fail: template_pack_item was never filled. A pack's content is
// now the requirement level of its framework catalog; the job creates one
// control per requirement, linked to the catalog entry, and skips the ones
// the organisation already has.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database;
// skipped otherwise, like the other *.db.test.ts files in this package.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

const ISO_CATALOG = "c0000000-0000-0000-0000-270010000006";

suite("import-job-processor against PostgreSQL (OP-404)", () => {
  let sql: ReturnType<typeof postgres>;
  let job: typeof import("../../src/crons/import-job-processor");
  let orgId: string;
  let userId: string;
  let seeded = false;
  let expectedCodes: string[] = [];
  const suffix = Date.now();

  async function queue(packKey: string): Promise<string> {
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO import_job (org_id, entity_type, source, file_name, file_size,
                              mime_type, template_pack_id, status, created_by)
      SELECT ${orgId}::uuid, 'template_pack', 'template_pack', 'pack', 0,
             'application/x-template-pack', p.id, 'pending', ${userId}::uuid
        FROM template_pack p WHERE p.key = ${packKey}
      RETURNING id`;
    return row!.id;
  }

  async function jobRow(id: string) {
    const [row] = await sql<
      {
        status: string;
        processed_items: number;
        total_items: number;
        error_log: unknown;
      }[]
    >`SELECT status, processed_items, total_items, error_log FROM import_job WHERE id = ${id}::uuid`;
    return row!;
  }

  beforeAll(async () => {
    sql = postgres(URL!, { max: 4 });
    job = await import("../../src/crons/import-job-processor");

    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Template Pack Test Org " + suffix}, ${"TPK" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org.id;
    const [u] = await sql<{ id: string }[]>`
      INSERT INTO "user" (email, name, password_hash)
      VALUES (${`op404-${suffix}@test.dev`}, 'OP404 admin', 'x') RETURNING id`;
    userId = u.id;

    // A database without the catalog seeds gets a small outline: fixed ids,
    // the same rows as the route test (template-packs-rls.test.ts), never
    // deleted, so two suites on one database cannot pull it from each other.
    const [{ n }] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM catalog_entry WHERE catalog_id = ${ISO_CATALOG}::uuid`;
    seeded = n > 5;
    if (!seeded) {
      await sql.unsafe(`
        INSERT INTO catalog (id, name, catalog_type, scope, source)
        VALUES ('c0000000-0000-0000-0000-270010000006', 'ISO/IEC 27001:2022 Annex A', 'control', 'platform', 'test')
        ON CONFLICT (id) DO NOTHING;
        INSERT INTO catalog_entry (id, catalog_id, code, name, level, sort_order, status) VALUES
          ('c0000000-0404-4000-8000-000000000001', 'c0000000-0000-0000-0000-270010000006', 'A.5', 'Organizational controls', 0, 500, 'active'),
          ('c0000000-0404-4000-8000-000000000002', 'c0000000-0000-0000-0000-270010000006', 'A.5.1', 'Policies for information security', 1, 501, 'active'),
          ('c0000000-0404-4000-8000-000000000003', 'c0000000-0000-0000-0000-270010000006', 'A.5.2', 'Information security roles', 1, 502, 'active'),
          ('c0000000-0404-4000-8000-000000000004', 'c0000000-0000-0000-0000-270010000006', 'A.6', 'People controls', 0, 600, 'active'),
          ('c0000000-0404-4000-8000-000000000005', 'c0000000-0000-0000-0000-270010000006', 'A.6.1', 'Screening', 1, 601, 'active')
        ON CONFLICT (id) DO NOTHING;`);
    }
    const { db, templatePackEntries } = await import("@grc/db");
    expectedCodes = (await templatePackEntries(db, "iso27001")).map(
      (e) => e.code ?? "",
    );
  }, 180_000);

  afterAll(async () => {
    if (!URL) return;
    await sql`SET session_replication_role = 'replica'`;
    for (const table of ["control", "work_item", "import_job", "audit_log"]) {
      await sql.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
    }
    await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
    await sql`DELETE FROM "user" WHERE id = ${userId}::uuid`;
    await sql`SET session_replication_role = 'origin'`;
    await sql.end({ timeout: 5 });
  }, 180_000);

  it("takes the requirements, not the chapters, of the catalog", () => {
    if (seeded) {
      // The seeded ISO/IEC 27001:2022 Annex A has 93 controls.
      expect(expectedCodes).toHaveLength(93);
    } else {
      expect(expectedCodes).toEqual(["A.5.1", "A.5.2", "A.6.1"]);
    }
  });

  it("creates one control per requirement, linked to the catalog entry", async () => {
    const id = await queue("iso27001");
    await job.processImportJobs();
    const row = await jobRow(id);
    expect(row.status).toBe("completed");
    expect(row.processed_items).toBe(expectedCodes.length);
    const controls = await sql<
      {
        source_library_ref: string;
        tags: string[];
        catalog_entry_id: string | null;
      }[]
    >`
      SELECT source_library_ref, tags, catalog_entry_id FROM control
       WHERE org_id = ${orgId}::uuid ORDER BY source_library_ref`;
    expect(controls.map((c) => c.source_library_ref)).toEqual(
      [...expectedCodes].sort(),
    );
    expect(
      controls.every(
        (c) => c.catalog_entry_id && c.tags.includes("type-to-review"),
      ),
    ).toBe(true);
  });

  it("adds nothing when the pack is applied again", async () => {
    const id = await queue("iso27001");
    await job.processImportJobs();
    const row = await jobRow(id);
    expect(row).toMatchObject({ status: "completed", processed_items: 0 });
    const [{ n }] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM control WHERE org_id = ${orgId}::uuid`;
    expect(n).toBe(expectedCodes.length);
  });

  it("fails a pack without content instead of completing it empty", async () => {
    const id = await queue("marisk");
    await job.processImportJobs();
    expect((await jobRow(id)).status).toBe("failed");
  });
});
