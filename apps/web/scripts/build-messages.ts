/**
 * build-messages.ts
 *
 * Pre-builds a single merged JSON file per locale from individual namespace files.
 * This avoids 71 dynamic imports per request at runtime.
 *
 * Usage: npx tsx scripts/build-messages.ts
 * Runs automatically via the "prebuild" npm script before `next build`.
 */

import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MESSAGES_DIR = join(__dirname, "..", "messages");

/**
 * [OP-341] Every locale directory gets a bundle, rather than the two this
 * script used to name.
 *
 * The directories are the authority here on purpose. This script runs as
 * `prebuild`, before anything has type-checked, and it must not be the place
 * where adding a language is forgotten: a `messages/<code>/` that exists and
 * is never bundled would work in dev (where `request.ts` loads the files one
 * by one) and silently fall back to English in production, which is the worst
 * of the possible failures -- invisible until someone reports it.
 *
 * That the directories and the platform's declared locale set agree is
 * checked by `scripts/audit-i18n-usage.mjs`, which can read both. Here we
 * only build what is there.
 */
function discoverLocales(): string[] {
  return readdirSync(MESSAGES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/**
 * Convert a kebab-case filename (without .json) to a camelCase namespace key.
 * e.g. "eam-data-architecture" -> "eamDataArchitecture"
 *      "board-kpi" -> "boardKpi"
 *      "common" -> "common"
 */
function filenameToCamelCase(filename: string): string {
  return filename.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

function buildLocale(locale: string): void {
  const localeDir = join(MESSAGES_DIR, locale);
  if (!existsSync(localeDir)) {
    console.error(`Locale directory not found: ${localeDir}`);
    process.exit(1);
  }

  const files = readdirSync(localeDir)
    .filter((f) => f.endsWith(".json"))
    .sort();

  const merged: Record<string, unknown> = {};

  for (const file of files) {
    const filePath = join(localeDir, file);
    const namespaceName = filenameToCamelCase(basename(file, ".json"));
    const content = JSON.parse(readFileSync(filePath, "utf-8"));
    merged[namespaceName] = content;
  }

  // Spread common into root for backward compatibility (useTranslations("nav.xxx"))
  // Common content is available both at root level and under "common" key.
  //
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-05] The `common` key used to be
  // overwritten by the whole common.json, which shadowed the NESTED `common`
  // node inside it ({loading, error, total, errorTitle, retry, …}). Both
  // `useTranslations("common") + t("errorTitle")` and
  // `useTranslations() + t("common.error")` therefore resolved to undefined.
  // The nested node is merged into the namespace instead. This merge is
  // mirrored in `apps/web/src/i18n/request.ts` (`mergeCommonNamespace`) and
  // `scripts/audit-i18n-usage.mjs` fails CI if the two bundles drift apart.
  const commonContent = (merged.common ?? {}) as Record<string, unknown>;
  const nestedCommon = (commonContent.common ?? {}) as Record<string, unknown>;
  const result = {
    ...commonContent,
    ...merged,
    common: { ...commonContent, ...nestedCommon },
  };

  const outPath = join(MESSAGES_DIR, `${locale}.json`);
  writeFileSync(outPath, JSON.stringify(result, null, 2) + "\n", "utf-8");
  console.log(
    `Built ${outPath} (${files.length} namespaces, ${(JSON.stringify(result).length / 1024).toFixed(1)} KB)`,
  );
}

const locales = discoverLocales();
if (locales.length === 0) {
  console.error(`No locale directories found under ${MESSAGES_DIR}`);
  process.exit(1);
}

for (const locale of locales) {
  buildLocale(locale);
}

console.log(`Message bundles built successfully (${locales.join(", ")}).`);
