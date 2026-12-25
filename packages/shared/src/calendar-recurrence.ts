// [OP-504] Occurrences of a recurring compliance calendar event.
//
// An event stores its first date (start_at), its recurrence and its anchor
// day (recurrence_day, 1-31): the day of the month the series is meant to
// fall on. Occurrence n is computed from the first date's month plus
// n recurrence steps, on the anchor day clamped to THAT month's length:
//
//   anchor 31, monthly from 2026-01-31 → 01-31, 02-28, 03-31, 04-30, 05-31
//   anchor 31, quarterly from 2026-06-30 → 06-30, 09-30, 12-31, 03-31
//
// Before OP-504 each occurrence was start_at + n steps. Postgres clamps
// that per occurrence too, but from the first date's day — and when the
// first date had already been clamped (a template "31st" first due on
// 30 June) every later occurrence inherited the 30th.
//
// All arithmetic is in UTC, like the SQL twin compliance_calendar_occurrence()
// (migration 0521), which the calendar, the completions route and the digest
// cron use. Occurrence n = 0 is always the first date itself.

import type { CalendarRecurrence } from "./types/calendar";

/** Months per step of the month-based recurrences; weekly/none have none. */
const RECURRENCE_MONTHS: Partial<Record<CalendarRecurrence, number>> = {
  monthly: 1,
  quarterly: 3,
  semiannually: 6,
  annually: 12,
};

function daysInMonthUtc(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/**
 * Date of occurrence `n` of a series, or null when a one-off event is asked
 * for an occurrence after its only one. `anchorDay` null means the first
 * date's own day.
 */
export function calendarOccurrenceAt(
  start: Date,
  recurrence: CalendarRecurrence,
  anchorDay: number | null,
  n: number,
): Date | null {
  if (n === 0) return new Date(start.getTime());
  if (recurrence === "weekly") {
    return new Date(start.getTime() + n * 7 * 24 * 60 * 60 * 1000);
  }
  const step = RECURRENCE_MONTHS[recurrence];
  if (!step) return null;

  const months = start.getUTCMonth() + n * step;
  const year = start.getUTCFullYear() + Math.floor(months / 12);
  const monthIndex = ((months % 12) + 12) % 12;
  const day = Math.min(
    anchorDay ?? start.getUTCDate(),
    daysInMonthUtc(year, monthIndex),
  );
  const timeOfDay =
    start.getTime() -
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  return new Date(Date.UTC(year, monthIndex, day) + timeOfDay);
}

/**
 * The anchor day an event keeps for `start`: `intendedDay` when the first
 * date is that day clamped to its month (31 → 30 June), otherwise the first
 * date's own day. The same rule as the BEFORE trigger on
 * compliance_calendar_event (0521), so the route and the database agree.
 */
export function calendarAnchorDay(
  start: Date,
  intendedDay?: number | null,
): number {
  const day = start.getUTCDate();
  if (!intendedDay || intendedDay < 1 || intendedDay > 31) return day;
  const dim = daysInMonthUtc(start.getUTCFullYear(), start.getUTCMonth());
  return Math.min(intendedDay, dim) === day ? intendedDay : day;
}
