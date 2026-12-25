// Risk Acceptance + ERM-Sync-Config (ADR-014 Phase 3)
//
// - risk_acceptance -- formal risk acceptance decisions with a revoke flow
//   (ISO 27005 Clause 10)
// - risk_acceptance_authority -- authority matrix: who may accept which
//   risk score (e.g. up to 15 = risk_manager, up to 25 = admin)
// - erm_sync_config -- per-module config for automatic risk creation
//   from findings/incidents/vulnerabilities
//
// Migration: 0088_risk_acceptance.sql (tables), 0345 (RLS FORCE),
// 0360_risk_acceptance_repair.sql (repair: 0088 rolled back on dev DBs
// because of a seed FK violation — see MIGRATIONS_KNOWN_ISSUES.md category A).
//
// 2026-07-10: schema aligned with the actual table definition from 0088
// — accepted_by, acceptance_conditions, valid_until,
// risk_score_at_acceptance, justification, status and tags were missing here
// (drift), which meant the acceptance API could not fill NOT NULL
// columns.

import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  timestamp,
  date,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organization, user } from "./platform";
import { risk } from "./risk";

export const riskAcceptance = pgTable("risk_acceptance", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organization.id),
  riskId: uuid("risk_id")
    .notNull()
    .references(() => risk.id, { onDelete: "cascade" }),
  // Who accepted (ISO 27005: acceptance is a management decision bound to
  // a person)
  acceptedBy: uuid("accepted_by")
    .notNull()
    .references(() => user.id),
  acceptedAt: timestamp("accepted_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  // Requirements/conditions under which the risk was accepted
  acceptanceConditions: text("acceptance_conditions"),
  // Time-limited acceptance — the cron `risk-acceptance-expiry`
  // sets status=expired after expiry
  validUntil: date("valid_until"),
  // Score/level snapshot at the time of acceptance (audit trail)
  riskScoreAtAcceptance: integer("risk_score_at_acceptance").notNull(),
  // low | medium | high | critical -- snapshot at the time of acceptance
  riskLevelAtAcceptance: varchar("risk_level_at_acceptance", {
    length: 20,
  }).notNull(),
  // Justification (mandatory under ISO 27005)
  justification: text("justification").notNull(),
  // active | expired | revoked — see @grc/shared state-machines/risk-acceptance
  status: varchar("status", { length: 20 }).default("active").notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedBy: uuid("revoked_by").references(() => user.id),
  revokeReason: text("revoke_reason"),
  tags: text("tags")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const riskAcceptanceAuthority = pgTable("risk_acceptance_authority", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organization.id),
  // Band rule: min_score <= risk_score <= max_score -> required_role
  minScore: integer("min_score").default(0).notNull(),
  // maxScore = highest risk score this role may accept
  maxScore: integer("max_score").default(25).notNull(),
  requiredRole: varchar("required_role", { length: 50 }).notNull(),
  requiredRoleLabel: varchar("required_role_label", { length: 200 }),
  // Optional: acceptance only by a specific person
  requiredApproverId: uuid("required_approver_id").references(() => user.id),
  description: text("description"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const ermSyncConfig = pgTable("erm_sync_config", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organization.id),
  moduleKey: varchar("module_key", { length: 50 }).notNull(),
  syncEnabled: boolean("sync_enabled").default(true).notNull(),
  // Score from which a risk is created automatically
  scoreThreshold: integer("score_threshold").default(15).notNull(),
  autoCreateRisk: boolean("auto_create_risk").default(true).notNull(),
  // operational | strategic | compliance | financial | reputational
  defaultRiskCategory: varchar("default_risk_category", { length: 50 })
    .default("operational")
    .notNull(),
  // avoid | mitigate | transfer | accept
  defaultTreatmentStrategy: varchar("default_treatment_strategy", {
    length: 20,
  })
    .default("mitigate")
    .notNull(),
  notifyRiskManager: boolean("notify_risk_manager").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
