import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * [OP-525] The five platform reference catalogs in
 * seed_fachliche_stammdaten.sql (incident categories, crisis scenario
 * templates, DD questionnaire, LkSG risk categories, DPIA screening
 * criteria) carry English in name / description and German in name_de /
 * description_de, like every other platform catalog.
 *
 * The file used to write German into the English columns. It is now an
 * upsert of the text columns, so applying it to a database seeded from the
 * old version corrects those rows in place — same ids — and a second run
 * writes nothing.
 *
 * The integration database is migrated but not seeded; everything runs in
 * a transaction that is rolled back.
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const SEED = readFileSync(
  join(__dirname, "../../sql/seed_fachliche_stammdaten.sql"),
  "utf8",
);

const SOURCES = {
  arctos_incident_taxonomy: { entries: 15, module: "isms" },
  arctos_crisis_templates: { entries: 6, module: "bcms" },
  arctos_dd_template: { entries: 23, module: "tprm" },
  arctos_lksg: { entries: 17, module: "tprm" },
  arctos_dpia_criteria: { entries: 9, module: "dpms" },
} as const;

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

interface Row {
  id: string;
  source: string;
  code: string;
  name: string;
  name_de: string | null;
  description: string | null;
  description_de: string | null;
  parent_code: string | null;
}

async function entries(tx: postgres.Sql): Promise<Row[]> {
  return tx<Row[]>`
    SELECT ce.id, c.source, ce.code, ce.name, ce.name_de, ce.description,
           ce.description_de, p.code AS parent_code
    FROM catalog_entry ce
    JOIN catalog c ON c.id = ce.catalog_id
    LEFT JOIN catalog_entry p ON p.id = ce.parent_entry_id
    WHERE c.source = ANY(${Object.keys(SOURCES)})
    ORDER BY c.source, ce.code`;
}

const GERMAN = /[äöüÄÖÜß]/;

describe("platform reference catalogs (OP-525)", () => {
  it("seeds all five catalogs with English names and German texts", async () => {
    await inRolledBackTx(async (tx) => {
      await tx.unsafe(SEED);
      const catalogs = await tx<
        { source: string; name: string; target_modules: string[] }[]
      >`
        SELECT source, name, target_modules FROM catalog
        WHERE source = ANY(${Object.keys(SOURCES)}) AND scope = 'platform'
        ORDER BY source`;
      expect(catalogs.map((c) => c.source).sort()).toEqual(
        Object.keys(SOURCES).sort(),
      );
      for (const c of catalogs) {
        expect(GERMAN.test(c.name), c.name).toBe(false);
        expect(c.target_modules).toEqual([
          SOURCES[c.source as keyof typeof SOURCES].module,
        ]);
      }

      const rows = await entries(tx);
      for (const [source, { entries: n }] of Object.entries(SOURCES)) {
        expect(rows.filter((r) => r.source === source).length, source).toBe(n);
      }
      const problems = rows.flatMap((r) => {
        const key = `${r.source}:${r.code}`;
        const out: string[] = [];
        if (!r.name_de) out.push(`${key} no name_de`);
        if (r.description && !r.description_de)
          out.push(`${key} no description_de`);
        if (GERMAN.test(`${r.name} ${r.description ?? ""}`))
          out.push(`${key} German in English columns`);
        if (r.name === r.name_de) out.push(`${key} same title`);
        if (r.description && r.description === r.description_de)
          out.push(`${key} same description`);
        return out;
      });
      expect(problems).toEqual([]);

      // The DPIA wizard and the DD questionnaire depend on the hierarchy.
      const orphans = rows
        .filter(
          (r) =>
            (r.source === "arctos_dd_template" || r.source === "arctos_lksg") &&
            r.code.split("-").length === 3 &&
            r.parent_code !== r.code.split("-").slice(0, 2).join("-"),
        )
        .map((r) => r.code);
      expect(orphans).toEqual([]);
    });
  });

  it("corrects rows seeded from the German-only version in place and is idempotent", async () => {
    await inRolledBackTx(async (tx) => {
      await tx.unsafe(SEED);
      const seeded = await entries(tx);

      // The state the old file left behind: German in the English columns,
      // no German columns, German catalog names, no target modules.
      await tx`
        UPDATE catalog_entry ce
        SET name = COALESCE(ce.name_de, ce.name),
            description = COALESCE(ce.description_de, ce.description),
            name_de = NULL, description_de = NULL
        FROM catalog c
        WHERE c.id = ce.catalog_id AND c.source = ANY(${Object.keys(SOURCES)})`;
      await tx`
        UPDATE catalog SET name = 'DSFA-Prüfkriterien', target_modules = '{}'
        WHERE source = 'arctos_dpia_criteria'`;

      await tx.unsafe(SEED);
      expect(await entries(tx)).toEqual(seeded);
      const [dpia] = await tx<{ name: string; target_modules: string[] }[]>`
        SELECT name, target_modules FROM catalog
        WHERE source = 'arctos_dpia_criteria'`;
      expect(dpia).toEqual({
        name: "DPIA Screening Criteria",
        target_modules: ["dpms"],
      });

      const before = await tx<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM audit_log`;
      await tx.unsafe(SEED);
      const after = await tx<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM audit_log`;
      expect(after[0]!.n).toBe(before[0]!.n);
      expect(await entries(tx)).toEqual(seeded);
    });
  });
});
