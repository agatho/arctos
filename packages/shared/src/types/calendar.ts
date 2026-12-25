// Sprint 17: Compliance Calendar Types

export type CalendarEventType =
  "meeting" | "workshop" | "review" | "training" | "deadline" | "other";
// [OP-504] semiannually: every six months
export type CalendarRecurrence =
  "none" | "weekly" | "monthly" | "quarterly" | "semiannually" | "annually";
export type CalendarDeadlineStatus = "open" | "overdue" | "completed";

export interface ComplianceCalendarEvent {
  id: string;
  orgId: string;
  title: string;
  description?: string;
  startAt: string;
  endAt?: string;
  isAllDay: boolean;
  eventType: CalendarEventType;
  module?: string;
  recurrence: CalendarRecurrence;
  recurrenceEndAt?: string;
  /** [OP-504] day of the month the series falls on (1-31) */
  recurrenceDay: number;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
}

export interface AggregatedCalendarEvent {
  id: string;
  module: string;
  title: string;
  startAt: string;
  endAt: string | null;
  /** [OP-508] calendar day of the event (YYYY-MM-DD): a SQL date as stored,
   *  a timestamp in the organisation's time zone */
  day: string;
  /** [OP-508] the event has a day but no time of day */
  allDay: boolean;
  /** [OP-508] source-specific variant, e.g. the control test type */
  detail?: string | null;
  eventType: string;
  responsibleId: string | null;
  entityType: string;
  entityId: string;
  isOverdue: boolean;
  color: string;
  // [OP-501] manual events only (entityType "calendar_event")
  /** n of the occurrence: n recurrence steps after the first date, on the
   *  anchor day (OP-504); 0 = the first date */
  occurrenceIndex?: number;
  /** recurrence of the stored event */
  recurrence?: CalendarRecurrence;
  isAllDay?: boolean;
  /** this occurrence was marked as done */
  isCompleted?: boolean;
  /** template the event was created from, both languages */
  template?: {
    code: string;
    name: string;
    nameDe: string | null;
  } | null;
}

export interface CalendarFilters {
  modules?: string[];
  responsible?: string;
  eventType?: string[];
  status?: CalendarDeadlineStatus;
}

export interface CapacityHeatmapEntry {
  date: string;
  count: number;
  level: "none" | "low" | "medium" | "high";
}

export interface CalendarUpcomingEvent {
  id: string;
  module: string;
  title: string;
  startAt: string;
  eventType: string;
  entityType: string;
  entityId: string;
  daysUntil: number;
  urgency: "green" | "yellow" | "red";
}

export interface ICalTokenResponse {
  icalToken: string;
  icalUrl: string;
  createdAt: string;
}

export interface CalendarDigestEvent {
  title: string;
  module: string;
  startAt: string;
  entityType: string;
  entityId: string;
  responsibleName?: string;
  link: string;
}
