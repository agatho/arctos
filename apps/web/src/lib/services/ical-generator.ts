// Sprint 17: iCal Feed Generator
// Generates RFC 5545 compliant iCal feeds for calendar subscription
// Window: 1 month past + 12 months future

import { getCalendarEvents } from "./calendar-aggregation";
import type { AggregatedCalendarEvent } from "@grc/shared";

import { calendarEventTitle } from "@/lib/calendar-event-title";
import { enumLabel } from "@/lib/enum-label";
import { outputTranslator } from "@/lib/output-i18n";
import type { OutputLocale } from "@/lib/output-locale";

/** Convert a date string to iCal DTSTART format (UTC) */
function toICalDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** [OP-508] A calendar day (YYYY-MM-DD) as an iCal DATE value. */
function toICalDay(day: string): string {
  return day.replace(/-/g, "");
}

/** The day after `day`, for the exclusive DTEND of an all-day event. */
function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Escape special characters for iCal text values */
function escapeICalText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

/**
 * [OP-508] RFC 5545 §3.1: content lines longer than 75 octets are folded,
 * continued on the next line after a single space. Folding by octets, not
 * characters, so a multi-byte character is never split.
 */
export function foldLine(line: string): string {
  if (Buffer.byteLength(line, "utf8") <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  let limit = 75;
  for (const ch of line) {
    const len = Buffer.byteLength(ch, "utf8");
    if (size + len > limit) {
      parts.push(current);
      current = "";
      size = 0;
      limit = 74; // continuation lines start with a space
    }
    current += ch;
    size += len;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/**
 * A deterministic UID per occurrence. [OP-508] The id, not the entity id:
 * every occurrence of a recurring event shares the entity id, and a feed with
 * duplicate UIDs shows one of them or none.
 */
function generateUid(event: AggregatedCalendarEvent): string {
  return `${event.entityType}-${event.id}@arctos.grc`;
}

/** Build a single VEVENT block */
export function buildVEvent(
  event: AggregatedCalendarEvent,
  locale: OutputLocale,
  stamp: Date = new Date(),
): string {
  const t = outputTranslator(locale, "calendar");
  const enums = outputTranslator(locale, "enums");
  const lines: string[] = ["BEGIN:VEVENT", `UID:${generateUid(event)}`];

  // [OP-508] A date without a time of day is an all-day entry. As a UTC
  // midnight timestamp it showed at 01:00 or 02:00 in Germany and on the
  // previous day west of UTC.
  if (event.allDay) {
    lines.push(`DTSTART;VALUE=DATE:${toICalDay(event.day)}`);
    lines.push(`DTEND;VALUE=DATE:${toICalDay(nextDay(event.day))}`);
  } else {
    lines.push(`DTSTART:${toICalDate(event.startAt)}`);
    lines.push(`DTEND:${toICalDate(event.endAt ?? event.startAt)}`);
  }

  const title = calendarEventTitle(event, locale, t, enums);
  lines.push(`SUMMARY:${escapeICalText(title)}`);
  const moduleName =
    event.module === "manual" ? t("moduleManual") : event.module.toUpperCase();
  lines.push(
    `DESCRIPTION:${escapeICalText(
      `${t("moduleFilter")}: ${moduleName} | ${t("eventType")}: ${enumLabel(t, "types", event.eventType)}`,
    )}`,
  );
  lines.push(`CATEGORIES:${escapeICalText(moduleName)}`);
  // [OP-508] An overdue event was published as CANCELLED, which calendar
  // clients strike through or hide: the opposite of what overdue means.
  lines.push("STATUS:CONFIRMED");

  lines.push(`DTSTAMP:${toICalDate(stamp.toISOString())}`);
  lines.push("END:VEVENT");

  return lines.map(foldLine).join("\r\n");
}

/** Generate a full iCal feed for a user/org combination */
export async function generateICalFeed(
  orgId: string,
  locale: OutputLocale,
): Promise<string> {
  const now = new Date();
  const oneMonthAgo = new Date(
    now.getFullYear(),
    now.getMonth() - 1,
    now.getDate(),
  );
  const twelveMonthsAhead = new Date(
    now.getFullYear(),
    now.getMonth() + 12,
    now.getDate(),
  );

  const events = await getCalendarEvents(
    orgId,
    oneMonthAgo,
    twelveMonthsAhead,
    {},
  );

  const vevents = events.map((event) => buildVEvent(event, locale, now));
  const t = outputTranslator(locale, "calendar");

  // [OP-508] X-WR-TIMEZONE:UTC is gone: every timestamp carries its own Z,
  // and the header made some clients shift the all-day entries.
  const calendar = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ARCTOS//Compliance Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    foldLine(`X-WR-CALNAME:${escapeICalText(`ARCTOS · ${t("title")}`)}`),
    ...vevents,
    "END:VCALENDAR",
  ].join("\r\n");

  return calendar;
}
