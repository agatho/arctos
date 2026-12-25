// [OP-515] The page a calendar entry opens. The calendar page and the
// upcoming-deadlines widget each kept their own copy of this map, and three
// of its targets had no page (`/audit/:id`, `/findings/:id`,
// `/esg/reports/:id`), so a click ended on a 404.

/** Entity types `lib/services/calendar-aggregation.ts` emits. */
export const CALENDAR_ENTITY_TYPES = [
  "audit",
  "control_test",
  "dsr",
  "data_breach",
  "contract",
  "ropa_entry",
  "bc_exercise",
  "esg_annual_report",
  "rcsa_campaign",
  "finding",
  "calendar_event",
] as const;

interface RoutableEvent {
  entityType: string;
  entityId: string;
  /** The raw event title; for ESG annual reports it is the reporting year. */
  title?: string | null;
}

/** The app route of the record behind a calendar entry. */
export function calendarEntityRoute(event: RoutableEvent): string {
  const id = encodeURIComponent(event.entityId);
  switch (event.entityType) {
    case "audit":
      return `/audit/executions/${id}`;
    case "control_test":
      // Resolves the test's control and opens its Tests tab.
      return `/controls/tests/${id}`;
    case "dsr":
      return `/dpms/dsr/${id}`;
    case "data_breach":
      return `/dpms/breaches/${id}`;
    case "contract":
      return `/contracts/${id}`;
    case "ropa_entry":
      return `/dpms/ropa/${id}`;
    case "bc_exercise":
      return `/bcms/exercises/${id}`;
    case "esg_annual_report": {
      // The annual report page is keyed by year; the aggregation puts the
      // reporting year into the title.
      const year = (event.title ?? "").trim();
      return /^\d{4}$/.test(year) ? `/esg/report/${year}` : "/esg/report";
    }
    case "rcsa_campaign":
      return `/rcsa/campaigns/${id}`;
    case "finding":
      return findingRoute(event.entityId);
    default:
      return "/calendar";
  }
}

/** The finding detail page (findings live under the ICS module). */
export function findingRoute(findingId: string): string {
  return `/controls/findings/${encodeURIComponent(findingId)}`;
}
