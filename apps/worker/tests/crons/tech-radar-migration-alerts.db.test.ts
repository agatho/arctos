// Integration test against a REAL PostgreSQL.
//
// [OP-402] The technology radar migration alerts refused since Welle 6a
// (they had counted candidates as "alerts created" without writing any).
// They now create one migration task per application that still uses a
// technology on the HOLD ring, for the person responsible, and do not
// repeat an open one.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database;
// skipped otherwise, like the other *.db.test.ts files in this package.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

suite("tech radar migration alerts against PostgreSQL (OP-402)", () => {
  let sql: ReturnType<typeof postgres>;
  let job: typeof import("../../src/crons/tech-radar-migration-alerts");
  let orgId: string;
  const users: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const suffix = Date.now();

  beforeAll(async () => {
    sql = postgres(URL!, { max: 4 });
    job = await import("../../src/crons/tech-radar-migration-alerts");

    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Tech Radar Test Org " + suffix}, ${"TRA" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org.id;
    for (const key of ["responsible", "owner", "admin"]) {
      const [u] = await sql<{ id: string }[]>`
        INSERT INTO "user" (email, name, password_hash)
        VALUES (${`op402-${key}-${suffix}@test.dev`}, ${"OP402 " + key}, 'x')
        RETURNING id`;
      users[key] = u.id;
    }
    await sql`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES (${users.admin!}::uuid, ${orgId}::uuid, 'admin')`;

    const app = async (
      name: string,
      responsible: string | null,
      owner: string | null,
    ) => {
      const [r] = await sql<{ id: string }[]>`
        INSERT INTO architecture_element (org_id, name, layer, type, responsible_id, owner)
        VALUES (${orgId}::uuid, ${name}, 'application', 'application', ${responsible}, ${owner})
        RETURNING id`;
      return r.id;
    };
    ids.billing = await app("Billing", users.responsible!, users.owner!);
    ids.crm = await app("CRM", null, users.owner!);
    ids.intranet = await app("Intranet", null, null);
    const tech = async (name: string, ring: string) => {
      const [r] = await sql<{ id: string }[]>`
        INSERT INTO technology_entry (org_id, name, category, quadrant, ring)
        VALUES (${orgId}::uuid, ${name}, 'platform', 'platforms', ${ring})
        RETURNING id`;
      return r.id;
    };
    const legacy = await tech("Legacy runtime", "hold");
    const modern = await tech("Modern runtime", "adopt");
    for (const [t, a] of [
      [legacy, ids.billing],
      [legacy, ids.crm],
      [legacy, ids.intranet],
      [modern, ids.billing],
    ] as const) {
      await sql`
        INSERT INTO technology_application_link (org_id, technology_id, element_id)
        VALUES (${orgId}::uuid, ${t}::uuid, ${a!}::uuid)`;
    }
  }, 180_000);

  // A busy CI database makes the import plus the fixtures take longer than
  // vitest's default 10 s hook timeout; the other *.db.test.ts files allow
  // 60 s. Cleanup runs only for what beforeAll got to create.
  afterAll(async () => {
    if (!orgId) {
      await sql?.end();
      return;
    }
    await sql`SET session_replication_role = 'replica'`;
    for (const table of [
      "task",
      "technology_application_link",
      "technology_entry",
      "architecture_element",
      "user_organization_role",
      "audit_log",
    ]) {
      await sql.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
    }
    await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
    for (const id of Object.values(users)) {
      await sql`DELETE FROM "user" WHERE id = ${id}::uuid`;
    }
    await sql`SET session_replication_role = 'origin'`;
    await sql.end();
  }, 180_000);

  async function tasks() {
    return sql<{ title: string; assignee_id: string; status: string }[]>`
      SELECT title, assignee_id, status FROM task
       WHERE org_id = ${orgId}::uuid
         AND source_entity_type = 'technology_application_link'
       ORDER BY title`;
  }

  it("creates one task per application on a HOLD technology, for the responsible person", async () => {
    await job.processTechRadarMigrationAlerts();
    const rows = await tasks();
    expect(rows.map((r) => [r.title, r.assignee_id])).toEqual([
      ["Migrate Billing off Legacy runtime", users.responsible],
      ["Migrate CRM off Legacy runtime", users.owner],
      // No responsible person and no owner: an admin of the organisation.
      ["Migrate Intranet off Legacy runtime", users.admin],
    ]);
  });

  it("does not repeat a task that is still open, but recreates a closed one", async () => {
    await job.processTechRadarMigrationAlerts();
    expect(await tasks()).toHaveLength(3);
    await sql`
      UPDATE task SET status = 'done'
       WHERE org_id = ${orgId}::uuid AND title = 'Migrate CRM off Legacy runtime'`;
    await job.processTechRadarMigrationAlerts();
    const rows = await tasks();
    expect(rows.filter((r) => r.title.startsWith("Migrate CRM"))).toHaveLength(
      2,
    );
  });
});
