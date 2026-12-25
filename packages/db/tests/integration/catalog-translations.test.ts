import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import {
  loadTranslations,
  MIGRATION_FILE,
} from "../../src/catalog-translations";

/**
 * [OP-492] Every platform catalog entry carries a German and an English
 * title, and a German and an English description wherever it has a
 * description at all — in the generic table and in the typed Annex A
 * projection that the Statement of Applicability reads.
 *
 * The integration database is migrated but not seeded, so the test applies
 * the catalog seed files itself inside a transaction that is rolled back.
 * It then checks the migration on that state: with the German columns wiped
 * (the state of an instance seeded before OP-492) the migration restores
 * them, and a second run changes nothing.
 *
 * Identical German and English titles are allowed only where the
 * translation file says so (`same_as_en`: proper names, MITRE ATT&CK
 * technique names, terms used unchanged in German).
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const SQL_DIR = join(__dirname, "../../sql");
const SEEDS = [
  ...readdirSync(SQL_DIR)
    .filter((f) => /^seed_catalog_.*\.sql$/.test(f))
    .sort(),
  "seed_control_catalog_annex_a.sql",
  // [OP-525] the five platform reference catalogs follow the same convention
  "seed_fachliche_stammdaten.sql",
];
// [OP-499] 0518 corrected codes and texts of six translated catalogs, so the
// state of a pre-OP-492 instance is restored by 0514 followed by 0518 — the
// order an upgrade applies them in.
const MIGRATION = [MIGRATION_FILE, "0518_op499_catalog_source_accuracy.sql"]
  .map((f) => readFileSync(join(__dirname, "../../drizzle", f), "utf8"))
  .join("\n");

const translations = loadTranslations();
const identicalAllowed = new Set(
  translations.flatMap((t) =>
    t.entries.filter((e) => e.same_as_en).map((e) => `${t.source}:${e.code}`),
  ),
);
const translatedSources = translations.map((t) => t.source);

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

interface Row {
  source: string;
  code: string;
  name: string;
  name_de: string | null;
  description: string | null;
  description_de: string | null;
}

async function entries(tx: postgres.Sql): Promise<Row[]> {
  return tx<Row[]>`
    SELECT c.source, ce.code, ce.name, ce.name_de, ce.description, ce.description_de
    FROM catalog_entry ce JOIN catalog c ON c.id = ce.catalog_id
    WHERE c.scope = 'platform'
    ORDER BY c.source, ce.code`;
}

const blank = (s: string | null) => s === null || s.trim() === "";

describe("catalog translations (OP-492)", () => {
  it("seeds every entry with a German title and, where described, a German description", async () => {
    await inRolledBackTx(async (tx) => {
      const rows = await entries(tx);
      expect(rows.length).toBeGreaterThan(2500);
      const noTitle = rows
        .filter((r) => blank(r.name_de))
        .map((r) => `${r.source}:${r.code}`);
      const noDescription = rows
        .filter((r) => !blank(r.description) && blank(r.description_de))
        .map((r) => `${r.source}:${r.code}`);
      expect(noTitle).toEqual([]);
      expect(noDescription).toEqual([]);
    });
  });

  it("keeps German and English apart", async () => {
    await inRolledBackTx(async (tx) => {
      const rows = await entries(tx);
      const sameTitle = rows
        .filter(
          (r) =>
            r.name_de === r.name &&
            !identicalAllowed.has(`${r.source}:${r.code}`),
        )
        .map((r) => `${r.source}:${r.code} ${r.name}`);
      const sameDescription = rows
        .filter(
          (r) => !blank(r.description) && r.description === r.description_de,
        )
        .map((r) => `${r.source}:${r.code}`);
      const germanInEnglish = rows
        .filter((r) => /[äöüÄÖÜß]/.test(`${r.name} ${r.description ?? ""}`))
        .map((r) => `${r.source}:${r.code} ${r.name}`);
      expect(sameTitle).toEqual([]);
      expect(sameDescription).toEqual([]);
      expect(germanInEnglish).toEqual([]);
    });
  });

  it("names only codes that exist in the seeded catalogs", async () => {
    await inRolledBackTx(async (tx) => {
      const rows = await entries(tx);
      const present = new Set(rows.map((r) => `${r.source}:${r.code}`));
      const stale = translations.flatMap((t) =>
        t.entries
          .map((e) => `${t.source}:${e.code}`)
          .filter((k) => !present.has(k)),
      );
      expect(stale).toEqual([]);
    });
  });

  it("gives the SoA's typed Annex A rows the German title, not the English one", async () => {
    await inRolledBackTx(async (tx) => {
      const rows = await tx<
        { code: string; title_de: string; title_en: string; name_de: string }[]
      >`
        SELECT cce.code, cce.title_de, cce.title_en, ce.name_de
        FROM control_catalog_entry cce JOIN catalog_entry ce ON ce.id = cce.id
        WHERE cce.catalog_id = 'c0000000-0000-0000-0000-270010000106'`;
      expect(rows.length).toBe(97);
      expect(
        rows.filter((r) => r.title_de !== r.name_de).map((r) => r.code),
      ).toEqual([]);
      expect(
        rows.filter((r) => r.title_de === r.title_en).map((r) => r.code),
      ).toEqual([]);
    });
  });

  it("migrations 0514 and 0518 restore the German texts on an instance seeded before OP-492, and are idempotent", async () => {
    await inRolledBackTx(async (tx) => {
      const seeded = await entries(tx);
      await tx`
        UPDATE catalog_entry ce SET name_de = NULL, description_de = NULL
        FROM catalog c
        WHERE c.id = ce.catalog_id AND c.source = ANY(${translatedSources})
          AND c.source NOT IN ('bsi_c5_2020', 'iso_27005_2022_threats',
                               'cdp_climate_2024', 'coso_icif_2013', 'eu_taxonomy_2023',
                               'gri_standards_2021', 'issb_ifrs_s1_s2', 'tcfd_2017',
                               -- [OP-530] translated inline by its seed; the
                               -- file only corrects two swapped headers and
                               -- is applied by the seed, not by 0514
                               'iso_27017_2015')`;
      await tx`
        UPDATE control_catalog_entry SET title_de = title_en
        WHERE catalog_id = 'c0000000-0000-0000-0000-270010000106'`;

      await tx.unsafe(MIGRATION);
      const migrated = await entries(tx);
      expect(migrated).toEqual(seeded);
      const [typed] = await tx<{ n: number }[]>`
        SELECT count(*)::int AS n FROM control_catalog_entry
        WHERE catalog_id = 'c0000000-0000-0000-0000-270010000106' AND title_de = title_en`;
      expect(typed!.n).toBe(0);

      const before = await tx<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM audit_log`;
      await tx.unsafe(MIGRATION);
      const after = await tx<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM audit_log`;
      expect(after[0]!.n).toBe(before[0]!.n);
      expect(await entries(tx)).toEqual(seeded);
    });
  });
});

// [OP-527] The catalogs themselves, not only their entries, carry German.
const NAMES_MIGRATION = readFileSync(
  join(__dirname, "../../drizzle/0532_op527_catalog_names_de.sql"),
  "utf8",
);

interface CatalogRow {
  source: string;
  name: string;
  name_de: string | null;
  description: string | null;
  description_de: string | null;
}

async function catalogs(tx: postgres.Sql): Promise<CatalogRow[]> {
  return tx<CatalogRow[]>`
    SELECT source, name, name_de, description, description_de
    FROM catalog WHERE scope = 'platform' ORDER BY source, id`;
}

describe("catalog names (OP-527)", () => {
  it("seeds every platform catalog with a German name and description", async () => {
    await inRolledBackTx(async (tx) => {
      const rows = await catalogs(tx);
      expect(rows.length).toBeGreaterThanOrEqual(55);
      expect(rows.filter((r) => blank(r.name_de)).map((r) => r.source)).toEqual(
        [],
      );
      expect(
        rows
          .filter((r) => !blank(r.description) && blank(r.description_de))
          .map((r) => r.source),
      ).toEqual([]);
      expect(
        rows
          .filter(
            (r) => !blank(r.description) && r.description === r.description_de,
          )
          .map((r) => r.source),
      ).toEqual([]);
      const [typed] = await tx<{ name_de: string | null }[]>`
        SELECT name_de FROM control_catalog
        WHERE id = 'c0000000-0000-0000-0000-270010000106'`;
      expect(typed?.name_de).toBe("ISO/IEC 27001:2022 Anhang A");
    });
  });

  it("migration 0532 restores the German names on an existing instance, and is idempotent", async () => {
    await inRolledBackTx(async (tx) => {
      const seeded = await catalogs(tx);
      await tx`UPDATE catalog SET name_de = NULL, description_de = NULL`;
      await tx`UPDATE control_catalog SET name_de = NULL, description_de = NULL`;

      await tx.unsafe(NAMES_MIGRATION);
      expect(await catalogs(tx)).toEqual(seeded);

      // A re-run of the migration and of every seed writes no catalog
      // header, so the audit trigger records nothing for them.
      const headerAudits = async () =>
        (
          await tx<{ n: number }[]>`
            SELECT count(*)::int AS n FROM audit_log
            WHERE entity_type IN ('catalog', 'control_catalog', 'risk_catalog')`
        )[0]!.n;
      const before = await headerAudits();
      await tx.unsafe(NAMES_MIGRATION);
      for (const f of SEEDS) {
        await tx.unsafe(readFileSync(join(SQL_DIR, f), "utf8"));
      }
      expect(await headerAudits()).toBe(before);
      expect(await catalogs(tx)).toEqual(seeded);
    });
  });
});

// [OP-530] The English columns hold English. Four catalogs ("BSI
// Elementargefährdungen", "IDW Prüfungsstandards", the two ISO/IEC 27005
// catalogues) and two ISO 27017 group headers had German there, so the
// English UI showed German. Umlauts alone do not catch it ("Bedrohungskatalog",
// "Cloud-spezifische Erweiterungs-Controls"), hence the German function words
// and suffixes as well; case-sensitive, so "Triple-DES" is not "des".
const GERMAN =
  /[äöüÄÖÜß]|\b(und|der|die|das|für|mit|von|zur|zum|bei|nicht|oder|sind|wird|werden|eine|einer|über|durch|bis|zu|aus|Anhang)\b|\w(katalog|ungen|keit|heit|lich|liche|ische|ischen)\b/;

describe("English columns (OP-530)", () => {
  it("hold no German, for catalogs and entries", async () => {
    await inRolledBackTx(async (tx) => {
      const catalogRows = await catalogs(tx);
      expect(
        catalogRows
          .filter((r) => GERMAN.test(`${r.name} ${r.description ?? ""}`))
          .map((r) => `${r.source}: ${r.name}`),
      ).toEqual([]);
      expect(
        (await entries(tx))
          .filter((r) => GERMAN.test(`${r.name} ${r.description ?? ""}`))
          .map((r) => `${r.source}:${r.code} ${r.name}`),
      ).toEqual([]);
      const bySource = new Map(catalogRows.map((r) => [r.source, r]));
      expect(bySource.get("idw_ps")?.name).toBe(
        "IDW Auditing Standards (PS 980/981/982/983, PH 1/2016)",
      );
      expect(bySource.get("idw_ps")?.name_de).toBe(
        "IDW Prüfungsstandards (PS 980/981/982/983, PH 1/2016)",
      );
      expect(bySource.get("bsi_itgs_elementar")?.name_de).toBe(
        "BSI Elementargefährdungen",
      );
    });
  });

  it("are corrected by a re-run of the seeds on an instance seeded with the German texts, and the re-run is idempotent", async () => {
    await inRolledBackTx(async (tx) => {
      const seededCatalogs = await catalogs(tx);
      const seededEntries = await entries(tx);
      // The state the seeds before OP-530 (and migrations 0517/0518 for
      // the IDW name) left on existing instances.
      await tx`
        UPDATE catalog SET name = v.name, description = v.description
        FROM (VALUES
          ('bsi_itgs_elementar', 'BSI Elementargefährdungen',
           'BSI IT-Grundschutz Kompendium — 47 Elementargefährdungen (G 0.1 bis G 0.47)'),
          ('iso_27005_2022_threats', 'ISO/IEC 27005:2022 Bedrohungskatalog',
           'Bedrohungsbeispiele aus ISO 27005:2022 Anhang A'),
          ('iso_27005_2022_vulnerabilities', 'ISO/IEC 27005:2022 Schwachstellenkatalog',
           'Schwachstellenbeispiele aus ISO 27005:2022 Anhang D')
        ) AS v(source, name, description)
        WHERE catalog.source = v.source AND catalog.scope = 'platform'`;
      await tx`
        UPDATE catalog SET name = 'IDW Prüfungsstandards (PS 980/981/982/983, PH 1/2016)'
        WHERE source = 'idw_ps' AND scope = 'platform'`;
      await tx`
        UPDATE catalog_entry ce SET name = ce.name_de, name_de = ce.name
        FROM catalog c
        WHERE c.id = ce.catalog_id AND c.source = 'iso_27017_2015'
          AND ce.code IN ('CLD', 'CLD-IG')`;
      expect(
        (await catalogs(tx)).filter((r) => GERMAN.test(r.name)),
      ).toHaveLength(4);

      for (const f of SEEDS) {
        await tx.unsafe(readFileSync(join(SQL_DIR, f), "utf8"));
      }
      expect(await catalogs(tx)).toEqual(seededCatalogs);
      expect(await entries(tx)).toEqual(seededEntries);

      const audits = async () =>
        (
          await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM audit_log
          WHERE entity_type IN ('catalog', 'catalog_entry')`
        )[0]!.n;
      const before = await audits();
      for (const f of SEEDS) {
        await tx.unsafe(readFileSync(join(SQL_DIR, f), "utf8"));
      }
      expect(await audits()).toBe(before);
    });
  });
});
