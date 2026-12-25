// Mail delivery ledger (OP-274 … OP-283).
//
// `notification` is the in-app inbox and keeps its dedupe index from migration
// 0435. This table is the outbox: one row per recipient per message, with
// org_id and user_id NULLABLE so that a verification mail to a person with no
// membership has somewhere to live.

import { desc, sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  jsonb,
  smallint,
  integer,
  timestamp,
  pgEnum,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization, user, notification } from "./platform";

export const emailDeliveryStatusEnum = pgEnum("email_delivery_status", [
  "queued",
  "sending",
  "sent",
  "skipped",
  "failed",
]);

export const emailDelivery = pgTable(
  "email_delivery",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").references(() => organization.id),
    userId: uuid("user_id").references(() => user.id),
    notificationId: uuid("notification_id").references(() => notification.id, {
      onDelete: "set null",
    }),
    toAddress: text("to_address").notNull(),
    fromName: text("from_name"),
    fromAddress: text("from_address"),
    replyTo: text("reply_to"),
    templateKey: text("template_key").notNull(),
    templateData: jsonb("template_data").notNull().default({}),
    // [OP-357] Migration 0545; CHECK: always a JSON array. Storage keys
    // only, never bytes; the shape is EmailAttachmentRef in @grc/mail.
    attachments: jsonb("attachments")
      .$type<
        Array<{
          storageKey: string;
          filename: string;
          contentType: string;
          size: number;
        }>
      >()
      .notNull()
      .default([]),
    // 'de' | 'en' — CHECK constraint in migration (email_delivery_locale_ck)
    locale: text("locale").notNull().default("de"),
    // 1-100 scale — CHECK constraint in migration (email_delivery_priority_ck)
    priority: smallint("priority").notNull().default(30),
    status: emailDeliveryStatusEnum("status").notNull().default("queued"),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: text("locked_by"),
    idempotencyKey: text("idempotency_key").notNull(),
    provider: text("provider"),
    providerMessageId: text("provider_message_id"),
    providerErrorCode: text("provider_error_code"),
    lastError: text("last_error"),
    // NOT NULL iff status is 'skipped'/'failed' — CHECK constraint in
    // migration (email_delivery_reason_ck), not modelled here.
    failureReason: text("failure_reason"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true }),
    bounceType: text("bounce_type"),
    complainedAt: timestamp("complained_at", { withTimezone: true }),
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
    uniqueIndex("email_delivery_idempotency_uidx").on(table.idempotencyKey),
    // Partial per migration 0481: `WHERE status = 'queued'` — the claim query
    // only ever scans queued rows, so the index need not (and does not) cover
    // sending/sent/skipped/failed ones.
    index("email_delivery_claim_idx")
      .on(table.priority, table.nextAttemptAt, table.createdAt)
      .where(sql`${table.status} = 'queued'`),
    // Partial per migration 0481: `WHERE status = 'sending'` — the lease
    // sweep only looks at rows currently claimed by a worker.
    index("email_delivery_lease_idx")
      .on(table.lockedAt)
      .where(sql`${table.status} = 'sending'`),
    // Partial per migration 0481: `WHERE provider_message_id IS NOT NULL` —
    // rows not yet handed to a provider have no message id to index.
    index("email_delivery_provider_msg_idx")
      .on(table.providerMessageId)
      .where(sql`${table.providerMessageId} is not null`),
    // Migration 0481 orders `created_at DESC` for this index (most recent
    // first, matching the org-scoped delivery history views).
    index("email_delivery_org_created_idx").on(
      table.orgId,
      desc(table.createdAt),
    ),
  ],
);

export const emailSuppression = pgTable(
  "email_suppression",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    address: text("address").notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Matches migration 0481's `ON email_suppression (lower(address))` —
    // case-insensitive, so `Foo@example.com` and `foo@example.com` collide.
    uniqueIndex("email_suppression_address_uidx").on(
      sql`lower(${table.address})`,
    ),
  ],
);

export type EmailDeliveryRow = typeof emailDelivery.$inferSelect;
export type EmailDeliveryInsert = typeof emailDelivery.$inferInsert;
export type EmailDeliveryStatus = EmailDeliveryRow["status"];
