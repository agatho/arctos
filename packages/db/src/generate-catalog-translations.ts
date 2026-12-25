// [OP-492] Writes the generated translation blocks into the catalog seed
// files and renders migration 0514 from sql/catalog-i18n/*.json.
//
//   npx tsx src/generate-catalog-translations.ts             write seed blocks
//   npx tsx src/generate-catalog-translations.ts --migration also (re)write 0514
//   npx tsx src/generate-catalog-translations.ts --check     fail if seeds drift
//
// [OP-527] It also writes the German catalog names from
// sql/catalog-names-i18n.json into the seed files (catalog-name-translations).
//
// The migration is written only on request: once released it is history, and
// a later change to a JSON file needs a new migration, not an edited one.

import { writeFileSync } from "fs";
import { join } from "path";
import {
  loadTranslations,
  MIGRATION_FILE,
  readCatalogSeeds,
  renderMigration,
  renderSeedFiles,
  SQL_DIR,
} from "./catalog-translations";
import {
  loadCatalogNames,
  readCatalogNameSeeds,
  renderCatalogNameSeedFiles,
} from "./catalog-name-translations";

const args = new Set(process.argv.slice(2));
// The catalog name blocks sit right after each catalog INSERT, the entry
// blocks at the end of the file, so the two renderings compose: names first,
// then the entry blocks on top of the result.
const nameSeeds = readCatalogNameSeeds();
const withNames = renderCatalogNameSeedFiles(loadCatalogNames(), nameSeeds);
const translations = loadTranslations();
const seeds = readCatalogSeeds();
const expected = new Map(withNames);
for (const [name, text] of renderSeedFiles(
  translations,
  new Map([...seeds].map(([n, t]) => [n, withNames.get(n) ?? t])),
)) {
  expected.set(name, text);
}

const drift = [...expected].filter(
  ([name, text]) => (seeds.get(name) ?? nameSeeds.get(name)) !== text,
);
if (args.has("--check")) {
  if (drift.length > 0) {
    console.error(
      `Seed files out of sync with sql/catalog-i18n: ${drift.map(([n]) => n).join(", ")}\n` +
        "Run: npx tsx src/generate-catalog-translations.ts (from packages/db)",
    );
    process.exit(1);
  }
  console.info(`${translations.length} translation files, seed blocks in sync`);
  process.exit(0);
}

for (const [name, text] of drift) {
  writeFileSync(join(SQL_DIR, name), text);
  console.info(`updated sql/${name}`);
}
if (args.has("--migration")) {
  const target = join(SQL_DIR, "..", "drizzle", MIGRATION_FILE);
  writeFileSync(target, renderMigration(translations));
  console.info(`wrote drizzle/${MIGRATION_FILE}`);
}
console.info(
  `${translations.length} translation files, ${translations.reduce((n, t) => n + t.entries.length, 0)} entries`,
);
