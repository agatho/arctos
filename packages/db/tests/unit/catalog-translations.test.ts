// [OP-492] The translation data and the seed files it is rendered into.
//
// No database needed: the JSON files are parsed and validated, and the
// generated blocks in the seed files must be exactly what the generator
// renders from them — an edited JSON file without a regenerated seed (or a
// hand-edited block) fails here. The database-backed check that every seeded
// entry ends up bilingual is tests/integration/catalog-translations.test.ts.

import { describe, expect, it } from "vitest";
import {
  loadTranslations,
  parseTranslationFile,
  readCatalogSeeds,
  renderCatalogUpdate,
  renderSeedFiles,
  seedFileFor,
  stripSeedBlocks,
} from "../../src/catalog-translations";

const translations = loadTranslations();
const seeds = readCatalogSeeds();

describe("catalog translation files (OP-492)", () => {
  it("parse and validate", () => {
    expect(translations.length).toBeGreaterThanOrEqual(30);
  });

  it("each belongs to exactly one catalog seed file", () => {
    for (const t of translations) {
      expect(() => seedFileFor(t.source, seeds)).not.toThrow();
    }
  });

  it("keep German out of the English columns", () => {
    const offenders = translations.flatMap((t) =>
      t.entries
        .filter((e) =>
          /[äöüÄÖÜß]/.test(`${e.name ?? ""} ${e.description ?? ""}`),
        )
        .map((e) => `${t.source}:${e.code}`),
    );
    expect(offenders).toEqual([]);
  });

  it("never repeat an English description as the German one", () => {
    const offenders = translations.flatMap((t) =>
      t.entries
        .filter(
          (e) =>
            e.description !== undefined && e.description === e.description_de,
        )
        .map((e) => `${t.source}:${e.code}`),
    );
    expect(offenders).toEqual([]);
  });

  it("are rendered into the seed files exactly as generated", () => {
    const expected = renderSeedFiles(translations, seeds);
    const drift = [...expected]
      .filter(([name, text]) => seeds.get(name) !== text)
      .map(([name]) => name);
    expect(
      drift,
      "run `npx tsx src/generate-catalog-translations.ts` in packages/db",
    ).toEqual([]);
  });
});

describe("translation rendering (OP-492)", () => {
  const file = parseTranslationFile(
    JSON.stringify({
      source: "demo_source",
      entries: [
        {
          code: "A.1",
          name_de: "Prüfung der Leitlinie",
          description_de: "Die 'Leitlinie' wird geprüft.",
        },
        { code: "A.2", name: "Fire", name_de: "Feuer" },
      ],
    }),
    "demo_source.json",
  );

  it("escapes quotes and keeps absent fields NULL", () => {
    const sql = renderCatalogUpdate(file);
    expect(sql).toContain(
      "('A.1', NULL, 'Prüfung der Leitlinie', NULL, 'Die ''Leitlinie'' wird geprüft.')",
    );
    expect(sql).toContain("('A.2', 'Fire', 'Feuer', NULL, NULL)");
    expect(sql).toContain("WHERE c.source = 'demo_source'");
    expect(sql).toContain("IS DISTINCT FROM");
  });

  it("replaces an existing block instead of appending a second one", () => {
    const seed = new Map([
      [
        "seed_catalog_demo.sql",
        "INSERT INTO catalog (id, source) VALUES ('x', 'demo_source');\n",
      ],
    ]);
    const once = renderSeedFiles([file], seed).get("seed_catalog_demo.sql")!;
    const twice = renderSeedFiles(
      [file],
      new Map([["seed_catalog_demo.sql", once]]),
    ).get("seed_catalog_demo.sql")!;
    expect(twice).toBe(once);
    expect(stripSeedBlocks(once).trim()).toBe(
      "INSERT INTO catalog (id, source) VALUES ('x', 'demo_source');",
    );
  });

  it("rejects malformed entries", () => {
    const bad = (entries: unknown[]) => () =>
      parseTranslationFile(JSON.stringify({ source: "s", entries }), "s.json");
    expect(bad([{ code: "A" }])).toThrow(/name_de/);
    expect(bad([{ code: "A", name_de: " " }])).toThrow(/non-empty/);
    expect(bad([{ code: "A", name_de: "x", extra: 1 }])).toThrow(/unknown key/);
    expect(
      bad([
        { code: "A", name_de: "x" },
        { code: "A", name_de: "y" },
      ]),
    ).toThrow(/duplicate/);
    expect(() =>
      parseTranslationFile(
        JSON.stringify({ source: "s", entries: [{ code: "A", name_de: "x" }] }),
        "t.json",
      ),
    ).toThrow(/file name/);
  });
});
