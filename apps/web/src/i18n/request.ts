import { getRequestConfig } from "next-intl/server";
// [OP-326] The two constants and the cookie read used to be declared here.
// That was sound while this file was the only reader -- and it was not: four
// mail call sites had to choose a locale too, and chose a hardcoded "en", so
// the page and the message about it disagreed. The resolution now lives in
// one module that both sides import, and `readRequestLocale()` carries the
// rule for who may read the cookie at all.
import { DEFAULT_LOCALE } from "@grc/shared/locales";
import { readRequestLocale } from "@/lib/request-locale";

/**
 * Load all namespace files individually (fallback for dev mode when
 * the pre-built bundle doesn't exist, preserving hot-reload on individual files).
 */
async function loadIndividualFiles(locale: string) {
  const namespaceMap: Array<[string, string]> = [
    ["common", "common"],
    ["identity", "identity"],
    ["registration", "registration"],
    ["import", "import"],
    ["dashboard", "dashboard"],
    ["fair", "fair"],
    ["graph", "graph"],
    ["copilot", "copilot"],
    ["automation", "automation"],
    ["reporting", "reporting"],
    ["simulator", "simulator"],
    ["analytics", "analytics"],
    ["benchmarking", "benchmarking"],
    ["predictions", "predictions"],
    ["propagation", "propagation"],
    ["regulatory", "regulatory"],
    ["board-kpi", "boardKpi"],
    ["erm-advanced", "ermAdvanced"],
    ["erm-evaluation", "ermEvaluation"],
    ["ics-advanced", "icsAdvanced"],
    ["audit-advanced", "auditAdvanced"],
    ["bcms-advanced", "bcmsAdvanced"],
    ["dpms-advanced", "dpmsAdvanced"],
    ["tprm-advanced", "tprmAdvanced"],
    ["esg-advanced", "esgAdvanced"],
    ["bpm-advanced", "bpmAdvanced"],
    ["bpm-derived", "bpmDerived"],
    ["bpm-overhaul", "bpmOverhaul"],
    ["process-portal", "processPortal"],
    ["process-map", "processMap"],
    // [ARCTOS-FULL-2026-08-31 · OP-001] The maintenance forms for the GRC
    // diagram data (lanes, SoD rules, step RACI, step BIA).
    ["process-grc", "processGrc"],
    ["whistleblowing-advanced", "whistleblowingAdvanced"],
    ["platform-advanced", "platformAdvanced"],
    ["eam", "eam"],
    ["eam-dashboards", "eamDashboards"],
    ["eam-data-architecture", "eamDataArchitecture"],
    ["eam-ai", "eamAi"],
    ["eam-catalog", "eamCatalog"],
    ["eam-governance", "eamGovernance"],
    ["connectors", "connectors"],
    ["evidence-review", "evidenceReview"],
    ["control-testing", "controlTesting"],
    ["predictive-risk", "predictiveRisk"],
    ["isms-intelligence", "ismsIntelligence"],
    ["marketplace", "marketplace"],
    ["portals", "portals"],
    ["academy", "academy"],
    ["simulations", "simulations"],
    ["community", "community"],
    ["programme", "programme"],
    ["risk-quantification", "riskQuantification"],
    ["data-sovereignty", "dataSovereignty"],
    ["role-dashboards", "roleDashboards"],
    ["bi-reporting", "biReporting"],
    ["dora", "dora"],
    ["ai-act", "aiAct"],
    ["tax-cms", "taxCms"],
    ["nis2", "nis2"],
    ["cve", "cve"],
    ["certifications", "certifications"],
    ["horizon-scanner", "horizonScanner"],
    ["cert-wizard", "certWizard"],
    ["abac", "abac"],
    // [ARCTOS-FULL-2026-08-31 · OP-070] Wave 6b: the admin views under
    // `app/(dashboard)/admin/**`, until then hard-wired throughout.
    ["admin", "admin"],
    ["agents", "agents"],
    ["extensions", "extensions"],
    ["translations", "translations"],
    ["onboarding", "onboarding"],
    ["performance", "performance"],
    ["billing", "billing"],
    ["grc-ux", "grcUx"],
    ["mobile", "mobile"],
    ["developer-portal", "developerPortal"],
    ["attack-paths", "attackPaths"],
    ["correlation", "correlation"],
    ["cci", "cci"],
    ["management-review", "managementReview"],
    ["document-signature", "documentSignature"],
    ["ai-assist", "aiAssist"],
    // [ARCTOS-FULL-2026-08-31 / WP12 · S14-07] `frameworks` (61 keys) existed
    // in messages/{de,en}/ and was picked up by the build-time bundler
    // (`scripts/build-messages.ts` scans the directory), but was missing from
    // this hand-maintained list. Result: the namespace worked in production
    // and vanished in dev and in every fallback path — including the ~20
    // `t("frameworks.…")` calls in connectors/framework-mappings.
    // `scripts/audit-i18n-usage.mjs` now fails CI if the two ever diverge
    // again; the list has to stay explicit because the bundler needs static
    // `import()` specifiers.
    ["frameworks", "frameworks"],
    // [WP12 · S14-10] Accessible names for the BPMN canvas, its overlays and
    // the tabular alternative view.
    ["bpmn", "bpmn"],
    // [OP-497] Labels of server-generated output (exports, PDFs, sentences a
    // route builds), read on the server through `lib/output-i18n.ts`.
    ["server-output", "serverOutput"],
    // [OP-532] Texts of the module handbook sheet (`lib/module-handbook.ts`
    // keeps only its structure).
    ["handbook", "handbook"],
  ];

  const modules = await Promise.all(
    namespaceMap.map(([file]) =>
      import(`../../messages/${locale}/${file}.json`).catch(() => ({
        default: {},
      })),
    ),
  );

  const merged: Record<string, unknown> = {};
  for (let i = 0; i < namespaceMap.length; i++) {
    merged[namespaceMap[i][1]] = modules[i].default;
  }

  return mergeCommonNamespace(merged);
}

/**
 * [ARCTOS-FULL-2026-08-31 / WP12 · S14-05] Assemble the message tree.
 *
 * `common.json` is exposed twice: once as the `common` namespace and once
 * spread into the root, so that `useTranslations()` + `t("nav.x")` works. The
 * previous form was
 *
 *     { ...merged.common, ...merged }
 *
 * and it had a defect that accounted for four of the 21 missing keys in
 * S14-05: `common.json` contains a NESTED `common` node
 * (`{loading, error, total, errorTitle, retry, …}`), but `...merged` then
 * overwrote the `common` key with the whole file. So both spellings failed —
 * `useTranslations("common")` + `t("errorTitle")` resolved against the file
 * root, and `useTranslations()` + `t("common.error")` resolved against the
 * file as well. `ErrorRetry`, used on 16 pages, rendered the literal strings
 * "common.errorTitle" and "common.retry" in every error state.
 *
 * Merging the nested node INTO the namespace makes both spellings resolve to
 * the same messages without duplicating them in the catalogue.
 * `apps/web/scripts/build-messages.ts` performs the identical merge, and
 * `scripts/audit-i18n-usage.mjs` fails if the two ever drift.
 */
export function mergeCommonNamespace(
  merged: Record<string, unknown>,
): Record<string, unknown> {
  const commonFile = (merged.common ?? {}) as Record<string, unknown>;
  const nested = (commonFile.common ?? {}) as Record<string, unknown>;
  const commonNamespace = { ...commonFile, ...nested };
  return { ...commonFile, ...merged, common: commonNamespace };
}

/** Deep merge, `override` winning, used for the DE fallback below. */
function deepMerge(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override)) {
    const b = out[k];
    if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      b &&
      typeof b === "object" &&
      !Array.isArray(b)
    ) {
      out[k] = deepMerge(
        b as Record<string, unknown>,
        v as Record<string, unknown>,
      );
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Load messages for a locale. Tries the pre-built single bundle first
 * (generated by scripts/build-messages.ts). Falls back to loading
 * individual namespace files for dev mode hot-reload.
 */
async function loadMessages(locale: string) {
  try {
    const bundle = (await import(`../../messages/${locale}.json`)).default;
    return bundle;
  } catch {
    // Pre-built bundle not found — load individual files (dev mode)
    return await loadIndividualFiles(locale);
  }
}

export default getRequestConfig(async () => {
  const locale: string = await readRequestLocale();

  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-06] The cross-locale fallback that
  // `AGENTS.md` and ADR-022 both promise did not exist: this function
  // returned `messages: await loadMessages(locale)` and nothing else.
  // next-intl v4 does not fall back to another locale on its own, so a
  // missing key rendered its own path as visible text. That is what turned
  // S14-05 from cosmetic into a visible defect.
  //
  // Implemented as a deep merge of the DEFAULT locale UNDER the requested one
  // rather than via `getMessageFallback`, because the merge also covers
  // `t.rich`, `t.raw` and ICU argument resolution, which a per-message
  // fallback hook does not.
  //
  // [OP-341] The merge base was German and is now `DEFAULT_LOCALE`, i.e.
  // English. For the two shipped catalogues this changes nothing measurable
  // -- parity is clean in both directions (`scripts/audit-i18n-coverage.mjs`:
  // 0 missing either way), so the merge fills nothing in either case. It
  // changes everything for the third catalogue: a locale that translates
  // `common.json` and nothing else now renders the rest in English, which is
  // the whole reason a partial catalogue is a usable thing to ship. Serving
  // the untranslated nine tenths in German would have made every new language
  // worse than no language.
  const messages = await loadMessages(locale);
  if (locale === DEFAULT_LOCALE) {
    return { locale, messages };
  }
  const fallback = await loadMessages(DEFAULT_LOCALE);
  return {
    locale,
    messages: deepMerge(
      fallback as Record<string, unknown>,
      messages as Record<string, unknown>,
    ),
  };
});
