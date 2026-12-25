// Sprint 4: Internal Control System (ICS) Schema (Drizzle ORM)
// 5 entities: control, control_test_campaign, control_test, evidence, finding

import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  date,
  integer,
  bigint,
  numeric,
  pgEnum,
  index,
  jsonb,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { customRole, organization, user } from "./platform";
import { risk } from "./risk";
import { workItem } from "./work-item";
import { task } from "./task";

// ──────────────────────────────────────────────────────────────
// Enums
// ──────────────────────────────────────────────────────────────

export const controlTypeEnum = pgEnum("control_type", [
  "preventive",
  "detective",
  "corrective",
]);

export const controlFreqEnum = pgEnum("control_freq", [
  "event_driven",
  "continuous",
  "daily",
  "weekly",
  "monthly",
  "quarterly",
  "annually",
  "ad_hoc",
]);

export const automationLevelEnum = pgEnum("automation_level", [
  "manual",
  "semi_automated",
  "fully_automated",
]);

export const controlStatusEnum = pgEnum("control_status", [
  "designed",
  "implemented",
  "effective",
  "ineffective",
  "retired",
]);

export const controlAssertionEnum = pgEnum("control_assertion", [
  "completeness",
  "accuracy",
  "obligations_and_rights",
  "fraud_prevention",
  "existence",
  "valuation",
  "presentation",
  "safeguarding_of_assets",
]);

export const testTypeEnum = pgEnum("test_type", [
  "design_effectiveness",
  "operating_effectiveness",
]);

export const testResultEnum = pgEnum("test_result", [
  "effective",
  "ineffective",
  "partially_effective",
  "not_tested",
]);

export const testStatusEnum = pgEnum("test_status", [
  "planned",
  "in_progress",
  "completed",
  "cancelled",
]);

export const campaignStatusEnum = pgEnum("campaign_status", [
  "draft",
  "active",
  "completed",
  "cancelled",
]);

// ISO 19011 § 3.4 — finding classification.
// The first three ("observation", "recommendation", "improvement_requirement")
// as well as "insignificant_/significant_nonconformity" are legacy values and
// remain valid for old data. The UI primarily uses the ISO names.
export const findingSeverityEnum = pgEnum("finding_severity", [
  // ISO 19011-compliant (new)
  "positive",
  "conforming",
  "opportunity_for_improvement",
  "minor_nonconformity",
  "major_nonconformity",
  // Legacy (remain valid as synonyms)
  "observation",
  "recommendation",
  "improvement_requirement",
  "insignificant_nonconformity",
  "significant_nonconformity",
]);

export const findingStatusEnum = pgEnum("finding_status", [
  "identified",
  "in_remediation",
  "remediated",
  "verified",
  "accepted",
  "closed",
]);

export const findingSourceEnum = pgEnum("finding_source", [
  "control_test",
  "audit",
  "incident",
  "self_assessment",
  "external",
]);

export const evidenceCategoryEnum = pgEnum("evidence_category", [
  "screenshot",
  "document",
  "log_export",
  "email",
  "certificate",
  "report",
  "photo",
  "config_export",
  "other",
]);

// ──────────────────────────────────────────────────────────────
// 4.1 Control — Core control entity (Sprint 4, ICS)
// ──────────────────────────────────────────────────────────────

export const control = pgTable(
  "control",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id),
    workItemId: uuid("work_item_id").references(() => workItem.id),
    title: varchar("title", { length: 500 }).notNull(),
    description: text("description"),
    controlType: controlTypeEnum("control_type").notNull(),
    frequency: controlFreqEnum("frequency").notNull().default("event_driven"),
    automationLevel: automationLevelEnum("automation_level")
      .notNull()
      .default("manual"),
    status: controlStatusEnum("status").notNull().default("designed"),
    assertions: text("assertions")
      .array()
      .default(sql`'{}'::text[]`),
    ownerId: uuid("owner_id").references(() => user.id),
    department: varchar("department", { length: 255 }),
    objective: text("objective"),
    testInstructions: text("test_instructions"),
    reviewDate: date("review_date"),
    // Catalog & Framework Layer hook (Sprint 4b)
    // FK to control_catalog_entry added via migration SQL
    catalogEntryId: uuid("catalog_entry_id"),
    // [ARCTOS-FULL-2026-08-31 / Remaining work]
    // `control.source_library_ref` exists in the database (varchar(50),
    // nullable) and is written by
    // apps/web/src/app/api/v1/ics/control-library/adopt/route.ts,
    // but was never declared here. The drift check from WP1 (S09-09) does not
    // see this: it reports columns MISSING from the DB, not ones that exist
    // there IN ADDITION. Without the declaration the field was unknown to the
    // types and the adopt insert could not be typed.
    sourceLibraryRef: varchar("source_library_ref", { length: 50 }),
    // Cost tracking
    costOnetime: numeric("cost_onetime", { precision: 15, scale: 2 }),
    costAnnual: numeric("cost_annual", { precision: 15, scale: 2 }),
    effortHours: numeric("effort_hours", { precision: 8, scale: 2 }),
    costCurrency: varchar("cost_currency", { length: 3 }).default("EUR"),
    budgetId: uuid("budget_id"),
    costNote: text("cost_note"),
    // Cross-cutting mandatory fields
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by"),
    customFields: jsonb("custom_fields").default(sql`'{}'::jsonb`),
    lineOfDefense: varchar("line_of_defense", { length: 10 }),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // ── STUFE2-E (0453) ────────────────────────────────────────
    // `GrcControl.isKey`. Set explicitly, not guessed from the description:
    // an overlooked key control is a testing gap that only surfaces in the
    // annual financial statement audit.
    isKey: boolean("is_key").notNull().default(false),
    // Responsible ROLE of the control — basis of the self-control check
    // (§3.4/A4). `ownerId` points to a USER and does not answer this
    // question. ON DELETE SET NULL: if the role goes away, the check cannot
    // be carried out, and the diagram layer then reports nothing instead of
    // asserting something.
    ownerRoleId: uuid("owner_role_id").references(() => customRole.id, {
      onDelete: "set null",
    }),
    // Next due date of the evidence (F4). Maintained, not extrapolated from
    // `frequency`. `last_test_result`/`last_evidence_at` are deliberately NOT
    // columns — they can be derived from `control_test` and `evidence`
    // respectively, and an unmaintained copy would be a second truth
    // (rationale in the header comment of Migration 0453).
    evidenceDueAt: timestamp("evidence_due_at", { withTimezone: true }),
  },
  (table) => [
    index("control_org_status_idx").on(table.orgId, table.status),
    index("control_owner_idx").on(table.ownerId),
    index("control_type_idx").on(table.orgId, table.controlType),
    index("control_owner_role_idx").on(table.ownerRoleId),
    index("control_evidence_due_idx").on(table.orgId, table.evidenceDueAt),
    index("control_is_key_idx").on(table.orgId, table.isKey),
  ],
);

// ──────────────────────────────────────────────────────────────
// 4.2 ControlTestCampaign — Testing campaigns (Sprint 4, ICS)
// ──────────────────────────────────────────────────────────────

export const controlTestCampaign = pgTable(
  "control_test_campaign",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id),
    name: varchar("name", { length: 500 }).notNull(),
    description: text("description"),
    status: campaignStatusEnum("status").notNull().default("draft"),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    responsibleId: uuid("responsible_id").references(() => user.id),
    // Cross-cutting mandatory fields
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by"),
  },
  (table) => [
    index("ctc_org_status_idx").on(table.orgId, table.status),
    index("ctc_period_idx").on(table.periodStart, table.periodEnd),
  ],
);

// ──────────────────────────────────────────────────────────────
// 4.3 ControlTest — Individual test executions (Sprint 4, ICS)
// ──────────────────────────────────────────────────────────────

export const controlTest = pgTable(
  "control_test",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id),
    controlId: uuid("control_id")
      .notNull()
      .references(() => control.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id").references(() => controlTestCampaign.id),
    taskId: uuid("task_id").references(() => task.id),
    testType: testTypeEnum("test_type").notNull(),
    status: testStatusEnum("status").notNull().default("planned"),
    todResult: testResultEnum("tod_result"),
    toeResult: testResultEnum("toe_result"),
    testerId: uuid("tester_id").references(() => user.id),
    testDate: date("test_date"),
    sampleSize: integer("sample_size"),
    sampleDescription: text("sample_description"),
    conclusion: text("conclusion"),
    // Cross-cutting mandatory fields
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by"),
  },
  (table) => [
    index("ct_org_idx").on(table.orgId),
    index("ct_control_idx").on(table.controlId),
    index("ct_campaign_idx").on(table.campaignId),
    index("ct_status_idx").on(table.orgId, table.status),
  ],
);

// ──────────────────────────────────────────────────────────────
// 4.4 Evidence — Polymorphic evidence attachments (Sprint 4)
// ──────────────────────────────────────────────────────────────

export const evidence = pgTable(
  "evidence",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id),
    entityType: varchar("entity_type", { length: 100 }).notNull(),
    entityId: uuid("entity_id").notNull(),
    category: evidenceCategoryEnum("category").notNull().default("other"),
    // [OP-495] "file" (uploaded, stored under storageKey) or "reference"
    // (filePath points to evidence kept elsewhere). Migration 0516.
    kind: varchar("kind", { length: 20 }).notNull().default("reference"),
    fileName: varchar("file_name", { length: 500 }).notNull(),
    // Reference target for kind "reference"; NULL for uploaded files.
    filePath: varchar("file_path", { length: 1000 }),
    storageKey: varchar("storage_key", { length: 1000 }),
    sha256: varchar("sha256", { length: 64 }),
    scanStatus: varchar("scan_status", { length: 20 }),
    fileSize: bigint("file_size", { mode: "number" }),
    mimeType: varchar("mime_type", { length: 255 }),
    description: text("description"),
    uploadedBy: uuid("uploaded_by")
      .notNull()
      .references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by"),
  },
  (table) => [
    index("evidence_org_idx").on(table.orgId),
    index("evidence_entity_idx").on(table.entityType, table.entityId),
  ],
);

// ──────────────────────────────────────────────────────────────
// 4.5 Finding — Control findings/deficiencies (Sprint 4, ICS)
// ──────────────────────────────────────────────────────────────

export const finding = pgTable(
  "finding",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id),
    workItemId: uuid("work_item_id").references(() => workItem.id),
    controlId: uuid("control_id").references(() => control.id),
    controlTestId: uuid("control_test_id").references(() => controlTest.id),
    riskId: uuid("risk_id").references(() => risk.id),
    taskId: uuid("task_id").references(() => task.id),
    // Sprint 8: FK to audit table (added via migration SQL, no import to avoid circular dep)
    auditId: uuid("audit_id"),
    // BPM Overhaul 0331: direct link to process / process_step (Drizzle FK omitted to avoid
    // circular control.ts → process.ts → control.ts; DB-level FK enforced via migration 0331).
    processId: uuid("process_id"),
    processStepId: uuid("process_step_id"),
    title: varchar("title", { length: 500 }).notNull(),
    description: text("description"),
    severity: findingSeverityEnum("severity").notNull(),
    status: findingStatusEnum("status").notNull().default("identified"),
    source: findingSourceEnum("source").notNull().default("control_test"),
    ownerId: uuid("owner_id").references(() => user.id),
    remediationPlan: text("remediation_plan"),
    remediationDueDate: date("remediation_due_date"),
    remediatedAt: timestamp("remediated_at", { withTimezone: true }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: uuid("verified_by").references(() => user.id),
    // Cross-cutting mandatory fields
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by"),
    aggregationNotes: text("aggregation_notes"),
    customFields: jsonb("custom_fields").default(sql`'{}'::jsonb`),
    deficiencyLevel: varchar("deficiency_level", { length: 30 }),
    isMaterialWeakness: boolean("is_material_weakness").default(sql`false`),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
  },
  (table) => [
    index("finding_org_status_idx").on(table.orgId, table.status),
    index("finding_control_idx").on(table.controlId),
    index("finding_test_idx").on(table.controlTestId),
    index("finding_risk_idx").on(table.riskId),
    index("finding_owner_idx").on(table.ownerId),
    index("finding_severity_idx").on(table.orgId, table.severity),
    index("finding_process_idx").on(table.processId),
    index("finding_process_step_idx").on(table.processStepId),
  ],
);
