import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { readdirSync, readFileSync } from "fs";
import { join } from "path";

/**
 * [OP-498] German catalog texts are written with umlauts and ß, not with
 * their ASCII transliterations. The "Default KRI Templates" catalog (0103)
 * shipped "Risiken ueber Appetite", "Ueberfaellige Massnahmen" and the like,
 * and the IDW catalog called itself "IDW Pruefungsstandards"; migration 0517
 * corrects existing instances and fresh installs.
 *
 * A generic "ue/ae/oe/ss" pattern cannot be used — "aktuell", "Prozess",
 * "Steuer", "Bedrohungsquelle" are correct German. The check therefore looks
 * for the transliterated words that were actually found, so a regression of
 * those rows (or the same words written elsewhere) fails, and nothing else.
 *
 * The integration database is migrated but not seeded; the catalog seeds are
 * applied inside a transaction that is rolled back (as in
 * catalog-translations.test.ts).
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const SQL_DIR = join(__dirname, "../../sql");
const SEEDS = readdirSync(SQL_DIR)
  .filter((f) => /^seed_catalog_.*\.sql$/.test(f))
  .sort();
const MIGRATION = readFileSync(
  join(__dirname, "../../drizzle/0517_op498_audit_checklist_catalog_link.sql"),
  "utf8",
);

const KRI_CATALOG = "c1030000-0000-0000-0000-000000000000";

/** Transliterations found in the platform catalogs before OP-498. */
const TRANSLITERATED_WORDS = [
  "fuer",
  "ueber",
  "uebersteigt",
  "ueberschrittener",
  "zurueckliegt",
  "aelter",
  "Ueberfaellige",
  "Faelligkeit",
  "Sicherheitsvorfaelle",
  "Bestaetigte",
  "Uebung",
  "Massnahmen",
  "Pruefungsstandards",
];
const TRANSLITERATED = new RegExp(
  `(^|[^\\p{L}])(${TRANSLITERATED_WORDS.join("|")})([^\\p{L}]|$)`,
  "iu",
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
    for (const f of SEEDS) {
      await client.unsafe(readFileSync(join(SQL_DIR, f), "utf8"));
    }
    await fn(client);
  } finally {
    await client.unsafe("ROLLBACK");
  }
}

interface Text {
  where: string;
  text: string;
}

/** Every German text of the platform catalogs: entry titles and
 *  descriptions in the German columns, the catalog names and
 *  descriptions (which are German for German-language catalogs), and the
 *  German catalog names and descriptions (OP-527). */
async function germanTexts(tx: postgres.Sql): Promise<Text[]> {
  const rows = await tx<{ where: string; text: string | null }[]>`
    SELECT c.source || ':' || ce.code || ':name_de' AS "where", ce.name_de AS text
    FROM catalog_entry ce JOIN catalog c ON c.id = ce.catalog_id
    WHERE c.scope = 'platform'
    UNION ALL
    SELECT c.source || ':' || ce.code || ':description_de', ce.description_de
    FROM catalog_entry ce JOIN catalog c ON c.id = ce.catalog_id
    WHERE c.scope = 'platform'
    UNION ALL
    SELECT c.source || ':name', c.name FROM catalog c WHERE c.scope = 'platform'
    UNION ALL
    SELECT c.source || ':description', c.description FROM catalog c
    WHERE c.scope = 'platform'
    UNION ALL
    -- [OP-527] the German catalog names and descriptions
    SELECT c.source || ':name_de', c.name_de FROM catalog c
    WHERE c.scope = 'platform'
    UNION ALL
    SELECT c.source || ':description_de', c.description_de FROM catalog c
    WHERE c.scope = 'platform'`;
  return rows
    .filter((r): r is Text => r.text !== null)
    .map((r) => ({ where: r.where, text: r.text }));
}

const offenders = (texts: Text[]) =>
  texts
    .filter((t) => TRANSLITERATED.test(t.text))
    .map((t) => `${t.where}: ${t.text}`);

async function kriTexts(tx: postgres.Sql) {
  return tx<{ code: string; name_de: string; description_de: string }[]>`
    SELECT code, name_de, description_de FROM catalog_entry
    WHERE catalog_id = ${KRI_CATALOG} ORDER BY code`;
}

describe("catalog umlauts (OP-498)", () => {
  it("the word list recognises the transliterations and leaves correct German alone", () => {
    expect(TRANSLITERATED.test("Ueberfaellige Massnahmen")).toBe(true);
    expect(TRANSLITERATED.test("Review-Datum ueber 12 Monate")).toBe(true);
    expect(TRANSLITERATED.test("Korrektur-Massnahmen")).toBe(true);
    for (const ok of [
      "Überfällige Maßnahmen",
      "aktuelle Prozesse",
      "Steuerung der Bedrohungsquellen",
      "Zugriffsüberprüfung",
      "Massendaten",
    ]) {
      expect(TRANSLITERATED.test(ok), ok).toBe(false);
    }
  });

  it("platform catalogs carry no transliterated German", async () => {
    await inRolledBackTx(async (tx) => {
      const texts = await germanTexts(tx);
      expect(texts.length).toBeGreaterThan(2500);
      expect(offenders(texts)).toEqual([]);

      const kri = await kriTexts(tx);
      expect(kri).toHaveLength(10);
      expect(kri.find((r) => r.code === "KRI-AUD-02")?.name_de).toBe(
        "Überfällige Maßnahmen",
      );
      const [idw] = await tx<{ name: string; name_de: string | null }[]>`
        SELECT name, name_de FROM catalog
        WHERE source = 'idw_ps' AND scope = 'platform'`;
      // 0517 restored the umlaut; 0518 (OP-499) then corrected the standards.
      // [OP-530] The German title lives in name_de since OP-527; the English
      // column, which 0517/0518 had filled with it, holds the English title.
      expect(idw?.name_de).toBe(
        "IDW Prüfungsstandards (PS 980/981/982/983, PH 1/2016)",
      );
      expect(idw?.name).toBe(
        "IDW Auditing Standards (PS 980/981/982/983, PH 1/2016)",
      );
    });
  });

  it("migration 0517 repairs an instance with the old texts, and is idempotent", async () => {
    await inRolledBackTx(async (tx) => {
      const fixed = await kriTexts(tx);
      // Back to the state 0103 and the old IDW seed left behind.
      await tx`
        UPDATE catalog_entry
        SET name_de = replace(replace(replace(replace(replace(name_de,
              'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'Ü', 'Ue'), 'ß', 'ss'),
            description_de = replace(replace(replace(replace(replace(description_de,
              'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'Ü', 'Ue'), 'ß', 'ss')
        WHERE catalog_id = ${KRI_CATALOG}`;
      await tx`
        UPDATE catalog SET description = 'Plattform-seitig empfohlene Key-Risk-Indikatoren fuer GRC-Programme. Deckt ERM, ISMS, DPMS, BCMS, Audit und TPRM ab.'
        WHERE id = ${KRI_CATALOG}`;
      await tx`
        UPDATE catalog SET name = 'IDW Pruefungsstandards (PS 980/981/982/986)'
        WHERE source = 'idw_ps' AND scope = 'platform'`;
      expect(offenders(await germanTexts(tx)).length).toBeGreaterThan(5);

      await tx.unsafe(MIGRATION);
      expect(offenders(await germanTexts(tx))).toEqual([]);
      expect(await kriTexts(tx)).toEqual(fixed);

      const before = await tx<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM audit_log`;
      const catalogBefore = await tx<{ updated_at: Date }[]>`
        SELECT updated_at FROM catalog WHERE id = ${KRI_CATALOG}`;
      await tx.unsafe(MIGRATION);
      const after = await tx<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM audit_log`;
      expect(after[0]!.n).toBe(before[0]!.n);
      expect(await kriTexts(tx)).toEqual(fixed);
      const catalogAfter = await tx<{ updated_at: Date }[]>`
        SELECT updated_at FROM catalog WHERE id = ${KRI_CATALOG}`;
      expect(catalogAfter).toEqual(catalogBefore);
    });
  });
});
