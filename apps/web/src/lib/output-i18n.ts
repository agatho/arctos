// [OP-497] Labels and formats for output the server generates.
//
// Route handlers and report builders have no next-intl request scope that
// follows the language chosen by `lib/output-locale.ts` (the request config
// always answers with the visitor's cookie locale). They read the message
// catalogues directly instead — the same JSON the pages use, so a status is
// called the same in the list, in the CSV and in the PDF:
//
//   const t = outputTranslator(locale, "serverOutput.exports.risks");
//   t("colTitle")                                  // "Titel" / "Title"
//   outputEnumLabel(locale, "severity", "high")    // "Hoch" / "High"
//   outputLabel(locale, "risk.status", r.status)   // module vocabulary
//   const f = outputFormatter(locale);
//   f.day("2027-02-08")                            // "08.02.2027" / "02/08/2027"
//
// The tree is `common.json` (spread to the root, as the pages see it) plus
// the `serverOutput` namespace. A route that needs another namespace builds
// a translator with `translatorFromTrees` over its own JSON import.
//
// Interpolation supports `{name}` placeholders only; keys read here must not
// use ICU plural or select syntax.

import deCommon from "../../messages/de/common.json";
import enCommon from "../../messages/en/common.json";
import deServerOutput from "../../messages/de/server-output.json";
import enServerOutput from "../../messages/en/server-output.json";
import { enumLabel, type SharedEnumGroup } from "@/lib/enum-label";
import {
  formatDate,
  formatDateTime,
  formatDay,
  formatNumber,
  formatPercent,
} from "@/lib/format";
import type { OutputLocale } from "@/lib/output-locale";
import { DEFAULT_TIME_ZONE, LOCALE_INTL_TAGS } from "@grc/shared/locales";

type Tree = Record<string, unknown>;

/** A translator of the shape `enumLabel` accepts. */
export interface OutputTranslator {
  (key: string, params?: Record<string, string | number>): string;
  has(key: string): boolean;
}

function buildTree(common: Tree, serverOutput: Tree): Tree {
  // Mirrors `mergeCommonNamespace` in i18n/request.ts: common.json at the
  // root and, merged with its nested `common` node, as `common`.
  const nested = (common.common ?? {}) as Tree;
  return {
    ...common,
    common: { ...common, ...nested },
    serverOutput,
  };
}

const TREES: Record<OutputLocale, Tree> = {
  de: buildTree(deCommon as Tree, deServerOutput as Tree),
  en: buildTree(enCommon as Tree, enServerOutput as Tree),
};

function lookup(tree: Tree, path: string): string | undefined {
  let node: unknown = tree;
  for (const part of path.split(".")) {
    if (!node || typeof node !== "object") return undefined;
    node = (node as Tree)[part];
  }
  return typeof node === "string" ? node : undefined;
}

function interpolate(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/**
 * A translator over `primary` with `fallback` (the German tree) beneath it.
 * A key missing from both returns the key itself, as next-intl does, so a
 * gap is visible rather than silent.
 */
export function translatorFromTrees(
  primary: Tree,
  fallback: Tree,
  namespace = "",
): OutputTranslator {
  const full = (key: string) => (namespace ? `${namespace}.${key}` : key);
  const t = ((key: string, params?: Record<string, string | number>) => {
    const path = full(key);
    const template = lookup(primary, path) ?? lookup(fallback, path);
    return template === undefined ? path : interpolate(template, params);
  }) as OutputTranslator;
  t.has = (key: string) => {
    const path = full(key);
    return (
      lookup(primary, path) !== undefined ||
      lookup(fallback, path) !== undefined
    );
  };
  return t;
}

/** A translator over common.json + serverOutput in `locale`. */
export function outputTranslator(
  locale: OutputLocale,
  namespace = "",
): OutputTranslator {
  return translatorFromTrees(TREES[locale] ?? TREES.de, TREES.de, namespace);
}

/**
 * The catalogue label of `value` under `prefix` (a path in the tree, e.g.
 * `risk.status`), or the value as stored when there is none.
 */
export function outputLabel(
  locale: OutputLocale,
  prefix: string,
  value: string | number | boolean | null | undefined,
  fallback = "",
): string {
  return enumLabel(outputTranslator(locale), prefix, value, fallback);
}

/**
 * A value of one of the shared vocabularies (`enums` in common.json, entity
 * types from `auditLabels.entities`, roles from `roles`) — the server-side
 * twin of `useEnumLabel()`.
 */
export function outputEnumLabel(
  locale: OutputLocale,
  group: SharedEnumGroup,
  value: string | number | boolean | null | undefined,
  fallback = "",
): string {
  const prefix =
    group === "entityType"
      ? "auditLabels.entities"
      : group === "role"
        ? "roles"
        : `enums.${group}`;
  return outputLabel(locale, prefix, value, fallback);
}

/**
 * Date, number and yes/no formatting in `locale`; empty input gives "".
 *
 * [OP-506] Timestamps (`date`, `dateTime`, `longDate`) are shown in
 * `timeZone` — the organisation's (`organisationTimeZone`), defaulting to
 * DEFAULT_TIME_ZONE. The server runs in UTC, so without a zone a breach
 * deadline at 01:30 local time read 23:30 of the previous day. Calendar days
 * (`day`) are zone-free.
 */
export function outputFormatter(
  locale: OutputLocale,
  timeZone: string = DEFAULT_TIME_ZONE,
) {
  const valid = (d: string | Date | null | undefined): Date | null => {
    if (d == null || d === "") return null;
    const date = d instanceof Date ? d : new Date(d);
    return Number.isNaN(date.getTime()) ? null : date;
  };
  return {
    locale,
    /** The IETF tag for `Intl` APIs the helpers below do not cover. */
    intlTag: LOCALE_INTL_TAGS[locale],
    /** A calendar day (`YYYY-MM-DD`), in UTC. */
    day: (d: string | Date | null | undefined) => formatDay(d, locale, ""),
    /** A timestamp as a date. */
    date: (d: string | Date | null | undefined) => {
      const v = valid(d);
      return v ? formatDate(v, locale, timeZone) : "";
    },
    /** A timestamp as date and time. */
    dateTime: (d: string | Date | null | undefined) => {
      const v = valid(d);
      return v ? formatDateTime(v, locale, timeZone) : "";
    },
    /** A long-form date ("8. Februar 2027" / "February 8, 2027"). */
    longDate: (d: string | Date | null | undefined) => {
      const v = valid(d);
      return v
        ? new Intl.DateTimeFormat(LOCALE_INTL_TAGS[locale], {
            year: "numeric",
            month: "long",
            day: "numeric",
            timeZone,
          }).format(v)
        : "";
    },
    number: (
      n: number | string | null | undefined,
      opts?: Intl.NumberFormatOptions,
    ) => {
      if (n == null || n === "") return "";
      const v = typeof n === "number" ? n : Number(n);
      return Number.isNaN(v) ? String(n) : formatNumber(v, locale, opts);
    },
    percent: (n: number | null | undefined) =>
      n == null || Number.isNaN(n) ? "" : formatPercent(n, locale),
    currency: (
      n: number | string | null | undefined,
      currency: string,
      opts?: Intl.NumberFormatOptions,
    ) => {
      if (n == null || n === "") return "";
      const v = typeof n === "number" ? n : Number(n);
      return Number.isNaN(v)
        ? String(n)
        : formatNumber(v, locale, { style: "currency", currency, ...opts });
    },
    yesNo: (b: boolean | null | undefined) =>
      b == null ? "" : outputEnumLabel(locale, "yesNo", b ? "true" : "false"),
  };
}
