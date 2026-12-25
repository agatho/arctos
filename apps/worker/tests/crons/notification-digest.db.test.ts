// Integration test against a REAL PostgreSQL.
//
// [Whole-branch review, Critical 2] Before this fix, `processNotificationDigest`
// filtered its candidate notifications with `isNull(notification.emailSentAt)`.
// That column is written by nothing any more (this branch's `notify.ts`
// enqueues an individual `email_delivery` row per notification instead), so
// every `channel IN ('email','both')` notification stayed eligible for the
// digest FOREVER — a recipient who already got an individual mail for a
// notification got a SECOND copy of it in the next daily digest.
//
// This cannot be shown against a mocked `@grc/db`: the mock's `.where()`
// ignores whatever condition is built and always returns the seeded rows, so
// a suite using it would pass identically whether the filter checks
// `emailSentAt` or the ledger. It requires a real WHERE clause evaluated by
// real PostgreSQL — hence a DB-backed suite, `describe.skip`'d locally (see
// `apps/worker/tests/lib/job-runtime.db.test.ts` for why this repo's local
// database cannot run it) and executed in CI.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

suite(
  "notification-digest against PostgreSQL (whole-branch review, Critical 2)",
  () => {
    let sql: ReturnType<typeof postgres>;
    let processNotificationDigest: typeof import("../../src/crons/notification-digest").processNotificationDigest;
    let orgId: string;
    let userId: string;
    const suffix = Date.now();

    beforeAll(async () => {
      sql = postgres(URL!, { max: 4 });
      ({ processNotificationDigest } =
        await import("../../src/crons/notification-digest"));

      const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Digest Test Org " + suffix}, ${"DGT" + String(suffix).slice(-7)})
      RETURNING id`;
      orgId = org.id;

      // Opted into the daily digest, per the cron's own selection predicate
      // (`notification_preferences->>'emailMode' = 'daily_digest'`).
      const [u] = await sql<{ id: string }[]>`
      INSERT INTO "user" (email, name, password_hash, language, is_active, notification_preferences)
      VALUES (
        ${"digest-" + suffix + "@example.com"}, 'Digest Test User', 'x', 'de', true,
        ${sql.json({ emailMode: "daily_digest" })}
      )
      RETURNING id`;
      userId = u.id;
    }, 180_000);

    afterAll(async () => {
      if (!URL) return;
      await sql`SET session_replication_role = 'replica'`;
      await sql`DELETE FROM email_delivery WHERE user_id = ${userId}::uuid`;
      await sql`DELETE FROM notification WHERE org_id = ${orgId}::uuid`;
      await sql`DELETE FROM audit_log WHERE user_id = ${userId}::uuid`;
      await sql`DELETE FROM "user" WHERE id = ${userId}::uuid`;
      await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
      await sql`SET session_replication_role = 'origin'`;
      await sql.end({ timeout: 5 });
      const { baseClient } = await import("@grc/db");
      await baseClient.end({ timeout: 5 });
    }, 180_000);

    it("excludes a notification that already has an email_delivery row from the digest, and includes one that does not", async () => {
      const alreadyMailedTitle =
        "Digest probe (already mailed individually) " + suffix;
      const eligibleTitle = "Digest probe (not yet mailed) " + suffix;

      const [alreadyMailed] = await sql<{ id: string }[]>`
      INSERT INTO notification (user_id, org_id, type, title, channel, is_read, created_at)
      VALUES (${userId}, ${orgId}, 'task_assigned', ${alreadyMailedTitle}, 'email', false, now() - interval '1 hour')
      RETURNING id`;
      const [eligible] = await sql<{ id: string }[]>`
      INSERT INTO notification (user_id, org_id, type, title, channel, is_read, created_at)
      VALUES (${userId}, ${orgId}, 'task_assigned', ${eligibleTitle}, 'email', false, now() - interval '1 hour')
      RETURNING id`;

      // Simulate what `notify.ts`'s `enqueueMail` already did for the FIRST
      // notification: an individual email_delivery row exists for it. The
      // second notification has none — it was never mailed on its own.
      await sql`
      INSERT INTO email_delivery (
        user_id, notification_id, to_address, template_key, template_data,
        locale, priority, status, idempotency_key
      )
      VALUES (
        ${userId}, ${alreadyMailed.id}, ${"digest-" + suffix + "@example.com"},
        'task_assigned', '{}'::jsonb, 'de', 30, 'queued',
        ${"digest-test-individual:" + alreadyMailed.id}
      )`;

      await processNotificationDigest();

      const [digestRow] = await sql<
        { template_data: { notifications?: { title: string }[] } }[]
      >`
      SELECT template_data FROM email_delivery
       WHERE user_id = ${userId}::uuid AND template_key = 'notification_digest'
       ORDER BY created_at DESC
       LIMIT 1`;

      expect(digestRow).toBeDefined();
      const titles = (digestRow.template_data.notifications ?? []).map(
        (n) => n.title,
      );
      // The whole point of this test: the individually-mailed notification
      // must NOT be bundled a second time into the digest.
      expect(titles).not.toContain(alreadyMailedTitle);
      // And the untouched one must still make it into the digest — proving the
      // exclusion is selective, not a filter that happens to exclude everything.
      expect(titles).toContain(eligibleTitle);

      // Cleanup for this test's own rows (afterAll clears the rest by org/user).
      await sql`DELETE FROM notification WHERE id IN (${alreadyMailed.id}, ${eligible.id})`;
    }, 180_000);
  },
);
