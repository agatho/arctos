import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * [OP-537] Defaults for organizations created with SQL.
 *
 * 1. public.install_default_report_templates(org_id) (migration 0538) gives
 *    an organization inserted with SQL the eight default report templates,
 *    adds nothing on a second call, nothing to an organization that has a
 *    default template already, nothing to a deleted one, and restores the
 *    caller's app.current_org_id.
 * 2. Re-running migration 0538 installs the templates for an organization
 *    without them and duplicates nothing.
 * 3. Migration 0539 installed the eight marketplace categories, and a second
 *    run adds none.
 *
 * Every case runs in a transaction that is rolled back.
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const TEMPLATES_MIGRATION = readFileSync(
  join(
    __dirname,
    "../../drizzle/0538_op537_default_report_templates_function.sql",
  ),
  "utf8",
);
const CATEGORIES_MIGRATION = readFileSync(
  join(__dirname, "../../drizzle/0539_op537_marketplace_categories.sql"),
  "utf8",
);

const CATEGORY_SLUGS = [
  "ai_prompt",
  "connector",
  "dashboard",
  "framework",
  "industry_pack",
  "report",
  "template",
  "workflow",
];

let client: postgres.Sql;

beforeAll(() => {
  client = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  await client.end();
});

/** Rolls back whatever `fn` did. */
async function inRolledBackTransaction(
  fn: (sql: postgres.TransactionSql) => Promise<void>,
): Promise<void> {
  const rollback = new Error("rollback");
  await client
    .begin(async (sql) => {
      await fn(sql);
      throw rollback;
    })
    .catch((err: unknown) => {
      if (err !== rollback) throw err;
    });
}

async function newOrg(sql: postgres.TransactionSql): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    INSERT INTO organization (name, short_name, type)
    VALUES ('OP-537 SQL tenant', 'OP-537', 'holding')
    RETURNING id`;
  return row!.id;
}

async function defaults(
  sql: postgres.TransactionSql,
  orgId: string,
): Promise<number> {
  const [row] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM report_template
    WHERE org_id = ${orgId} AND is_default`;
  return row!.n;
}

async function install(
  sql: postgres.TransactionSql,
  orgId: string,
): Promise<number> {
  const [row] = await sql<{ n: number }[]>`
    SELECT public.install_default_report_templates(${orgId}) AS n`;
  return row!.n;
}

describe("install_default_report_templates() (OP-537)", () => {
  it("installs the eight defaults once for an organization created with SQL", async () => {
    await inRolledBackTransaction(async (sql) => {
      const orgId = await newOrg(sql);
      expect(await defaults(sql, orgId)).toBe(0);

      await sql`SELECT set_config('app.current_org_id', 'caller-context', true)`;
      expect(await install(sql, orgId)).toBe(8);
      expect(await defaults(sql, orgId)).toBe(8);
      const [ctx] = await sql<{ v: string }[]>`
        SELECT current_setting('app.current_org_id', true) AS v`;
      expect(ctx!.v).toBe("caller-context");

      // Same guard as seedDefaultTemplates(): a second call adds nothing.
      expect(await install(sql, orgId)).toBe(0);
      expect(await defaults(sql, orgId)).toBe(8);

      const names = await sql<{ name: string; module_scope: string }[]>`
        SELECT name, module_scope::text FROM report_template
        WHERE org_id = ${orgId} ORDER BY name`;
      expect(new Set(names.map((n) => n.name)).size).toBe(8);
    });
  });

  it("adds nothing to an organization with a default template or a deleted one", async () => {
    await inRolledBackTransaction(async (sql) => {
      const withDefault = await newOrg(sql);
      await sql`SELECT set_config('app.current_org_id', ${withDefault}, true)`;
      await sql`
        INSERT INTO report_template (org_id, name, module_scope, sections_json, is_default)
        VALUES (${withDefault}, 'Own default', 'erm', '[]'::jsonb, true)`;
      expect(await install(sql, withDefault)).toBe(0);
      expect(await defaults(sql, withDefault)).toBe(1);

      const deleted = await newOrg(sql);
      await sql`UPDATE organization SET deleted_at = now() WHERE id = ${deleted}`;
      expect(await install(sql, deleted)).toBe(0);
      expect(await defaults(sql, deleted)).toBe(0);

      expect(await install(sql, "00000000-0000-4000-8000-000000000537")).toBe(
        0,
      );
    });
  });

  it("migration 0538 backfills organizations without templates and duplicates nothing", async () => {
    await inRolledBackTransaction(async (sql) => {
      const installed = await newOrg(sql);
      expect(await install(sql, installed)).toBe(8);
      const bare = await newOrg(sql);

      await sql.unsafe(TEMPLATES_MIGRATION);
      expect(await defaults(sql, bare)).toBe(8);
      expect(await defaults(sql, installed)).toBe(8);

      await sql.unsafe(TEMPLATES_MIGRATION);
      expect(await defaults(sql, bare)).toBe(8);
      expect(await defaults(sql, installed)).toBe(8);
    });
  });
});

describe("marketplace categories (OP-537)", () => {
  it("migration 0539 installed the eight categories, and a second run adds none", async () => {
    const rows = await client<{ slug: string; category_type: string }[]>`
      SELECT slug, category_type::text FROM marketplace_category
      WHERE slug = ANY(${CATEGORY_SLUGS}) AND is_active
      ORDER BY slug`;
    expect(rows.map((r) => r.slug)).toEqual(CATEGORY_SLUGS);
    for (const r of rows) expect(r.category_type).toBe(r.slug);

    await inRolledBackTransaction(async (sql) => {
      const [before] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM marketplace_category`;
      await sql.unsafe(CATEGORIES_MIGRATION);
      const [after] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM marketplace_category`;
      expect(after!.n).toBe(before!.n);
    });
  });
});
