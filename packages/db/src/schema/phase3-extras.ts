// Phase-3 Platform-Extras (ADR-014 Phase 3)
//
// Smaller tables that do not fit into any other domain file:
// - catalog_entry_mapping -- cross-framework mapping between catalog_entry
//   rows (e.g. ISO 27002 A.8.1 <-> BSI OPS.1.1.3)
// - evidence_request -- request for evidence for a control / audit
// - inline_comment -- generic threaded comments on arbitrary entities
// - messaging_integration -- Slack/Teams/Mattermost webhooks
// - module_nav_item -- navigation items per module
// - reminder_rule -- generic reminder engine (days_before_due, overdue_by)
// - sox_scoping -- SOX scoping for US-listed tenants
// - tag_definition -- user-defined tags (cross-entity)
//
// Migration sources: 0075/0079/0080/0081/0082/0084 -- various.

import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  timestamp,
  date,
  jsonb,
  AnyPgColumn,
  numeric,
  pgEnum,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organization, user } from "./platform";
import { catalogEntry } from "./catalog";
import { moduleDefinition } from "./module";
import { control, evidence } from "./control";
import { audit } from "./audit-mgmt";

// ─────────── Cross-Framework Catalog-Mapping ───────────

// [ARCTOS-FULL-2026-08-31 · OP-137] The two enum types that `catalog_entry_mapping`
// uses in the database. They were created by hand-written migrations;
// they are declared here so that the code knows the same set.
export const mappingRelationshipEnum = pgEnum("mapping_relationship", [
  "equivalent",
  "partial",
  "related",
  "superset",
  "subset",
  "partial_overlap",
  "contains",
  "contained_by",
]);

export const mappingSourceEnum = pgEnum("mapping_source", [
  "official",
  "nist_olir",
  "manual",
  "ai_suggested",
  "community",
]);

export const catalogEntryMapping = pgTable("catalog_entry_mapping", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceEntryId: uuid("source_entry_id")
    .notNull()
    .references(() => catalogEntry.id, { onDelete: "cascade" }),
  targetEntryId: uuid("target_entry_id")
    .notNull()
    .references(() => catalogEntry.id, { onDelete: "cascade" }),
  // [ARCTOS-FULL-2026-08-31 · OP-137] Both columns carry real enum types in
  // the database; `varchar` was declared. The comments above them were also
  // wrong: `related` exists, `inferred` does NOT — the value is called
  // `ai_suggested`, and three seed files explicitly convert it on import
  // (`WHEN 'inferred' THEN 'ai_suggested'`). A `varchar` with a wrong
  // comment is the worst of the three possible declarations: it invites
  // writing a value that the database rejects with 22P02.
  // The values are read from the running schema, not guessed.
  relationship: mappingRelationshipEnum("relationship")
    .default("equivalent")
    .notNull(),
  // 0-100
  confidence: integer("confidence").default(85).notNull(),
  mappingSource: mappingSourceEnum("mapping_source")
    .default("official")
    .notNull(),
  sourceReference: text("source_reference"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// ─────────── Evidence Requests ───────────

export const evidenceRequest = pgTable("evidence_request", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organization.id),
  controlId: uuid("control_id").references(() => control.id),
  auditId: uuid("audit_id").references(() => audit.id),
  title: varchar("title", { length: 500 }).notNull(),
  description: text("description"),
  requestedFrom: uuid("requested_from")
    .notNull()
    .references(() => user.id),
  requestedBy: uuid("requested_by")
    .notNull()
    .references(() => user.id),
  dueDate: date("due_date"),
  // low | medium | high | urgent
  priority: varchar("priority", { length: 20 }).default("medium"),
  // pending | provided | rejected | cancelled
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  evidenceId: uuid("evidence_id").references(() => evidence.id),
  responseNote: text("response_note"),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
  reminderCount: integer("reminder_count").default(0),
  lastReminder: timestamp("last_reminder", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// ─────────── Inline Comments ───────────

export const inlineComment = pgTable("inline_comment", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organization.id),
  entityType: varchar("entity_type", { length: 50 }).notNull(),
  entityId: uuid("entity_id").notNull(),
  fieldName: varchar("field_name", { length: 100 }),
  content: text("content").notNull(),
  parentId: uuid("parent_id").references((): AnyPgColumn => inlineComment.id),
  isResolved: boolean("is_resolved").default(false).notNull(),
  resolvedBy: uuid("resolved_by").references(() => user.id),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => user.id),
  mentionedUsers: uuid("mentioned_users")
    .array()
    .default(sql`'{}'::uuid[]`),
});

// ─────────── Messaging Integration ───────────

export const messagingIntegration = pgTable("messaging_integration", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organization.id),
  // slack | teams | webhook (OP-470)
  provider: varchar("provider", { length: 30 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  // [OP-470] Sealed with sealSecret (SECRET_ENCRYPTION_KEY); never returned.
  webhookUrl: text("webhook_url"),
  channelId: varchar("channel_id", { length: 255 }),
  isActive: boolean("is_active").default(true).notNull(),
  lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
  errorCount: integer("error_count").default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  createdBy: uuid("created_by").references(() => user.id),
  eventTypes: text("event_types")
    .array()
    .default(sql`'{}'::text[]`),
});

// ─────────── Module Navigation ───────────

export const moduleNavItem = pgTable("module_nav_item", {
  id: uuid("id").primaryKey().defaultRandom(),
  moduleKey: varchar("module_key", { length: 50 })
    .notNull()
    .references(() => moduleDefinition.moduleKey, { onDelete: "cascade" }),
  labelDe: varchar("label_de", { length: 200 }).notNull(),
  labelEn: varchar("label_en", { length: 200 }).notNull(),
  icon: varchar("icon", { length: 50 }),
  route: varchar("route", { length: 200 }).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  parentRoute: varchar("parent_route", { length: 200 }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  requiredRoles: text("required_roles")
    .array()
    .default(sql`'{}'::text[]`),
});

// ─────────── Reminder Rule ───────────

export const reminderRule = pgTable("reminder_rule", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organization.id),
  name: varchar("name", { length: 255 }).notNull(),
  entityType: varchar("entity_type", { length: 50 }).notNull(),
  conditionField: varchar("condition_field", { length: 100 }).notNull(),
  // days_before_due | days_overdue | no_activity (OP-470, worker job
  // reminder-rules)
  conditionType: varchar("condition_type", { length: 30 })
    .default("days_before_due")
    .notNull(),
  conditionValue: integer("condition_value").default(7).notNull(),
  // in_app | email | slack | teams
  channel: varchar("channel", { length: 20 }).default("in_app").notNull(),
  template: text("template"),
  isActive: boolean("is_active").default(true).notNull(),
  lastExecuted: timestamp("last_executed", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  createdBy: uuid("created_by").references(() => user.id),
});

// ─────────── SOX Scoping ───────────

export const soxScoping = pgTable("sox_scoping", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organization.id),
  fiscalYear: integer("fiscal_year").notNull(),
  currency: varchar("currency", { length: 3 }).default("EUR"),
  // draft | in_progress | approved | archived
  status: varchar("status", { length: 20 }).default("draft").notNull(),
  scopedLocations: jsonb("scoped_locations").default([]),
  scopedAccounts: jsonb("scoped_accounts").default([]),
  // Financial-Statement-Assertions: existence, completeness, accuracy,
  // valuation, rights_obligations, presentation
  scopedAssertions: jsonb("scoped_assertions").default([]),
  totalControls: integer("total_controls").default(0),
  inScopeControls: integer("in_scope_controls").default(0),
  approvedBy: uuid("approved_by").references(() => user.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  createdBy: uuid("created_by").references(() => user.id),
  coveragePct: numeric("coverage_pct", { precision: 5, scale: 2 }),
  materialityThreshold: numeric("materiality_threshold", {
    precision: 15,
    scale: 2,
  }),
});

// ─────────── Tag Definitions ───────────

export const tagDefinition = pgTable("tag_definition", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organization.id),
  name: varchar("name", { length: 100 }).notNull(),
  color: varchar("color", { length: 7 }).default("#6B7280"),
  category: varchar("category", { length: 50 }),
  description: text("description"),
  usageCount: integer("usage_count").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  createdBy: uuid("created_by").references(() => user.id),
});
