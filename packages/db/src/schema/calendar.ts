// Sprint 17: Compliance Calendar Schema (Drizzle ORM)
// complianceCalendarEvent (manual events, also those created from a template)
// and complianceCalendarCompletion (OP-501: completed occurrences)
// Calendar aggregation is done via UNION ALL across existing tables at query time

import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  pgEnum,
  index,
  integer,
  smallint,
  check,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organization, user } from "./platform";
import { catalogEntry } from "./catalog";

// ──────────────────────────────────────────────────────────────
// Enums
// ──────────────────────────────────────────────────────────────

export const calendarEventTypeEnum = pgEnum("calendar_event_type", [
  "meeting",
  "workshop",
  "review",
  "training",
  "deadline",
  "other",
]);

export const calendarRecurrenceEnum = pgEnum("calendar_recurrence", [
  "none",
  "weekly",
  "monthly",
  "quarterly",
  // [OP-504] every six months (0521)
  "semiannually",
  "annually",
]);

// ──────────────────────────────────────────────────────────────
// 17.1 ComplianceCalendarEvent — Manual calendar events
// Aggregated (module-sourced) events have NO table; they are
// queried via UNION ALL at runtime.
// ──────────────────────────────────────────────────────────────

export const complianceCalendarEvent = pgTable(
  "compliance_calendar_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id),
    title: varchar("title", { length: 500 }).notNull(),
    description: text("description"),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }),
    isAllDay: boolean("is_all_day").notNull().default(false),
    eventType: calendarEventTypeEnum("event_type").notNull(),
    module: varchar("module", { length: 20 }),
    recurrence: calendarRecurrenceEnum("recurrence").notNull().default("none"),
    recurrenceEndAt: timestamp("recurrence_end_at", { withTimezone: true }),
    // [OP-504] anchor day: the day of the month the series falls on (1-31).
    // Occurrence n is n steps after the first date's month, on this day
    // clamped to that month (compliance_calendar_occurrence(), 0521). It can
    // exceed start_at's day only when start_at is this day clamped (a
    // "31st" first due on 30 June); a BEFORE trigger resets it to start_at's
    // day otherwise. calendarAnchorDay() in @grc/shared is the same rule.
    recurrenceDay: smallint("recurrence_day").notNull(),
    // [OP-501] template the event was created from (catalog c1040000-…, 0519)
    templateEntryId: uuid("template_entry_id").references(
      () => catalogEntry.id,
      { onDelete: "set null" },
    ),
    // [OP-501] person responsible; the calendar falls back to createdBy
    ownerId: uuid("owner_id").references(() => user.id),
    // Cross-cutting mandatory fields
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: uuid("created_by").references(() => user.id),
    updatedBy: uuid("updated_by"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by"),
  },
  (table) => [
    index("cce_org_idx").on(table.orgId),
    index("cce_date_idx").on(table.orgId, table.startAt),
    index("cce_type_idx").on(table.orgId, table.eventType),
    check(
      "compliance_calendar_event_recurrence_day_check",
      sql`recurrence_day BETWEEN 1 AND 31`,
    ),
    // [OP-501] one live event per org, template and first date
    uniqueIndex("compliance_calendar_event_template_start_uidx")
      .on(table.orgId, table.templateEntryId, table.startAt)
      .where(sql`template_entry_id IS NOT NULL AND deleted_at IS NULL`),
  ],
);

// ──────────────────────────────────────────────────────────────
// [OP-501] ComplianceCalendarCompletion — a completed occurrence.
// Occurrence n of an event is n recurrence steps after its first date, on
// its anchor day (derived at query time, OP-364/OP-504); this row marks it
// as done.
// ──────────────────────────────────────────────────────────────

export const complianceCalendarCompletion = pgTable(
  "compliance_calendar_completion",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id),
    eventId: uuid("event_id")
      .notNull()
      .references(() => complianceCalendarEvent.id, { onDelete: "cascade" }),
    occurrenceIndex: integer("occurrence_index").notNull(),
    occurrenceAt: timestamp("occurrence_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedBy: uuid("completed_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("compliance_calendar_completion_occurrence_uidx").on(
      table.eventId,
      table.occurrenceIndex,
    ),
    index("compliance_calendar_completion_org_idx").on(table.orgId),
  ],
);
