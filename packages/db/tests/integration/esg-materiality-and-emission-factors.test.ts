import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * [OP-536] Two defects found with the demo data:
 *
 *  1. The materiality list and its create dialog wrote materiality_assessment,
 *     while the detail page, finalize and the dashboard read
 *     esg_materiality_assessment. Migration 0537 carries every reporting year
 *     that exists only in the first table over to the second, one row per
 *     organisation and year, and leaves existing years alone.
 *  2. seed_emission_factors_eu.sql was not idempotent (ON CONFLICT on a
 *     fresh uuid never fires) and is now applied on every tenant creation and
 *     update. A second run must add nothing.
 *
 * The integration database is migrated but not seeded. Every case runs in a
 * transaction that is rolled back; the migration is replayed inside it.
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const MIGRATION = readFileSync(
  join(__dirname, "../../drizzle/0537_op536_materiality_one_model.sql"),
  "utf8",
);
const FACTORS = readFileSync(
  join(__dirname, "../../sql/seed_emission_factors_eu.sql"),
  "utf8",
);
const DEDUPE = readFileSync(
  join(
    __dirname,
    "../../drizzle/0540_op536_dedupe_global_emission_factors.sql",
  ),
  "utf8",
);

let client: postgres.Sql;

beforeAll(() => {
  client = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  await client.end();
});

async function inRolledBackTx(fn: (tx: postgres.Sql) => Promise<void>) {
  await client.unsafe("BEGIN");
  try {
    await fn(client);
  } finally {
    await client.unsafe("ROLLBACK");
  }
}

/** The single row a query must return. */
function one<T>(rows: readonly T[], what: string): T {
  const row = rows[0];
  if (row === undefined) throw new Error(`${what}: no row`);
  return row;
}

async function createOrg(tx: postgres.Sql, name: string): Promise<string> {
  const rows = await tx<{ id: string }[]>`
    INSERT INTO organization (name, type, country, is_eu, is_data_controller)
    VALUES (${name}, 'subsidiary', 'DE', true, true)
    RETURNING id`;
  return one(rows, "organization").id;
}

interface EsgRow {
  reporting_year: number;
  status: string;
  completed_at: Date | null;
}

async function esgYears(tx: postgres.Sql, orgId: string): Promise<EsgRow[]> {
  return tx<EsgRow[]>`
    SELECT reporting_year, status::text AS status, completed_at
      FROM esg_materiality_assessment
     WHERE org_id = ${orgId}
     ORDER BY reporting_year`;
}

describe("0537: materiality years carried over to esg_materiality_assessment (OP-536)", () => {
  it("copies years that exist only in materiality_assessment, once, and keeps the rest", async () => {
    await inRolledBackTx(async (tx) => {
      const orgA = await createOrg(tx, `op536-a-${Date.now()}`);
      const orgB = await createOrg(tx, `op536-b-${Date.now()}`);

      await tx.unsafe(
        `INSERT INTO materiality_assessment
           (org_id, reporting_period_year, status, finalized_at, created_at)
         VALUES
           ($1, 2025, 'draft', NULL, now() - interval '2 days'),
           ($1, 2025, 'finalized', '2025-12-01T10:00:00Z', now() - interval '1 day'),
           ($1, 2026, 'draft', NULL, now()),
           ($1, 2027, 'in_progress', NULL, now()),
           ($2, 2026, 'draft', NULL, now())`,
        [orgA, orgB],
      );
      // orgB already has 2026 in the target table, in progress: untouched.
      await tx.unsafe(
        `INSERT INTO esg_materiality_assessment (org_id, reporting_year, status, started_at)
         VALUES ($1, 2026, 'in_progress', now())`,
        [orgB],
      );

      await tx.unsafe(MIGRATION);

      const a = await esgYears(tx, orgA);
      expect(a.map((r) => [r.reporting_year, r.status])).toEqual([
        [2025, "completed"],
        [2026, "draft"],
        [2027, "in_progress"],
      ]);
      expect(one(a, "2025").completed_at?.toISOString()).toBe(
        "2025-12-01T10:00:00.000Z",
      );
      expect(a[1]?.completed_at).toBeNull();

      const b = await esgYears(tx, orgB);
      expect(b.map((r) => [r.reporting_year, r.status])).toEqual([
        [2026, "in_progress"],
      ]);

      // Second run: nothing changes.
      await tx.unsafe(MIGRATION);
      expect(await esgYears(tx, orgA)).toEqual(a);
      expect(await esgYears(tx, orgB)).toEqual(b);

      // Nothing was deleted from the source table.
      const { n } = one(
        await tx<{ n: number }[]>`
          SELECT count(*)::int AS n FROM materiality_assessment
           WHERE org_id IN (${orgA}, ${orgB})`,
        "count",
      );
      expect(n).toBe(5);
    });
  });

  it("records each copied row in the audit log of its own organisation", async () => {
    await inRolledBackTx(async (tx) => {
      const org = await createOrg(tx, `op536-audit-${Date.now()}`);
      await tx.unsafe(
        `INSERT INTO materiality_assessment (org_id, reporting_period_year)
         VALUES ($1, 2028)`,
        [org],
      );
      await tx.unsafe(MIGRATION);
      const { n } = one(
        await tx<{ n: number }[]>`
          SELECT count(*)::int AS n FROM audit_log
           WHERE org_id = ${org}
             AND entity_type = 'esg_materiality_assessment'
             AND action = 'create'`,
        "count",
      );
      expect(n).toBe(1);
    });
  });
});

describe("seed_emission_factors_eu.sql is idempotent (OP-536)", () => {
  it("a second run adds no factor, and organisation factors stay untouched", async () => {
    await inRolledBackTx(async (tx) => {
      const count = async () => {
        const rows = await tx<{ n: number }[]>`
          SELECT count(*)::int AS n FROM emission_factor WHERE org_id IS NULL`;
        return one(rows, "count").n;
      };

      await tx.unsafe(FACTORS);
      const afterFirst = await count();
      // 41 factors in the file; a database seeded earlier may already hold
      // copies from the non-idempotent version, so only the floor is fixed.
      expect(afterFirst).toBeGreaterThanOrEqual(41);

      const { distinctKeys } = one(
        await tx<{ distinctKeys: number }[]>`
          SELECT count(DISTINCT (factor_source, activity_type, fuel_type, unit,
                                 valid_year, country))::int AS "distinctKeys"
            FROM emission_factor WHERE org_id IS NULL`,
        "distinct keys",
      );
      expect(distinctKeys).toBeGreaterThanOrEqual(41);

      await tx.unsafe(FACTORS);
      expect(await count()).toBe(afterFirst);

      // The lookup POST /esg/emissions does for a German grid factor finds
      // the seeded value.
      const gridRows = await tx<{ co2e: string }[]>`
        SELECT co2e_factor::text AS co2e FROM emission_factor
         WHERE org_id IS NULL AND activity_type = 'electricity'
           AND fuel_type = 'grid_mix' AND country = 'DE'
         LIMIT 1`;
      expect(Number(one(gridRows, "grid factor").co2e)).toBeCloseTo(0.38, 3);
    });
  });
});

describe("0540: duplicate global emission factors merged (OP-536)", () => {
  it("keeps one row per key, repoints activity data, keeps CO2e and org factors", async () => {
    await inRolledBackTx(async (tx) => {
      const org = await createOrg(tx, `op536-dedupe-${Date.now()}`);
      const insertFactor = (orgId: string | null, co2e = "0.5") =>
        tx<{ id: string }[]>`
          INSERT INTO emission_factor (factor_source, activity_type, fuel_type,
            unit, co2e_factor, valid_year, country, is_custom, org_id)
          VALUES ('OP536_TEST', 'electricity', 'op536_mix', 'kgCO2e/kWh',
            ${co2e}, 2024, 'DE', false, ${orgId})
          RETURNING id`;
      const ids: string[] = [];
      for (let i = 0; i < 3; i++)
        ids.push(one(await insertFactor(null), "f").id);
      // Same key, other value: not a copy, must stay.
      const other = one(await insertFactor(null, "0.7"), "other").id;
      // Organisation factors with the same key are never touched.
      const own1 = one(await insertFactor(org), "own1").id;
      const own2 = one(await insertFactor(org), "own2").id;
      const keep = [...ids].sort()[0]!;
      const copy = [...ids].sort()[2]!;

      await tx`SELECT set_config('app.current_org_id', ${org}, true)`;
      const src = one(
        await tx<{ id: string }[]>`
          INSERT INTO emission_source (org_id, scope, source_name, source_type, fuel_type)
          VALUES (${org}, 2, 'Grid', 'electricity', 'op536_mix') RETURNING id`,
        "source",
      ).id;
      const act = one(
        await tx<{ id: string; co2e: string }[]>`
          INSERT INTO emission_activity_data (source_id, org_id,
            reporting_period_start, reporting_period_end, quantity, unit,
            data_quality, emission_factor_id)
          VALUES (${src}, ${org}, '2026-01-01', '2026-12-31', 1000, 'kWh',
            'measured', ${copy})
          RETURNING id, computed_co2e_tonnes::text AS co2e`,
        "activity",
      );
      expect(Number(act.co2e)).toBeCloseTo(0.5, 4);
      await tx`SELECT set_config('app.current_org_id', '', true)`;

      await tx.unsafe(DEDUPE);

      const left = await tx<{ id: string }[]>`
        SELECT id FROM emission_factor
         WHERE factor_source = 'OP536_TEST' ORDER BY id`;
      expect(left.map((r) => r.id).sort()).toEqual(
        [keep, other, own1, own2].sort(),
      );
      const after = one(
        await tx<{ factor: string; co2e: string }[]>`
          SELECT emission_factor_id::text AS factor,
                 computed_co2e_tonnes::text AS co2e
            FROM emission_activity_data WHERE id = ${act.id}`,
        "activity after",
      );
      expect(after.factor).toBe(keep);
      expect(after.co2e).toBe(act.co2e);

      // Second run: nothing changes.
      await tx.unsafe(DEDUPE);
      const again = await tx<{ id: string }[]>`
        SELECT id FROM emission_factor WHERE factor_source = 'OP536_TEST'`;
      expect(again).toHaveLength(4);
    });
  });
});
