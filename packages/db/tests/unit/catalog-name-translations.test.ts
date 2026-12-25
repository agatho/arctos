// [OP-527] German catalog names: the data file, the seed blocks rendered
// from it and migration 0532. No database needed; the database-backed check
// that every seeded catalog ends up with a German name is in
// tests/integration/catalog-translations.test.ts.

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import {
  insertedCatalogSources,
  loadCatalogNames,
  migrationCatalogSources,
  parseCatalogNames,
  readCatalogNameSeeds,
  renderCatalogNameSeedFiles,
  renderCatalogNameUpdate,
  stripCatalogNameBlocks,
  TYPED_CATALOG_NAME_SYNC,
} from "../../src/catalog-name-translations";

const names = loadCatalogNames();
const seeds = readCatalogNameSeeds();
const seedSources = [...seeds.values()].flatMap((text) =>
  insertedCatalogSources(stripCatalogNameBlocks(text)).map((s) => s.source),
);
const migrationSources = migrationCatalogSources();
const MIGRATION = readFileSync(
  join(__dirname, "../../drizzle/0532_op527_catalog_names_de.sql"),
  "utf8",
);

describe("catalog name file (OP-527)", () => {
  it("has a German name for every catalog a seed or a migration creates", () => {
    const known = new Set(names.map((n) => n.source));
    const missing = [...new Set([...seedSources, ...migrationSources])]
      .filter((source) => !known.has(source))
      .sort();
    expect(
      missing,
      "add the catalog to packages/db/sql/catalog-names-i18n.json",
    ).toEqual([]);
    expect(seedSources.length).toBeGreaterThanOrEqual(53);
  });

  it("names no catalog that nothing creates", () => {
    const created = new Set([...seedSources, ...migrationSources]);
    expect(names.map((n) => n.source).filter((s) => !created.has(s))).toEqual(
      [],
    );
  });

  it("writes German with umlauts, never with transliterations", () => {
    const transliterated = /\b(fuer|ueber|Massnahme|Pruef|Schluessel)/;
    expect(
      names
        .filter((n) => transliterated.test(`${n.name_de} ${n.description_de}`))
        .map((n) => n.source),
    ).toEqual([]);
  });

  it("is rendered into the seed files exactly as generated", () => {
    const expected = renderCatalogNameSeedFiles(names, seeds);
    const drift = [...expected]
      .filter(([file, text]) => seeds.get(file) !== text)
      .map(([file]) => file);
    expect(
      drift,
      "run `npx tsx src/generate-catalog-translations.ts` in packages/db",
    ).toEqual([]);
    for (const source of seedSources) {
      expect(
        [...seeds.values()].some((t) =>
          t.includes(`German name of catalog "${source}"`),
        ),
        source,
      ).toBe(true);
    }
  });

  it("is applied to existing instances by migration 0532", () => {
    expect(MIGRATION).toContain("ADD COLUMN IF NOT EXISTS name_de");
    expect(MIGRATION).toContain(TYPED_CATALOG_NAME_SYNC);
    for (const source of [...seedSources, ...migrationSources]) {
      expect(MIGRATION, source).toContain(`('${source}', `);
    }
  });
});

describe("catalog name rendering (OP-527)", () => {
  const rows = parseCatalogNames(
    JSON.stringify({
      catalogs: [
        {
          source: "demo_source",
          name_de: "Prüfkatalog",
          description_de: "Der 'Prüfkatalog' der Plattform",
        },
      ],
    }),
  );

  it("escapes quotes and only writes rows that differ", () => {
    const sql = renderCatalogNameUpdate(rows);
    expect(sql).toContain(
      "('demo_source', 'Prüfkatalog', 'Der ''Prüfkatalog'' der Plattform')",
    );
    expect(sql).toContain("IS DISTINCT FROM");
    expect(sql).toContain("c.scope = 'platform'");
  });

  it("places one block after the catalog INSERT, also with a semicolon inside a literal, and replaces it on a re-run", () => {
    const seed = new Map([
      [
        "seed_catalog_demo.sql",
        "INSERT INTO catalog (id, name, description, catalog_type, scope, source)\n" +
          "VALUES (gen_random_uuid(), 'Demo', 'A; B', 'control', 'platform', 'demo_source')\n" +
          "ON CONFLICT DO NOTHING;\n\nINSERT INTO catalog_entry (code) VALUES ('X');\n",
      ],
    ]);
    const once = renderCatalogNameSeedFiles(rows, seed).get(
      "seed_catalog_demo.sql",
    )!;
    expect(once.indexOf("German name of catalog")).toBeGreaterThan(
      once.indexOf("ON CONFLICT DO NOTHING;"),
    );
    expect(once.indexOf("German name of catalog")).toBeLessThan(
      once.indexOf("INSERT INTO catalog_entry"),
    );
    const twice = renderCatalogNameSeedFiles(
      rows,
      new Map([["seed_catalog_demo.sql", once]]),
    ).get("seed_catalog_demo.sql")!;
    expect(twice).toBe(once);
    expect(stripCatalogNameBlocks(once)).toBe(
      seed.get("seed_catalog_demo.sql"),
    );
  });

  // [OP-530] English corrections for catalogs whose seed wrote German into
  // the English columns.
  it("also writes a corrected English name and description when a row carries one", () => {
    const [row] = parseCatalogNames(
      JSON.stringify({
        catalogs: [
          {
            source: "demo_source",
            name: "Audit Catalogue",
            name_de: "Prüfkatalog",
            description_de: "Der Prüfkatalog",
          },
        ],
      }),
    );
    const sql = renderCatalogNameUpdate([row!]);
    expect(sql).toContain(
      "('demo_source', 'Audit Catalogue', 'Prüfkatalog', NULL, 'Der Prüfkatalog')",
    );
    expect(sql).toContain("SET name = COALESCE(v.name, c.name),");
    expect(sql).toContain(
      "description = COALESCE(v.description, c.description),",
    );
    expect(sql).toContain(
      "(c.name, c.name_de, c.description, c.description_de)",
    );
    // A row without a correction keeps the plain statement.
    expect(renderCatalogNameUpdate(rows)).not.toContain("COALESCE");
  });

  it("keeps German out of the English corrections and matches the seed INSERTs", () => {
    const corrected = names.filter(
      (n) => n.name !== undefined || n.description !== undefined,
    );
    expect(corrected.map((n) => n.source).sort()).toEqual([
      "bsi_itgs_bausteine",
      "bsi_itgs_elementar",
      "idw_ps",
      "iso_27005_2022_threats",
      "iso_27005_2022_vulnerabilities",
    ]);
    for (const n of corrected) {
      expect(`${n.name ?? ""} ${n.description ?? ""}`, n.source).not.toMatch(
        /[äöüÄÖÜß]|katalog|Anhang|Prüf/,
      );
      // The INSERT of a fresh install already writes the English text, so
      // the generated UPDATE changes nothing there.
      const seed = [...seeds.values()].find((t) =>
        insertedCatalogSources(stripCatalogNameBlocks(t)).some(
          (s) => s.source === n.source,
        ),
      )!;
      const insert = stripCatalogNameBlocks(seed);
      if (n.name) expect(insert, n.source).toContain(`'${n.name}'`);
      if (n.description) {
        expect(insert, n.source).toContain(`'${n.description}'`);
      }
    }
  });

  it("rejects malformed rows", () => {
    const bad = (catalogs: unknown[]) => () =>
      parseCatalogNames(JSON.stringify({ catalogs }));
    expect(bad([{ source: "s", name_de: "x" }])).toThrow(/description_de/);
    expect(bad([{ source: "s", name_de: " ", description_de: "y" }])).toThrow(
      /non-empty/,
    );
    expect(
      bad([{ source: "s", name_de: "x", description_de: "y", extra: 1 }]),
    ).toThrow(/unknown key/);
    expect(
      bad([{ source: "s", name: " ", name_de: "x", description_de: "y" }]),
    ).toThrow(/"name" must be a non-empty string/);
    expect(
      bad([
        { source: "s", name_de: "x", description_de: "y" },
        { source: "s", name_de: "z", description_de: "y" },
      ]),
    ).toThrow(/duplicate/);
  });
});
