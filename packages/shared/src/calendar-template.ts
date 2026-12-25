// [OP-501] Compliance calendar templates: "create from template".
//
// The templates live in the platform catalog c1040000-… (migrations 0104 and
// 0519). Each catalog entry carries its schedule in `metadata`:
//   event_type      review | deadline | training | workshop | …
//   recurrence      annually | semiannually | quarterly | monthly | weekly | none
//   default_month   1-12   month of the (first) due date
//   default_day     1-31   day of the due date (clamped to the month's length);
//                          the event keeps it as its anchor day (OP-504)
//   duration_days   how many calendar days the event spans
//   responsible_role, framework_refs, module_scope
//
// Applying a template creates ONE recurring compliance_calendar_event. Its
// occurrences are derived at query time (OP-364) from its first date and its
// anchor day (OP-504, calendar-recurrence.ts); this module works out the
// first due date.

import { z } from "zod";

export const CALENDAR_TEMPLATE_CATALOG_ID =
  "c1040000-0000-0000-0000-000000000000";

const eventTypes = [
  "meeting",
  "workshop",
  "review",
  "training",
  "deadline",
  "other",
] as const;
const recurrences = [
  "none",
  "weekly",
  "monthly",
  "quarterly",
  "semiannually",
  "annually",
] as const;

/** Schedule of a template, as stored in catalog_entry.metadata. */
export const calendarTemplateMetadataSchema = z.object({
  event_type: z.enum(eventTypes),
  recurrence: z.enum(recurrences),
  default_month: z.number().int().min(1).max(12),
  default_day: z.number().int().min(1).max(31),
  duration_days: z.number().int().min(1).max(366).default(1),
  responsible_role: z.string().max(50).optional(),
  framework_refs: z.array(z.string().max(200)).max(50).default([]),
  module_scope: z.string().max(20).optional(),
});

export type CalendarTemplateMetadata = z.infer<
  typeof calendarTemplateMetadataSchema
>;

/** A template as GET /api/v1/calendar/templates returns it. */
export interface CalendarTemplate {
  id: string;
  code: string;
  name: string;
  nameDe: string | null;
  description: string | null;
  descriptionDe: string | null;
  eventType: CalendarTemplateMetadata["event_type"];
  recurrence: CalendarTemplateMetadata["recurrence"];
  defaultMonth: number;
  defaultDay: number;
  durationDays: number;
  responsibleRole: string | null;
  frameworkRefs: string[];
  moduleScope: string | null;
  /** false when the template's module is switched off for the organisation */
  moduleEnabled: boolean;
  /** first due date on or after today (YYYY-MM-DD) */
  nextDueDate: string;
  /** first dates of the live events already created from this template */
  appliedStartDates: string[];
}

// A real calendar day (2026-02-31 is rejected). isCalendarDay is a hoisted
// function declaration further down.
const isoDay = z.string().refine((v) => isCalendarDay(v), {
  message: "expected a day as YYYY-MM-DD",
});

/** Body of POST /api/v1/calendar/templates/apply. */
export const applyCalendarTemplatesSchema = z.object({
  /** Earliest first due date; each template's own month/day is used from here. */
  startDate: isoDay,
  /** Person responsible for every created event; must belong to the org. */
  ownerId: z.guid().optional(),
  /** Language the title and description are written in. */
  language: z.enum(["de", "en"]).default("de"),
  items: z
    .array(
      z.object({
        templateId: z.guid(),
        /** Overrides the computed first due date. */
        firstDueDate: isoDay.optional(),
      }),
    )
    .min(1)
    .max(100)
    .refine(
      (items) => new Set(items.map((i) => i.templateId)).size === items.length,
      { message: "each template may appear only once" },
    ),
});

/** Body of POST /api/v1/calendar/events/:id/completions. */
export const calendarOccurrenceSchema = z.object({
  occurrenceIndex: z.number().int().min(0).max(520),
});

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function day(year: number, month: number, dayOfMonth: number): string {
  // Normalise month overflow (13 → January of the next year).
  const y = year + Math.floor((month - 1) / 12);
  const m = ((((month - 1) % 12) + 12) % 12) + 1;
  const d = Math.min(dayOfMonth, daysInMonth(y, m));
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** True when `value` is a real calendar day in the form YYYY-MM-DD. */
export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

/**
 * First due date of a template on or after `from` (YYYY-MM-DD):
 *   annually / none — the template's month and day, this year or next
 *   quarterly       — the template's day in the template's month or every
 *                     third month from it (e.g. 3 → March, June, Sep, Dec)
 *   semiannually    — the same with every sixth month (e.g. 3 → March, Sep)
 *   monthly         — the template's day, this month or next
 *   weekly          — `from` itself
 * A day beyond the month's length is clamped (31 → 30 in June, 28/29 in Feb).
 */
export function firstTemplateDueDate(
  meta: Pick<
    CalendarTemplateMetadata,
    "recurrence" | "default_month" | "default_day"
  >,
  from: string,
): string {
  const [fy, fm] = from.split("-").map(Number) as [number, number, number];
  const candidates: string[] = [];
  switch (meta.recurrence) {
    case "weekly":
      return from;
    case "monthly":
      candidates.push(day(fy, fm, meta.default_day));
      candidates.push(day(fy, fm + 1, meta.default_day));
      break;
    case "quarterly":
    case "semiannually": {
      const step = meta.recurrence === "quarterly" ? 3 : 6;
      const first = ((meta.default_month - 1) % step) + 1;
      for (let year = fy; year <= fy + 1; year++) {
        for (let m = first; m <= 12; m += step) {
          candidates.push(day(year, m, meta.default_day));
        }
      }
      break;
    }
    default:
      candidates.push(day(fy, meta.default_month, meta.default_day));
      candidates.push(day(fy + 1, meta.default_month, meta.default_day));
  }
  return candidates.find((c) => c >= from) ?? candidates.at(-1)!;
}

/** Last day of an event that starts on `first` and spans `durationDays`. */
export function templateEventLastDay(
  first: string,
  durationDays: number,
): string {
  const start = new Date(`${first}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() + Math.max(durationDays, 1) - 1);
  return start.toISOString().slice(0, 10);
}
