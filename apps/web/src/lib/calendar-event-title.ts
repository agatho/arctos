// [OP-508] Title of a calendar event in the reader's language.
//
// The aggregation used to build titles in SQL with English prefixes
// ("DSR: access", "Breach 72h: ...", "Finding Due: ..."), so the German
// calendar, the dashboard widget and the iCal feed all showed them. It now
// answers the source's own title and the event type; the prefix comes from
// the `calendar.sourceTitle` catalogue, here, for the page (next-intl) and
// for the feed (outputTranslator) alike.
import type { AggregatedCalendarEvent } from "@grc/shared";

import { enumLabel } from "@/lib/enum-label";

/** The part of a translator this helper uses (next-intl or outputTranslator). */
interface TitleTranslator {
  (key: string, values?: Record<string, string>): string;
  has(key: string): boolean;
}

type TitledEvent = Pick<
  AggregatedCalendarEvent,
  "title" | "template" | "eventType" | "entityType"
> & { detail?: string | null };

/**
 * An event created from a template stores its title in the creator's
 * language; as long as that title is still the template's (in either
 * language), the template's name in the viewer's language is shown instead.
 * An edited title is shown as is. (OP-501)
 */
function manualTitle(event: TitledEvent, locale: string): string {
  const tpl = event.template;
  if (!tpl) return event.title;
  if (event.title !== tpl.name && event.title !== tpl.nameDe) {
    return event.title;
  }
  return (locale === "de" ? tpl.nameDe : null) ?? tpl.name;
}

/**
 * @param t       translator bound to the `calendar` namespace
 * @param enums   translator bound to the shared `enums` vocabulary
 */
export function calendarEventTitle(
  event: TitledEvent,
  locale: string,
  t?: TitleTranslator,
  enums?: TitleTranslator,
): string {
  if (event.entityType === "calendar_event") return manualTitle(event, locale);
  if (!t) return event.title;

  // A data subject request has no title of its own; its subject is the
  // request type. The person's name stays out of the calendar.
  const subject =
    event.eventType === "dsr_deadline" && enums
      ? enumLabel(enums, "dsrType", event.title)
      : event.title;

  const variant = event.detail
    ? `sourceTitle.${event.eventType}_${event.detail}`
    : null;
  if (variant && t.has(variant)) return t(variant, { subject });
  const key = `sourceTitle.${event.eventType}`;
  return t.has(key) ? t(key, { subject }) : event.title;
}
