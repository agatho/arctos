/**
 * [OP-341] The platform's locale set, for the audit scripts.
 *
 * `packages/shared/src/locales.ts` is the single declaration of which
 * languages ARCTOS speaks. Three `.mjs` audits need it and none of them can
 * import it: they run as plain Node with no build step, and the declaration
 * is TypeScript. So it is read as text.
 *
 * The regexes are anchored on the exported names and the file fails loudly
 * when they stop matching, rather than returning an empty set -- an audit
 * that silently measures nothing is the failure mode this repository has been
 * bitten by before (#S08-26, and the four fail-open counters it removed).
 */
import fs from "node:fs";
import path from "node:path";

/** @param {string} repoRoot */
export function readLocaleSet(repoRoot) {
  const localesPath = path.join(repoRoot, "packages/shared/src/locales.ts");
  const source = fs.readFileSync(localesPath, "utf8");

  const declared = source.match(
    /export const SUPPORTED_LOCALES = \[([^\]]*)\] as const;/,
  );
  const fallback = source.match(
    /export const DEFAULT_LOCALE: SupportedLocale = "([a-z-]+)";/,
  );
  if (!declared || !fallback) {
    throw new Error(
      `cannot read SUPPORTED_LOCALES / DEFAULT_LOCALE from ${localesPath} — ` +
        `if they were renamed, update scripts/lib/locale-set.mjs with them`,
    );
  }

  const locales = [...declared[1].matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
  const defaultLocale = fallback[1];
  if (!locales.includes(defaultLocale)) {
    throw new Error(
      `DEFAULT_LOCALE "${defaultLocale}" is not in SUPPORTED_LOCALES [${locales.join(", ")}]`,
    );
  }
  return { locales, defaultLocale, localesPath };
}

/**
 * The locale directories that actually exist under `apps/web/messages/`.
 *
 * Directories only: the built runtime bundles (`de.json`, `en.json`) live in
 * the same folder.
 */
export function readLocaleDirs(repoRoot) {
  return fs
    .readdirSync(path.join(repoRoot, "apps/web/messages"), {
      withFileTypes: true,
    })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}
