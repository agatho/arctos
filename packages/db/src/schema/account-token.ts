import {
  pgTable,
  uuid,
  varchar,
  timestamp,
  pgEnum,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { user, invitation } from "./platform";

export const accountTokenPurposeEnum = pgEnum("account_token_purpose", [
  "email_verify",
  "password_set",
  "password_reset",
]);

// [OP-284] Deny-all for grc_app: no policy exists and every privilege is
// revoked (migration 0484). Reads and writes go through the SECURITY DEFINER
// functions wrapped in packages/auth/src/account-token.ts. This schema exists
// for migrations, tests and the admin/superuser connection -- not for the
// request path.
export const accountToken = pgTable(
  "account_token",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purpose: accountTokenPurposeEnum("purpose").notNull(),
    userId: uuid("user_id").references(() => user.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 255 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    invitationId: uuid("invitation_id").references(() => invitation.id, {
      onDelete: "cascade",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: uuid("created_by"),
  },
  (table) => [
    uniqueIndex("account_token_hash_uidx").on(table.tokenHash),
    index("account_token_email_idx")
      .on(table.purpose, table.email)
      .where(sql`${table.consumedAt} IS NULL`),
    index("account_token_expiry_idx")
      .on(table.expiresAt)
      .where(sql`${table.consumedAt} IS NULL`),
  ],
);
