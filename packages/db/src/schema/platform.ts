// Sprint 1: Platform Core Schema (Drizzle ORM)
// 7 entities per Data_Model.md §1: organization, user, user_organization_role,
// audit_log, access_log, data_export_log, notification

import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  jsonb,
  pgEnum,
  inet,
  integer,
  bigint,
  bigserial,
  smallint,
  numeric,
  date,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ──────────────────────────────────────────────────────────────
// Enums
// ──────────────────────────────────────────────────────────────

export const orgTypeEnum = pgEnum("org_type", [
  "subsidiary",
  "holding",
  "joint_venture",
  "branch",
  "division",
  "department",
]);

export const userRoleEnum = pgEnum("user_role", [
  "admin",
  "risk_manager",
  "control_owner",
  "auditor",
  "dpo",
  "process_owner",
  "viewer",
  "esg_manager",
  "esg_contributor",
  "whistleblowing_officer",
  "ombudsperson",
  "compliance_officer",
  "ciso",
  "bcm_manager",
  "contract_manager",
  "quality_manager",
  "security_analyst",
  "department_head",
  "external_auditor",
  // #WAVE19-MAR-P0-02: vendor_manager exists as a real role on the
  // org chart but Sprint-1 enum + Sprint-9 TPRM routes never wired
  // it. Marathon QA hit 403 on every vendor mutation. Migration 0324
  // adds the value to the live enum; Wave-19 routes opt the role
  // into POST/PUT /vendors + /contracts.
  "vendor_manager",
]);

export const lineOfDefenseEnum = pgEnum("line_of_defense", [
  "first",
  "second",
  "third",
]);

export const auditActionEnum = pgEnum("audit_action", [
  "create",
  "update",
  "delete",
  "restore",
  "status_change",
  "approve",
  "reject",
  "assign",
  "unassign",
  "upload_evidence",
  "delete_evidence",
  "acknowledge",
  "export",
  "bulk_update",
  "comment",
  "link",
  "unlink",
]);

export const accessEventTypeEnum = pgEnum("access_event_type", [
  "login_success",
  "login_failed",
  "logout",
  "token_refresh",
  "password_change",
  "mfa_challenge",
  "mfa_success",
  "mfa_failed",
  "account_locked",
  "sso_login",
  "api_key_used",
  "session_expired",
]);

export const authMethodEnum = pgEnum("auth_method", [
  "password",
  "sso_azure_ad",
  "sso_oidc",
  "api_key",
  "mfa_totp",
  "mfa_webauthn",
]);

export const exportTypeEnum = pgEnum("export_type", [
  "pdf_report",
  "excel_export",
  "csv_export",
  "evidence_download",
  "bulk_export",
  "api_extract",
  "audit_report",
  "emergency_handbook",
]);

export const notificationTypeEnum = pgEnum("notification_type", [
  "task_assigned",
  "deadline_approaching",
  "escalation",
  "approval_request",
  "status_change",
]);

export const notificationChannelEnum = pgEnum("notification_channel", [
  "in_app",
  "email",
  "teams",
  "both",
]);

// ──────────────────────────────────────────────────────────────
// 1.1 Organization — Multi-entity root (G-02, D-10, ADR-001)
// ──────────────────────────────────────────────────────────────

export const organization = pgTable(
  "organization",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 255 }).notNull(),
    shortName: varchar("short_name", { length: 50 }),
    type: orgTypeEnum("type").notNull().default("subsidiary"),
    country: varchar("country", { length: 3 }).notNull().default("DEU"),
    isEu: boolean("is_eu").notNull().default(true),
    parentOrgId: uuid("parent_org_id").references((): any => organization.id),
    legalForm: varchar("legal_form", { length: 100 }),
    dpoName: varchar("dpo_name", { length: 255 }),
    dpoEmail: varchar("dpo_email", { length: 255 }),
    settings: jsonb("settings").default({}),
    // Sprint 1.2: GDPR & DPO fields
    orgCode: varchar("org_code", { length: 10 }).unique(),
    isDataController: boolean("is_data_controller").notNull().default(false),
    dpoUserId: uuid("dpo_user_id").references(() => user.id),
    supervisoryAuthority: text("supervisory_authority"),
    dataResidency: varchar("data_residency", { length: 2 }),
    gdprSettings: jsonb("gdpr_settings").default({}),
    // Master Data (Migration 0097)
    taxId: varchar("tax_id", { length: 50 }),
    lei: varchar("lei", { length: 20 }),
    duns: varchar("duns", { length: 9 }),
    registrationNumber: varchar("registration_number", { length: 50 }),
    // Address (structured)
    street: varchar("street", { length: 200 }),
    zip: varchar("zip", { length: 20 }),
    city: varchar("city", { length: 100 }),
    state: varchar("state", { length: 100 }),
    countryCode: varchar("country_code", { length: 2 }),
    // Contact
    phone: varchar("phone", { length: 50 }),
    email: varchar("email", { length: 255 }),
    website: varchar("website", { length: 500 }),
    // Classification
    naceCode: varchar("nace_code", { length: 10 }),
    industry: varchar("industry", { length: 100 }),
    employeeCount: integer("employee_count"),
    revenueEur: numeric("revenue_eur", { precision: 15, scale: 2 }),
    totalAssetsEur: numeric("total_assets_eur", { precision: 15, scale: 2 }),
    isListed: boolean("is_listed").default(false),
    stockExchange: varchar("stock_exchange", { length: 50 }),
    tickerSymbol: varchar("ticker_symbol", { length: 10 }),
    // Compliance Status
    isKritis: boolean("is_kritis").default(false),
    kritisSector: varchar("kritis_sector", { length: 50 }),
    nis2Category: varchar("nis2_category", { length: 20 }),
    csrdReporting: boolean("csrd_reporting").default(false),
    lksgApplicable: boolean("lksg_applicable").default(false),
    certifications: text("certifications").array(),
    regulatedBy: text("regulated_by").array(),
    // Dates
    foundingDate: date("founding_date", { mode: "string" }),
    fiscalYearEnd: varchar("fiscal_year_end", { length: 5 }),
    // Hierarchy fields for org tree
    hierarchyLevel: integer("hierarchy_level").default(0),
    hierarchyPath: text("hierarchy_path"),
    // Cross-cutting mandatory fields (Data_Model.md §Architecture)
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
    activeLanguages: jsonb("active_languages")
      .notNull()
      .default(sql`'["de"]'::jsonb`),
    defaultLanguage: varchar("default_language", { length: 5 })
      .notNull()
      .default(sql`'de'::character varying`),
    // [OP-506] IANA zone of timestamps in server output (migration 0522).
    timeZone: varchar("time_zone", { length: 64 })
      .notNull()
      .default(sql`'Europe/Berlin'::character varying`),
  },
  (table) => [index("org_parent_idx").on(table.parentOrgId)],
);

// ──────────────────────────────────────────────────────────────
// 1.2 User — Auth.js managed (G-03, G-04, ADR-007 rev.1)
// ──────────────────────────────────────────────────────────────

export const user = pgTable("user", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  emailVerified: timestamp("email_verified", { withTimezone: true }),
  passwordHash: varchar("password_hash", { length: 255 }),
  avatarUrl: varchar("avatar_url", { length: 1000 }),
  ssoProviderId: varchar("sso_provider_id", { length: 255 }),
  language: varchar("language", { length: 5 }).notNull().default("de"),
  isActive: boolean("is_active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  // Sprint 1.2: notification preferences
  notificationPreferences: jsonb("notification_preferences").default({}),
  // Sprint 17: iCal token for calendar subscription
  icalToken: varchar("ical_token", { length: 128 }),
  // #WP3-S02-20 (Migration 0411): the iCal token was stored in PLAINTEXT and
  // compared directly. A read leak (backup, read replica) handed out every
  // active calendar feed. The app now writes and matches the SHA-256 hash; the
  // plaintext column stays for one rotation window and is dropped afterwards.
  icalTokenHash: varchar("ical_token_hash", { length: 64 }),
  icalTokenCreatedAt: timestamp("ical_token_created_at", {
    withTimezone: true,
  }),
  // #WP3-S02-09 (Migration 0411): login lockout. There was no counter and no
  // lock at all — `grep lockout|failed_attempts|locked_until` over
  // packages/auth and packages/db/src/schema returned nothing.
  failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
  lastFailedLoginAt: timestamp("last_failed_login_at", { withTimezone: true }),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  // [ARCTOS-FULL-2026-08-31 · OP-085] (Migration 0457) Session epoch.
  // A JWT whose `iat` lies BEFORE this point in time is rejected in the
  // `session` callback. The JWT strategy has no server-side session store,
  // hence no denylist either into which a single issued identifier could be
  // entered; a timestamp per user instead invalidates everything older in
  // one stroke — exactly the semantics of "permissions revoked, please sign
  // in again" — and becomes ineffective on its own once the maximum session
  // duration (2 h) has elapsed.
  sessionsValidFrom: timestamp("sessions_valid_from", { withTimezone: true }),
  // #WP3-S02-01 (Migration 0411): forced first-password change, so a seeded or
  // operator-provisioned account cannot keep a known password.
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
  // Sprint 20: Identity provider fields (SSO/SCIM)
  externalId: varchar("external_id", { length: 200 }),
  identityProvider: varchar("identity_provider", { length: 50 }).default(
    "local",
  ),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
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
  contentLanguage: varchar("content_language", { length: 5 }).default(
    sql`NULL::character varying`,
  ),
});

// ──────────────────────────────────────────────────────────────
// 1.3 UserOrganizationRole — User-org-role join (G-03, K-02)
// ──────────────────────────────────────────────────────────────

export const userOrganizationRole = pgTable(
  "user_organization_role",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id),
    role: userRoleEnum("role").notNull(),
    department: varchar("department", { length: 255 }),
    lineOfDefense: lineOfDefenseEnum("line_of_defense"),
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
    index("uor_user_idx").on(table.userId),
    index("uor_org_idx").on(table.orgId),
    index("uor_org_role_idx").on(table.orgId, table.role),
    // #WAVE13-RBAC-Seed-Dups: partial unique index created by migration
    // 0320. Declared here for schema completeness; Drizzle does not push
    // partial indexes itself, so this entry is informational only — the
    // live DB constraint comes from the SQL migration.
    uniqueIndex("uor_user_org_role_active_uniq")
      .on(table.userId, table.orgId, table.role)
      .where(sql`deleted_at IS NULL`),
  ],
);

// ──────────────────────────────────────────────────────────────
// 1.4 AuditLog — Append-only, hash chain (G-07, ADR-011)
//     NO cross-cutting fields (log table, not entity)
// ──────────────────────────────────────────────────────────────

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").references(() => organization.id),
    userId: uuid("user_id").references(() => user.id),
    userEmail: varchar("user_email", { length: 255 }),
    userName: varchar("user_name", { length: 255 }),
    entityType: varchar("entity_type", { length: 100 }).notNull(),
    entityId: uuid("entity_id"),
    entityTitle: varchar("entity_title", { length: 500 }),
    action: auditActionEnum("action").notNull(),
    actionDetail: varchar("action_detail", { length: 500 }),
    changes: jsonb("changes"),
    metadata: jsonb("metadata"),
    ipAddress: inet("ip_address"),
    userAgent: varchar("user_agent", { length: 500 }),
    sessionId: varchar("session_id", { length: 255 }),
    previousHash: varchar("previous_hash", { length: 64 }),
    entryHash: varchar("entry_hash", { length: 64 }),
    // ADR-011 rev.2 — per-tenant chain scope ('org:<uuid>' or 'platform').
    // NULL for pre-rev2 rows (legacy global chain).
    previousHashScope: text("previous_hash_scope"),
    // ADR-011 rev.4 (Wave 10) — strictly-monotonic ordering for the
    // chain walk. Backfilled by migration 0313 in chronological order;
    // assigned by BIGSERIAL on every new INSERT thereafter. Ordering by
    // chain_seq is non-ambiguous even within a single transaction
    // (multiple audit rows from one PUT).
    hashVersion: integer("hash_version").notNull().default(1),
    // [ARCTOS-FULL-2026-08-31 / Remaining work]
    // In the database the column has always been
    // `bigint NOT NULL DEFAULT nextval('audit_log_chain_seq_seq')` — i.e. a
    // BIGSERIAL — and since WP4 (Migration 0401) the BEFORE INSERT
    // trigger `audit_log_chain_assign()` assigns the chain values itself
    // anyway and DISCARDS any supplied by the caller. Declaring it as a plain
    // `bigint().notNull()`, by contrast, claimed a mandatory value on insert
    // and made `chainSeq` a required field in `$inferInsert`. Exactly that
    // broke eight call sites once `typescript.ignoreBuildErrors` was removed
    // (document upload/erase/integrity, controlled copy, signature
    // provider, bulk processes). `bigserial` reflects the DB reality
    // exactly (identical `udt_name` int8, no schema drift) and correctly
    // makes the column optional on insert.
    chainSeq: bigserial("chain_seq", { mode: "number" }),
    // ADR-011 rev.4 (ARCTOS-FULL-2026-08-31 / WP4 · S03-02, S03-03, S03-06):
    // SHA-256 over the redactable payload — changes, user_email, user_name,
    // ip_address, entity_title. v4 hashes THIS instead of the payload
    // directly, which (a) binds the four actor columns that used to be
    // outside the digest and freely editable, and (b) lets a GDPR redaction
    // rewrite the payload while the row still recomputes. NULL for v1–v3
    // rows, which keep verifying under their own formula.
    contentCommitment: varchar("content_commitment", { length: 64 }),
    // GDPR Art. 17 tombstone (set by tombstone_audit_entry() function).
    // entry_hash is preserved when tombstoned; for v4 rows the content
    // commitment is preserved too, so the row stays verifiable.
    piiTombstonedAt: timestamp("pii_tombstoned_at", { withTimezone: true }),
    piiTombstoneReason: text("pii_tombstone_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("al_entity_idx").on(
      table.entityType,
      table.entityId,
      table.createdAt,
    ),
    index("al_org_idx").on(table.orgId, table.createdAt),
    index("al_user_idx").on(table.userId),
    // ADR-011 rev.2 — efficient per-tenant chain read
    index("audit_log_org_created_idx").on(
      table.orgId,
      table.createdAt,
      table.id,
    ),
  ],
);

// ──────────────────────────────────────────────────────────────
// 1.4b AuditAnchor — external tamper-evidence (ADR-011 rev.3)
//     Daily anchor of the per-tenant audit_log chain to FreeTSA
//     (RFC 3161) and/or the Bitcoin blockchain (OpenTimestamps).
// ──────────────────────────────────────────────────────────────

export const auditAnchor = pgTable(
  "audit_anchor",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").references(() => organization.id),
    anchorDate: date("anchor_date").notNull(),
    provider: varchar("provider", { length: 32 }).notNull(),
    merkleRoot: varchar("merkle_root", { length: 64 }).notNull(),
    leafCount: integer("leaf_count").notNull(),
    // bytea — the `postgres` driver returns this as a Buffer; we expose it
    // as a base64 string at API boundaries for JSON compatibility.
    proof: text("proof").notNull(),
    proofStatus: varchar("proof_status", { length: 16 })
      .notNull()
      .default("complete"),
    bitcoinBlockHeight: bigint("bitcoin_block_height", { mode: "number" }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    upgradedAt: timestamp("upgraded_at", { withTimezone: true }),
    // Set by the periodic re-verification job (S03-11). Before the
    // ARCTOS-FULL-2026-08-31 remediation this column existed and no code
    // path ever wrote it: the platform claimed "anchored" without ever
    // having checked the timestamp it stored.
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    // S03-08: queried by /audit-log/integrity/continuity since Wave 24,
    // did not exist until migration 0403; the resulting error was
    // swallowed by a bare catch.
    anchoredAt: timestamp("anchored_at", { withTimezone: true }),
    hashVersion: smallint("hash_version"),
    // S03-17: 1 = Bitcoin duplication convention, 2 = RFC-6962 domain
    // separation with the leaf count bound into the root.
    merkleVersion: smallint("merkle_version").notNull().default(1),
    // S03-11: true only after nonce, messageImprint, CMS signature and
    // certificate were all checked.
    tsaVerified: boolean("tsa_verified").notNull().default(false),
    tsaGenTime: timestamp("tsa_gen_time", { withTimezone: true }),
  },
  (table) => [
    index("audit_anchor_org_date_idx").on(table.orgId, table.anchorDate),
    index("audit_anchor_pending_idx").on(
      table.provider,
      table.proofStatus,
      table.createdAt,
    ),
    uniqueIndex("audit_anchor_uniq").on(
      table.orgId,
      table.anchorDate,
      table.provider,
    ),
  ],
);

// ──────────────────────────────────────────────────────────────
// 1.5 AccessLog — Append-only auth events (G-04, G-07, A.9.4)
//     NO cross-cutting fields (log table)
// ──────────────────────────────────────────────────────────────

export const accessLog = pgTable(
  "access_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // F-03: tenant reference. Nullable — pre-auth/unknown-user events (e.g.
    // failed logins for unknown e-mail addresses, multi-org users) stay
    // without an org and are NOT delivered to org admins. Append-only log
    // table: filtered server-side, NO RLS FORCE (like audit_log).
    orgId: uuid("org_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    userId: uuid("user_id").references(() => user.id),
    emailAttempted: varchar("email_attempted", { length: 255 }),
    eventType: accessEventTypeEnum("event_type").notNull(),
    authMethod: authMethodEnum("auth_method"),
    ipAddress: inet("ip_address"),
    userAgent: varchar("user_agent", { length: 500 }),
    geoLocation: varchar("geo_location", { length: 255 }),
    failureReason: varchar("failure_reason", { length: 255 }),
    sessionId: varchar("session_id", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("acl_user_idx").on(table.userId),
    index("acl_event_idx").on(table.eventType, table.createdAt),
    // NOT "acl_org_idx" — that name is already taken by audit_checklist's
    // org_id index (schema-global index names). Migration 0378.
    index("access_log_org_idx").on(table.orgId, table.createdAt),
  ],
);

// ──────────────────────────────────────────────────────────────
// 1.6 DataExportLog — Download tracking (G-07, GDPR Art.5)
//     NO cross-cutting fields (log table)
// ──────────────────────────────────────────────────────────────

export const dataExportLog = pgTable(
  "data_export_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    exportType: exportTypeEnum("export_type").notNull(),
    entityType: varchar("entity_type", { length: 100 }),
    entityId: uuid("entity_id"),
    description: varchar("description", { length: 500 }),
    recordCount: integer("record_count"),
    containsPersonalData: boolean("contains_personal_data")
      .notNull()
      .default(false),
    fileName: varchar("file_name", { length: 255 }),
    fileSizeBytes: bigint("file_size_bytes", { mode: "number" }),
    ipAddress: inet("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("del_org_idx").on(table.orgId, table.createdAt),
    index("del_user_idx").on(table.userId),
  ],
);

// ──────────────────────────────────────────────────────────────
// 1.7 Notification — In-app notifications (G-09)
// ──────────────────────────────────────────────────────────────

export const notification = pgTable(
  "notification",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id),
    type: notificationTypeEnum("type").notNull(),
    entityType: varchar("entity_type", { length: 100 }),
    entityId: uuid("entity_id"),
    title: varchar("title", { length: 500 }).notNull(),
    message: text("message"),
    isRead: boolean("is_read").notNull().default(false),
    channel: notificationChannelEnum("channel").notNull().default("in_app"),
    // Sprint 1.2: email delivery & template fields
    templateKey: varchar("template_key", { length: 100 }),
    templateData: jsonb("template_data").default({}),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
    emailMessageId: varchar("email_message_id", { length: 255 }),
    emailError: text("email_error"),
    retryCount: integer("retry_count").notNull().default(0),
    // [WP9 · S10-10 / Migration 0435] Idempotency key for recurring
    // cron notifications. NULL = no dedup (one-off events from the
    // web app). The partial UNIQUE index (org_id, dedupe_key) enforces it in
    // the database, so that the guard does not have to be correct in each of
    // 44 cron files individually.
    dedupeKey: text("dedupe_key"),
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
    index("notif_user_unread_idx").on(table.userId, table.isRead),
    index("notif_org_idx").on(table.orgId),
    // Not partial — see Migration 0435: a partial index only works as an
    // ON CONFLICT arbiter if every INSERT repeats its predicate. NULL never
    // collides with NULL, and that is enough.
    uniqueIndex("notification_dedupe_uidx").on(table.orgId, table.dedupeKey),
  ],
);

// ──────────────────────────────────────────────────────────────
// job_run — operations log of the worker jobs (WP9 · S10-02, S10-12)
// ──────────────────────────────────────────────────────────────
// Before this audit there was neither a scheduler nor any trace of whether
// a job had run: failed runs answered with HTTP 200 and `success: true`.
// The in-process scheduler (apps/worker/src/lib/scheduler.ts) writes one
// row here per run.
export const jobRun = pgTable(
  "job_run",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobName: varchar("job_name", { length: 120 }).notNull(),
    /**
     * scheduler | http | manual | catchup
     *
     * [Wave 5c · OP-100] `catchup` was added with the catch-up reconciliation
     * in `apps/worker/src/lib/job-registry.ts`: a run that the scheduler
     * missed and that was caught up at start-up. Without its own marker
     * the operations log could not distinguish what ran on schedule from
     * what was caught up. The column is a varchar without a CHECK
     * constraint (Migration 0435), so the value needed no migration.
     */
    triggerSource: varchar("trigger_source", { length: 20 })
      .notNull()
      .default("scheduler"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    durationMs: integer("duration_ms"),
    /** running | success | partial | failed | skipped_locked */
    status: varchar("status", { length: 20 }).notNull().default("running"),
    failedItems: integer("failed_items").notNull().default(0),
    result: jsonb("result"),
    error: text("error"),
    host: varchar("host", { length: 120 }),
  },
  (table) => [
    index("job_run_name_started_idx").on(table.jobName, table.startedAt),
  ],
);

// ──────────────────────────────────────────────────────────────
// 1.8 Invitation — User invitation flow (S1-13)
// ──────────────────────────────────────────────────────────────

export const invitationStatusEnum = pgEnum("invitation_status", [
  "pending",
  "accepted",
  "expired",
  "revoked",
]);

export const invitation = pgTable(
  "invitation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id),
    email: varchar("email", { length: 255 }).notNull(),
    role: userRoleEnum("role").notNull(),
    lineOfDefense: lineOfDefenseEnum("line_of_defense"),
    status: invitationStatusEnum("status").notNull().default("pending"),
    // OP-439: language of the invitation mail and of the account created on
    // acceptance (migration 0504).
    language: varchar("language", { length: 5 }).notNull().default("de"),
    invitedBy: uuid("invited_by").references(() => user.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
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
    index("inv_org_idx").on(table.orgId),
    index("inv_email_idx").on(table.email),
  ],
);

// ──────────────────────────────────────────────────────────────
// Auth.js tables (ADR-007 rev.1) — session/account storage
// ──────────────────────────────────────────────────────────────
//
// [ARCTOS-FULL-2026-08-31 · OP-139] DELIBERATELY DEAD — a decision, not an
// oversight.
//
// These three tables are the Auth.js adapter tables. The project runs the JWT
// strategy and has NO DrizzleAdapter configured; not one line of application
// code imports `account`, `session` or `verificationToken`, and no SQL
// statement outside this definition names them. They are empty.
//
// Migration 0392 therefore gave them RLS + FORCE WITHOUT any policy and
// revoked all privileges from `grc_app`: under the runtime role they are
// completely locked. They carry the most sensitive columns of the schema
// (`session_token`, `refresh_token`, `access_token`, `id_token`).
//
// WHY NOT REMOVED — the alternative was examined:
//
//  * A DROP TABLE would be `Breaking: yes` under ADR-023 and would require a
//    prior backup step (`deploy/db-backup.sh --pre-breaking`) — for three
//    empty tables whose lock costs nothing.
//  * The declaration IS the contract with Auth.js. If we later switch to the
//    DB adapter, the adapter would otherwise create the tables afresh —
//    without RLS, without a policy, without anyone looking. That is exactly
//    what today's state prevents: the adapter fails immediately and loudly
//    (`permission denied`), and whoever switches it on MUST first write real
//    policies bound to `app.current_user_id`.
//  * The reason OP-139 was written down was not the existence of the
//    tables, but that their state was only asserted in a migration comment.
//    Two residual-defect reports had to exempt them by hand as a special
//    case. This is now checked instead of asserted:
//    `packages/db/tests/rls/authjs-adapter-tables.test.ts` measures RLS, FORCE,
//    policy count, privileges and row count AND searches the source tree for
//    references. Whoever switches the adapter on gets a red test with
//    instructions.
//
// OP-052 (schema drift reports four missing tables) does NOT depend on this:
// against a freshly migrated database the drift report shows 0 missing
// tables. The four reports came from a container database that was
// 65 tables behind the branch state (VERIFIKATION.md, O-10).

export const account = pgTable(
  "account",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 255 }).notNull(),
    provider: varchar("provider", { length: 255 }).notNull(),
    providerAccountId: varchar("provider_account_id", {
      length: 255,
    }).notNull(),
    refreshToken: text("refresh_token"),
    accessToken: text("access_token"),
    expiresAt: integer("expires_at"),
    tokenType: varchar("token_type", { length: 255 }),
    scope: varchar("scope", { length: 255 }),
    idToken: text("id_token"),
    sessionState: varchar("session_state", { length: 255 }),
  },
  (table) => [index("account_user_idx").on(table.userId)],
);

export const session = pgTable(
  "session",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionToken: varchar("session_token", { length: 255 }).notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
  },
  (table) => [index("session_user_idx").on(table.userId)],
);

export const verificationToken = pgTable(
  "verification_token",
  {
    identifier: varchar("identifier", { length: 255 }).notNull(),
    token: varchar("token", { length: 255 }).notNull(),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.identifier, table.token] })],
);

// ──────────────────────────────────────────────────────────────
// Custom Roles + Permission Matrix
// ──────────────────────────────────────────────────────────────

export const customRole = pgTable(
  "custom_role",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    description: text("description"),
    color: varchar("color", { length: 20 }).default("#6B7280"),
    isSystem: boolean("is_system").notNull().default(false),
    systemRoleKey: varchar("system_role_key", { length: 50 }),
    createdBy: uuid("created_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("custom_role_org_idx").on(table.orgId),
    uniqueIndex("custom_role_org_name_idx").on(table.orgId, table.name),
  ],
);

export const rolePermission = pgTable(
  "role_permission",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roleId: uuid("role_id")
      .notNull()
      .references(() => customRole.id, { onDelete: "cascade" }),
    moduleKey: varchar("module_key", { length: 50 }).notNull(),
    action: varchar("action", { length: 20 }).notNull(), // read | write | admin | none
  },
  (table) => [
    index("role_permission_role_idx").on(table.roleId),
    uniqueIndex("role_permission_unique_idx").on(table.roleId, table.moduleKey),
  ],
);

export const userCustomRole = pgTable(
  "user_custom_role",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    customRoleId: uuid("custom_role_id")
      .notNull()
      .references(() => customRole.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("user_custom_role_user_idx").on(table.userId, table.orgId),
    index("user_custom_role_role_idx").on(table.customRoleId),
    uniqueIndex("user_custom_role_unique_idx").on(
      table.userId,
      table.orgId,
      table.customRoleId,
    ),
  ],
);

// ──────────────────────────────────────────────────────────────
// Organization Contacts (Migration 0097)
// ──────────────────────────────────────────────────────────────

export const organizationContact = pgTable(
  "organization_contact",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    roleType: varchar("role_type", { length: 50 }).notNull(),
    roleCustom: varchar("role_custom", { length: 100 }),
    name: varchar("name", { length: 255 }).notNull(),
    title: varchar("title", { length: 100 }),
    position: varchar("position", { length: 200 }),
    email: varchar("email", { length: 255 }),
    phone: varchar("phone", { length: 50 }),
    mobile: varchar("mobile", { length: 50 }),
    isPrimary: boolean("is_primary").default(false),
    isExternal: boolean("is_external").default(false),
    internalUserId: uuid("internal_user_id").references(() => user.id),
    addressOverride: text("address_override"),
    validFrom: date("valid_from", { mode: "string" }),
    validUntil: date("valid_until", { mode: "string" }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: uuid("created_by").references(() => user.id),
    updatedBy: uuid("updated_by").references(() => user.id),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("oc_org_idx").on(table.orgId),
    index("oc_role_idx").on(table.orgId, table.roleType),
    index("oc_user_idx").on(table.internalUserId),
  ],
);

// ──────────────────────────────────────────────────────────────
// #WP3-S02-03 — platform_admin (Migration 0411)
// ──────────────────────────────────────────────────────────────
// `feature_gate`, `subscription_plan`, `plugin`, `data_region` and
// `framework_mapping` have no `org_id`, no RLS and no policy. Their
// write endpoints were only protected by `withAuth("admin")` — and `admin`
// is a role granted PER ORGANISATION. A tenant admin could therefore change
// the feature, billing and data-sovereignty configuration of ALL tenants;
// for `framework_mapping` even `risk_manager` was enough.
//
// This table carries the missing platform-admin concept. It deliberately has
// NO INSERT/UPDATE/DELETE policy for the runtime role `grc_app`: the
// application may ask the question, but may never produce the answer itself.
export const platformAdmin = pgTable(
  "platform_admin",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    grantedAt: timestamp("granted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    grantedBy: uuid("granted_by").references(() => user.id),
    reason: varchar("reason", { length: 500 }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [index("platform_admin_active_idx").on(table.userId)],
);

// ──────────────────────────────────────────────────────────────
// #WP3-S02-23 — saml_assertion_replay (Migration 0411)
// ──────────────────────────────────────────────────────────────
// The SAML replay protection was a process-local `Map` (the code itself said:
// "In production, this should be backed by Redis") — ineffective with more
// than one web instance. Consumption goes through the SECURITY DEFINER
// function `auth_consume_saml_assertion` (Migration 0412), because the ACS
// runs anonymously.
export const samlAssertionReplay = pgTable(
  "saml_assertion_replay",
  {
    assertionId: varchar("assertion_id", { length: 256 }).primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    consumedAt: timestamp("consumed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("saml_assertion_replay_expiry_idx").on(table.expiresAt)],
);
