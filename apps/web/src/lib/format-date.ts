// Locale-aware date / number formatters.
//
// #FE-HIGH-2: the frontend audit found 68 sites calling
// `.toLocaleDateString()` (and `.toLocaleString()`, `.toLocaleTimeString()`)
// WITHOUT a locale argument. Browser-default locale produces
// inconsistent output across machines — German users see
// "23.5.2026", English users see "5/23/2026", testing in a CI
// browser-without-locale gets "23/5/2026" or worse "Mon May 23
// 2026 11:00:00 GMT+0200". Snapshot tests are flakey, the audit
// log + exports are non-deterministic, and the German formats
// promised in AGENTS.md don't actually appear in DE locale UI.
//
// This module gives every page a single hook (`useDateFormat()`)
// that reads the next-intl locale and returns helpers that always
// pass the locale explicitly. The hook returns memoised functions
// so it's safe to use inline in render bodies.
//
// Server-side: use the `formatDate*` family directly, passing the
// locale as the first arg. The same helpers, no React dependency.
//
// Per AGENTS.md conventions:
//   DE = "dd.MM.yyyy"   → .toLocaleDateString("de-DE")
//   EN = "MM/dd/yyyy"   → .toLocaleDateString("en-US")
//
// The locale-to-tag mapping lives in `@grc/shared/locales`
// (`LOCALE_INTL_TAGS`), with the rest of the platform's locale set.

"use client";

import { useMemo } from "react";
import { useLocale } from "next-intl";
import {
  DEFAULT_LOCALE,
  LOCALE_INTL_TAGS,
  matchLocale,
  type SupportedLocale,
} from "@grc/shared/locales";

/**
 * The IETF tag to format with.
 *
 * [OP-341] This used to be a two-entry lookup with `"de-DE"` as its default,
 * which meant every locale the platform does not ship a catalogue for was
 * formatted in German order: `formatDate("fr", d)` gave "23.05.2026" to a
 * French reader. `Intl` itself speaks nearly every language, so there is no
 * reason to answer for it -- a tag we do not have a catalogue for is handed
 * to `Intl` as given, and only a tag `Intl` will not accept at all falls back
 * to the default locale.
 *
 * `getCanonicalLocales` is the guard rather than a regex: it is the same
 * grammar `DateTimeFormat` applies, and it throws `RangeError` on a
 * malformed tag, which is the one case where constructing a formatter would
 * throw too. A tag that is well-formed but unavailable does NOT throw -- the
 * runtime resolves it to its own closest match, which is the behaviour we
 * want for a long-tail language.
 */
function tag(locale: SupportedLocale | string): string {
  const matched = matchLocale(locale);
  if (matched) return LOCALE_INTL_TAGS[matched];
  try {
    const [canonical] = Intl.getCanonicalLocales(locale);
    if (canonical) return canonical;
  } catch {
    // Not a well-formed language tag. Nothing to honour.
  }
  return LOCALE_INTL_TAGS[DEFAULT_LOCALE];
}

/**
 * Format a Date / ISO-string / timestamp number as a date.
 * Default: short numeric (23.05.2026 / 05/23/2026).
 */
export function formatDate(
  locale: SupportedLocale | string,
  date: Date | string | number | null | undefined,
  opts?: Intl.DateTimeFormatOptions,
): string {
  if (date == null) return "—";
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(
    tag(locale),
    opts ?? { day: "2-digit", month: "2-digit", year: "numeric" },
  );
}

/**
 * [OP-477] Format a calendar day — a SQL `date` delivered as `YYYY-MM-DD` —
 * in the locale (27.10.2026 / 10/27/2026). Read and shown in UTC, so the day
 * never moves to the previous one in a time zone west of UTC.
 */
function formatDay(
  locale: SupportedLocale | string,
  day: string | null | undefined,
): string {
  return formatDate(locale, day, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Format a Date / ISO-string / timestamp number as date + time.
 * Default: short numeric date + 24h time without seconds.
 */
export function formatDateTime(
  locale: SupportedLocale | string,
  date: Date | string | number | null | undefined,
  opts?: Intl.DateTimeFormatOptions,
): string {
  if (date == null) return "—";
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(
    tag(locale),
    opts ?? {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    },
  );
}

/** Format a number with the active locale's grouping separator. */
export function formatNumber(
  locale: SupportedLocale | string,
  value: number | null | undefined,
  opts?: Intl.NumberFormatOptions,
): string {
  if (value == null || Number.isNaN(value)) return "—";
  return value.toLocaleString(tag(locale), opts);
}

/**
 * Format a monetary amount with the active locale.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-070/OP-190, Wave 6b] `formatNumber` has
 * existed since FE-HIGH-2; for MONEY there was nothing, and that is exactly
 * why 19 screen files contain
 * `new Intl.NumberFormat("de-DE", { style: "currency" })`. Neither the
 * detector in `scripts/audit-i18n-usage.mjs` nor the guard from Wave 5a sees
 * this form: both only know `toLocale*("xx-XX")`. The occurrences are
 * counted in `docs/UMSETZUNG-WELLE-6B.md`; the remedy is available from here
 * on, so that the switch is one line and not a decision.
 *
 * The currency code is deliberately a required argument: "EUR" is a
 * property of the amount, not of the locale.
 */
export function formatCurrency(
  locale: SupportedLocale | string,
  value: number | null | undefined,
  currency: string,
  opts?: Intl.NumberFormatOptions,
): string {
  if (value == null || Number.isNaN(value)) return "—";
  return value.toLocaleString(tag(locale), {
    style: "currency",
    currency,
    ...opts,
  });
}

/**
 * Compact currency figure for axis labels ("1,3 Mio. €" / "€1.3M").
 *
 * [ARCTOS-FULL-2026-08-31 · Wave 8d] Replaces four byte-for-byte identical
 * copies of `formatCompactEUR`, one in each of the four FAIR pages. The
 * replaced version had two defects, and only one of them was the locale:
 *
 *   1. It wrote `(v/1000).toFixed(0) + "k"`. For 999,999 that gives
 *      **"1000k"** — right below a tick labelled "1.0M". And 12,500
 *      became "13k". That is wrong in EVERY language.
 *   2. The decimal separator was hard-wired to the English point ("1.3M"),
 *      although the UI next to it was formatted in German.
 *
 * `notation: "compact"` solves both via CLDR: German does not abbreviate
 * below one million at all (12.500 € stays 12.500 €) and writes "Mio." above
 * it; English abbreviates from a thousand with "K". `trailingZeroDisplay`
 * keeps "0 €" instead of "0,0 €" on the zero line.
 *
 * The currency code is a required argument — for the same reason as with
 * `formatCurrency`: "EUR" belongs to the amount, not to the locale.
 */
export function formatCompactCurrency(
  locale: SupportedLocale | string,
  value: number | null | undefined,
  currency: string,
  opts?: Intl.NumberFormatOptions,
): string {
  if (value == null || Number.isNaN(value)) return "—";
  return value.toLocaleString(tag(locale), {
    style: "currency",
    currency,
    notation: "compact",
    compactDisplay: "short",
    maximumFractionDigits: 1,
    trailingZeroDisplay: "stripIfInteger",
    ...opts,
  });
}

/**
 * React hook — returns memoised date/number formatters that
 * already know the active locale. Use inside any "use client"
 * component:
 *
 *   const { formatDate, formatDateTime, formatNumber, formatCurrency } =
 *     useDateFormat();
 *   return <span>{formatDate(row.createdAt)}</span>;
 *
 * For server components: import the bare functions and pass
 * `locale` from getLocale() (or the route's locale segment).
 */
export function useDateFormat() {
  const locale = useLocale();
  return useMemo(
    () => ({
      formatDate: (
        d: Date | string | number | null | undefined,
        opts?: Intl.DateTimeFormatOptions,
      ) => formatDate(locale, d, opts),
      formatDay: (d: string | null | undefined) => formatDay(locale, d),
      formatDateTime: (
        d: Date | string | number | null | undefined,
        opts?: Intl.DateTimeFormatOptions,
      ) => formatDateTime(locale, d, opts),
      formatNumber: (
        n: number | null | undefined,
        opts?: Intl.NumberFormatOptions,
      ) => formatNumber(locale, n, opts),
      formatCurrency: (
        n: number | null | undefined,
        currency: string,
        opts?: Intl.NumberFormatOptions,
      ) => formatCurrency(locale, n, currency, opts),
      formatCompactCurrency: (
        n: number | null | undefined,
        currency: string,
        opts?: Intl.NumberFormatOptions,
      ) => formatCompactCurrency(locale, n, currency, opts),
      locale,
    }),
    [locale],
  );
}
