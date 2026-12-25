// Date, number, and percentage formatting helpers (S1-20)
// Uses Intl.DateTimeFormat and Intl.NumberFormat for locale-aware formatting.
// Conventions per AGENTS.md:
//   DE: dd.MM.yyyy / 1.234,56
//   EN: MM/dd/yyyy / 1,234.56

import {
  LOCALE_INTL_TAGS,
  formatTimestampIn,
  matchLocale,
} from "@grc/shared/locales";

// [OP-497] The tags come from the platform locale set rather than a local
// copy; an unknown locale formats as German, the documented fallback.
function resolveLocale(locale: string): string {
  return LOCALE_INTL_TAGS[matchLocale(locale) ?? "de"];
}

function toDate(date: string | Date): Date {
  return typeof date === "string" ? new Date(date) : date;
}

/**
 * Format a date as a short date string.
 * DE: dd.MM.yyyy (e.g., 25.03.2026)
 * EN: MM/dd/yyyy (e.g., 03/25/2026)
 */
export function formatDate(
  date: string | Date,
  locale: string = "de",
  /** [OP-506] The day of a timestamp depends on the zone; server output passes the organisation's. */
  timeZone?: string,
): string {
  const d = toDate(date);
  const resolved = resolveLocale(locale);

  // Intl.DateTimeFormat with explicit 2-digit parts for consistent output
  const fmt = new Intl.DateTimeFormat(resolved, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(timeZone ? { timeZone } : {}),
  });
  return fmt.format(d);
}

/**
 * [OP-497] Format a calendar day — a SQL `date` delivered as `YYYY-MM-DD` —
 * read and shown in UTC, so the day never moves in a time zone west of UTC.
 * Empty or unparseable input yields `fallback`.
 */
export function formatDay(
  day: string | Date | null | undefined,
  locale: string = "de",
  fallback: string = "",
): string {
  if (day == null || day === "") return fallback;
  const d =
    typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
      ? new Date(`${day}T00:00:00Z`)
      : toDate(day);
  if (Number.isNaN(d.getTime())) return fallback;
  return new Intl.DateTimeFormat(resolveLocale(locale), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

/**
 * Format a date with time.
 * DE: dd.MM.yyyy HH:mm (e.g., 25.03.2026 14:30)
 * EN: MM/dd/yyyy h:mm AM/PM (e.g., 03/25/2026 2:30 PM)
 *
 * [OP-506] With `timeZone` (server output: the organisation's zone, see
 * `organisationTimeZone`), the time is shown in that zone and carries the
 * zone's short name ("25.03.2026, 14:30 MEZ"). Without it the runtime's zone
 * is used — the browser's on a page, UTC on the server.
 */
export function formatDateTime(
  date: string | Date,
  locale: string = "de",
  timeZone?: string,
): string {
  if (timeZone) return formatTimestampIn(date, locale, timeZone);
  const d = toDate(date);
  const resolved = resolveLocale(locale);

  if (matchLocale(locale) === "en") {
    // EN: MM/dd/yyyy h:mm AM/PM
    const datePart = new Intl.DateTimeFormat(resolved, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(d);

    const timePart = new Intl.DateTimeFormat(resolved, {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(d);

    return `${datePart} ${timePart}`;
  }

  // DE: dd.MM.yyyy HH:mm
  const datePart = new Intl.DateTimeFormat(resolved, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);

  const timePart = new Intl.DateTimeFormat(resolved, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);

  return `${datePart} ${timePart}`;
}

/**
 * Format a number with locale-appropriate grouping and decimal separators.
 * DE: 1.234,56
 * EN: 1,234.56
 */
export function formatNumber(
  num: number,
  locale: string = "de",
  options?: Intl.NumberFormatOptions,
): string {
  const resolved = resolveLocale(locale);
  return new Intl.NumberFormat(resolved, options).format(num);
}

/**
 * Format a number as a percentage.
 * DE: 85,5 % (with non-breaking space before %)
 * EN: 85.5%
 */
export function formatPercent(num: number, locale: string = "de"): string {
  const resolved = resolveLocale(locale);
  // Intl percent style multiplies by 100, so divide first
  const fmt = new Intl.NumberFormat(resolved, {
    style: "percent",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
  return fmt.format(num / 100);
}
