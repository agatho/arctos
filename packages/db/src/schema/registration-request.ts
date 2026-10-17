import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organization, user } from "./platform";

export const registrationStatusEnum = pgEnum("registration_status", [
  "pending_verification",
  "verified",
  "approved",
  "rejected",
  "expired",
]);

/**
 * A self-service registration, from the moment someone types an address until
 * the owner decides. Platform-level and deny-all for grc_app: a registrant has
 * no organisation, because the organisation is what approval creates. Reachable
 * only through the auth_*_registration* functions in migration 0493.
 *
 * The partial unique index that allows one open request per address is in the
 * migration, not here: Drizzle cannot express a WHERE on a unique index.
 */
export const registrationRequest = pgTable(
  "registration_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    status: registrationStatusEnum("status")
      .notNull()
      .default("pending_verification"),
    email: varchar("email", { length: 255 }).notNull(),
    fullName: varchar("full_name", { length: 200 }).notNull(),
    company: varchar("company", { length: 200 }).notNull(),
    note: text("note"),
    // [OP-326] The language the applicant used. Written once, when it is the
    // only moment anybody knows it: approve and resend are acted on by a
    // reviewer whose own language is not the applicant's. The shape check and
    // the reason the default is `en` are in migration 0495.
    locale: varchar("locale", { length: 5 }).notNull().default("en"),
    orgId: uuid("org_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    decidedBy: uuid("decided_by").references(() => user.id, {
      onDelete: "set null",
    }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    rejectReason: text("reject_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("registration_request_status_idx").on(table.status, table.createdAt),
  ],
);
