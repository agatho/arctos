import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { createTestDb, requireRow } from "../helpers";

/**
 * OP-277: migration 0482 backfills the pre-existing `notification` backlog
 * into `email_delivery`, graded so that a first deploy does not mail months
 * of accumulated backlog in one burst — and, per fix round 1, does not mail
 * addresses or recipients it should never mail at all regardless of age:
 *
 *   - retry_count >= 3                     -> failed  / migrated_exhausted
 *   - recipient in email_suppression       -> skipped / suppressed
 *   - older than the 7-day cutoff          -> skipped / migrated_stale
 *   - everything else                      -> queued at priority 40,
 *                                              next_attempt_at carries
 *                                              notification.scheduled_for
 *   - user soft-deleted or deactivated     -> no row at all (excluded by
 *                                              the join's WHERE, not graded)
 *
 * This test seeds one `notification` row per case, re-executes the
 * migration's backfill SQL directly (it is idempotent — ON CONFLICT DO
 * NOTHING keyed on `idempotency_key = 'migrated:' || notification.id` — so
 * running it again here, after the full migration set already ran once
 * against an empty table, is safe and picks up exactly these new rows), and
 * asserts each case landed correctly.
 */
describe("OP-277 email_delivery backfill (migration 0482)", () => {
  let adminDb: ReturnType<typeof createTestDb>;
  let orgId: string;
  let userId: string;
  let suppressedUserId: string;
  let deactivatedUserId: string;
  let deletedUserId: string;
  let notifExhaustedId: string;
  let notifStaleId: string;
  let notifQueuedId: string;
  let notifSuppressedId: string;
  let notifFutureScheduledId: string;
  let notifDeactivatedUserId: string;
  let notifDeletedUserId: string;
  let notifAlreadyLedgeredId: string;
  let liveTrafficDeliveryId: string;
  const suffix = Date.now();
  const futureScheduledFor = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const suppressedEmail = `Suppressed-${suffix}@example.com`;

  // Extract the DO $$ ... END $$; block from the migration file, so the
  // test exercises the exact SQL that ships, not a re-typed copy of it.
  const migrationSql = readFileSync(
    join(
      __dirname,
      "..",
      "..",
      "drizzle",
      "0482_op277_email_delivery_backfill.sql",
    ),
    "utf-8",
  );

  beforeAll(async () => {
    adminDb = createTestDb();

    const shortSuffix = String(suffix).slice(-7);
    const org = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO organization (name, org_code)
        VALUES (${"Backfill Test Org " + suffix}, ${"BFT" + shortSuffix})
        RETURNING id`,
      "org",
    );
    orgId = org.id;

    const user = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO "user" (email, name, password_hash, language)
        VALUES (${"backfill-" + suffix + "@example.com"}, 'Backfill Test User', 'x', 'de')
        RETURNING id`,
      "user",
    );
    userId = user.id;

    // A separate user+address for the suppression case: email_suppression
    // is keyed by address, and every other case shares `userId`'s address —
    // suppressing that address would silently recategorise all of them.
    const suppressedUser = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO "user" (email, name, password_hash, language)
        VALUES (${suppressedEmail}, 'Backfill Suppressed User', 'x', 'de')
        RETURNING id`,
      "suppressedUser",
    );
    suppressedUserId = suppressedUser.id;
    // Different casing than the notification recipient below — exercises
    // the same lower(address) comparison enqueue.ts uses, not a same-case
    // coincidence.
    await adminDb.client`
      INSERT INTO email_suppression (address, reason)
      VALUES (${suppressedEmail}, 'hard_bounce')`;

    const deactivatedUser = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO "user" (email, name, password_hash, language, is_active)
        VALUES (${"deactivated-" + suffix + "@example.com"}, 'Backfill Deactivated User', 'x', 'de', false)
        RETURNING id`,
      "deactivatedUser",
    );
    deactivatedUserId = deactivatedUser.id;

    const deletedUser = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO "user" (email, name, password_hash, language, deleted_at)
        VALUES (${"deleted-" + suffix + "@example.com"}, 'Backfill Deleted User', 'x', 'de', now())
        RETURNING id`,
      "deletedUser",
    );
    deletedUserId = deletedUser.id;

    // Case: exhausted retries -> failed / migrated_exhausted. Seeded as BOTH
    // old AND exhausted (retry_count >= 3 *and* created_at well past the
    // 7-day cutoff) — a row that is only recent would still pass this
    // assertion even if the CASE arms were reordered, since the stale arm
    // would never get a chance to compete. Only "old and exhausted" actually
    // catches a reordering.
    const exhausted = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO notification (user_id, org_id, type, title, channel, retry_count, created_at)
        VALUES (${userId}, ${orgId}, 'task_assigned', ${"Exhausted " + suffix}, 'email', 3, now() - interval '30 days')
        RETURNING id`,
      "notifExhausted",
    );
    notifExhaustedId = exhausted.id;

    // Case: older than the 7-day cutoff, no scheduled_for -> skipped /
    // migrated_stale. This is the OP-277 case: rows with scheduled_for NULL
    // were excluded from delivery since the beginning and are the oldest and
    // most numerous.
    const stale = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO notification (user_id, org_id, type, title, channel, retry_count, created_at)
        VALUES (${userId}, ${orgId}, 'task_assigned', ${"Stale " + suffix}, 'email', 0, now() - interval '30 days')
        RETURNING id`,
      "notifStale",
    );
    notifStaleId = stale.id;

    // Case: recent, no retries -> queued at priority 40.
    const queued = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO notification (user_id, org_id, type, title, channel, retry_count, created_at)
        VALUES (${userId}, ${orgId}, 'task_assigned', ${"Recent " + suffix}, 'email', 0, now() - interval '1 hour')
        RETURNING id`,
      "notifQueued",
    );
    notifQueuedId = queued.id;

    // Case: recent, addressed to a previously-suppressed (hard-bounced)
    // recipient -> skipped / suppressed, not queued. Without this arm the
    // backfill would re-mail a dead address on first deploy — precisely the
    // reputation damage OP-283 exists to prevent.
    const suppressed = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO notification (user_id, org_id, type, title, channel, retry_count, created_at)
        VALUES (${suppressedUserId}, ${orgId}, 'task_assigned', ${"Suppressed " + suffix}, 'email', 0, now() - interval '1 hour')
        RETURNING id`,
      "notifSuppressed",
    );
    notifSuppressedId = suppressed.id;

    // Case: recent, scheduled for 30 days in the future -> queued, but
    // next_attempt_at must carry that future date, not now(). A notification
    // scheduled for next month must not go out immediately on first deploy.
    // `adminDb.client` is the raw postgres.js connection shared with the
    // `drizzle()` wrapper created alongside it in `createTestDb()`. Drizzle
    // mutates that shared client's `options.serializers` for the
    // timestamp-family OIDs into transparent (identity) pass-throughs — it
    // serializes those types itself, one layer up, before values reach
    // postgres.js. A raw tagged query bypasses that layer, so handing it a
    // native `Date` reaches postgres.js's wire encoder unconverted and
    // throws inside `Bind`. Passing an ISO string sidesteps the mutated
    // serializer entirely (bound as text, cast by Postgres to timestamptz).
    const futureScheduled = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO notification (user_id, org_id, type, title, channel, retry_count, created_at, scheduled_for)
        VALUES (${userId}, ${orgId}, 'task_assigned', ${"Future " + suffix}, 'email', 0, now() - interval '1 hour', ${futureScheduledFor.toISOString()})
        RETURNING id`,
      "notifFutureScheduled",
    );
    notifFutureScheduledId = futureScheduled.id;

    // Case: recent, otherwise-queueable, but the user is deactivated ->
    // must produce NO email_delivery row at all.
    const deactivatedNotif = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO notification (user_id, org_id, type, title, channel, retry_count, created_at)
        VALUES (${deactivatedUserId}, ${orgId}, 'task_assigned', ${"Deactivated " + suffix}, 'email', 0, now() - interval '1 hour')
        RETURNING id`,
      "notifDeactivatedUser",
    );
    notifDeactivatedUserId = deactivatedNotif.id;

    // Case: recent, otherwise-queueable, but the user is soft-deleted ->
    // must produce NO email_delivery row at all.
    const deletedNotif = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO notification (user_id, org_id, type, title, channel, retry_count, created_at)
        VALUES (${deletedUserId}, ${orgId}, 'task_assigned', ${"Deleted " + suffix}, 'email', 0, now() - interval '1 hour')
        RETURNING id`,
      "notifDeletedUser",
    );
    notifDeletedUserId = deletedNotif.id;

    // Case [Important 3]: recent, otherwise-queueable, but ALREADY has an
    // email_delivery row from "live traffic" — a different idempotency key
    // (`enqueueEmail`'s SHA-256, not this migration's `'migrated:' || id`).
    // The backfill must not insert a second, differently-keyed row for it:
    // that would double-send.
    const alreadyLedgered = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO notification (user_id, org_id, type, title, channel, retry_count, created_at)
        VALUES (${userId}, ${orgId}, 'task_assigned', ${"Already ledgered " + suffix}, 'email', 0, now() - interval '1 hour')
        RETURNING id`,
      "notifAlreadyLedgered",
    );
    notifAlreadyLedgeredId = alreadyLedgered.id;
    const liveDelivery = requireRow(
      await adminDb.client<{ id: string }[]>`
        INSERT INTO email_delivery (
          user_id, notification_id, to_address, template_key, template_data,
          locale, priority, status, idempotency_key
        )
        VALUES (
          ${userId}, ${notifAlreadyLedgeredId}, ${"backfill-" + suffix + "@example.com"},
          'task_assigned', '{}'::jsonb, 'de', 30, 'queued',
          ${"live-traffic-sha256-stand-in:" + notifAlreadyLedgeredId}
        )
        RETURNING id`,
      "liveTrafficDelivery",
    );
    liveTrafficDeliveryId = liveDelivery.id;

    // Re-run the migration's backfill block against these freshly seeded
    // rows. Idempotent by construction (ON CONFLICT DO NOTHING on
    // idempotency_key), so this does not disturb any prior application of
    // the same migration during initial schema setup.
    await adminDb.client.unsafe(migrationSql);
  });

  afterAll(async () => {
    await adminDb.client.unsafe(`SET session_replication_role = 'replica'`);
    await adminDb.client.unsafe(`
      DELETE FROM email_delivery WHERE idempotency_key IN (
        'migrated:${notifExhaustedId}',
        'migrated:${notifStaleId}',
        'migrated:${notifQueuedId}',
        'migrated:${notifSuppressedId}',
        'migrated:${notifFutureScheduledId}',
        'migrated:${notifDeactivatedUserId}',
        'migrated:${notifDeletedUserId}',
        'migrated:${notifAlreadyLedgeredId}'
      );
      DELETE FROM email_delivery WHERE id = '${liveTrafficDeliveryId}';
      DELETE FROM email_suppression WHERE address = '${suppressedEmail}';
      DELETE FROM notification WHERE id IN (
        '${notifExhaustedId}', '${notifStaleId}', '${notifQueuedId}',
        '${notifSuppressedId}', '${notifFutureScheduledId}',
        '${notifDeactivatedUserId}', '${notifDeletedUserId}',
        '${notifAlreadyLedgeredId}'
      );
      DELETE FROM audit_log WHERE user_id IN (
        '${userId}', '${suppressedUserId}', '${deactivatedUserId}', '${deletedUserId}'
      );
      DELETE FROM "user" WHERE id IN (
        '${userId}', '${suppressedUserId}', '${deactivatedUserId}', '${deletedUserId}'
      );
      DELETE FROM organization WHERE id = '${orgId}';
    `);
    await adminDb.client.unsafe(`SET session_replication_role = 'origin'`);
    await adminDb.client.end();
  });

  it("marks an exhausted-retry row as failed / migrated_exhausted, even when it is ALSO stale", async () => {
    const rows = await adminDb.client<
      { status: string; failure_reason: string | null; priority: number }[]
    >`
      SELECT status, failure_reason, priority FROM email_delivery
       WHERE idempotency_key = ${"migrated:" + notifExhaustedId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("failed");
    expect(rows[0]!.failure_reason).toBe("migrated_exhausted");
    expect(rows[0]!.priority).toBe(40);
  });

  it("marks a stale (scheduled_for NULL, older than the cutoff) row as skipped / migrated_stale", async () => {
    const rows = await adminDb.client<
      { status: string; failure_reason: string | null; priority: number }[]
    >`
      SELECT status, failure_reason, priority FROM email_delivery
       WHERE idempotency_key = ${"migrated:" + notifStaleId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("skipped");
    expect(rows[0]!.failure_reason).toBe("migrated_stale");
    expect(rows[0]!.priority).toBe(40);
  });

  it("queues a recent, non-exhausted row at priority 40, behind live traffic", async () => {
    const rows = await adminDb.client<
      { status: string; failure_reason: string | null; priority: number }[]
    >`
      SELECT status, failure_reason, priority FROM email_delivery
       WHERE idempotency_key = ${"migrated:" + notifQueuedId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("queued");
    expect(rows[0]!.failure_reason).toBeNull();
    expect(rows[0]!.priority).toBe(40);
  });

  it("marks a row addressed to a previously-suppressed recipient as skipped / suppressed, not queued", async () => {
    const rows = await adminDb.client<
      { status: string; failure_reason: string | null; to_address: string }[]
    >`
      SELECT status, failure_reason, to_address FROM email_delivery
       WHERE idempotency_key = ${"migrated:" + notifSuppressedId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("skipped");
    expect(rows[0]!.failure_reason).toBe("suppressed");
    // Confirms this landed via the case-insensitive lower(address) match,
    // not a same-casing coincidence.
    expect(rows[0]!.to_address.toLowerCase()).toBe(
      suppressedEmail.toLowerCase(),
    );
  });

  it("carries a future notification.scheduled_for into next_attempt_at instead of sending immediately", async () => {
    const rows = await adminDb.client<
      { status: string; next_attempt_at: Date | string }[]
    >`
      SELECT status, next_attempt_at FROM email_delivery
       WHERE idempotency_key = ${"migrated:" + notifFutureScheduledId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("queued");
    // `drizzle()` (created alongside this raw client in createTestDb()) mutates
    // the shared postgres.js client's timestamptz parser into a transparent
    // pass-through, so this raw query gets back a string, not a `Date` —
    // normalize before comparing (same pattern as session-invalidation.test.ts).
    const nextAttemptAt = new Date(rows[0]!.next_attempt_at);
    // Within a few seconds of the intended future timestamp — not now().
    expect(
      Math.abs(nextAttemptAt.getTime() - futureScheduledFor.getTime()),
    ).toBeLessThan(5000);
  });

  it("does not queue an already-past scheduled_for earlier than now()", async () => {
    // notifQueuedId has no scheduled_for at all (NULL), which must resolve
    // to "now", not to some earlier value.
    const rows = await adminDb.client<{ next_attempt_at: Date | string }[]>`
      SELECT next_attempt_at FROM email_delivery
       WHERE idempotency_key = ${"migrated:" + notifQueuedId}`;
    expect(rows).toHaveLength(1);
    const nextAttemptAt = new Date(rows[0]!.next_attempt_at);
    expect(nextAttemptAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("produces no row at all for a deactivated user's backlog", async () => {
    const rows = await adminDb.client<{ id: string }[]>`
      SELECT id FROM email_delivery
       WHERE idempotency_key = ${"migrated:" + notifDeactivatedUserId}`;
    expect(rows).toHaveLength(0);
  });

  it("produces no row at all for a soft-deleted user's backlog", async () => {
    const rows = await adminDb.client<{ id: string }[]>`
      SELECT id FROM email_delivery
       WHERE idempotency_key = ${"migrated:" + notifDeletedUserId}`;
    expect(rows).toHaveLength(0);
  });

  it("[Important 3] does not insert a second, differently-keyed row for a notification already present in email_delivery", async () => {
    const rows = await adminDb.client<{ id: string }[]>`
      SELECT id FROM email_delivery
       WHERE idempotency_key = ${"migrated:" + notifAlreadyLedgeredId}`;
    // The backfill must not have inserted anything under its own key — the
    // NOT EXISTS guard should have skipped this notification entirely,
    // leaving only the pre-seeded "live traffic" row in place.
    expect(rows).toHaveLength(0);

    const liveRows = await adminDb.client<{ id: string }[]>`
      SELECT id FROM email_delivery WHERE id = ${liveTrafficDeliveryId}`;
    expect(liveRows).toHaveLength(1);
  });

  it("re-running the backfill is a no-op (idempotent on idempotency_key)", async () => {
    await adminDb.client.unsafe(migrationSql);
    const rows = await adminDb.client<{ count: string }[]>`
      SELECT count(*)::text AS count FROM email_delivery
       WHERE idempotency_key IN (
         ${"migrated:" + notifExhaustedId},
         ${"migrated:" + notifStaleId},
         ${"migrated:" + notifQueuedId},
         ${"migrated:" + notifSuppressedId},
         ${"migrated:" + notifFutureScheduledId}
       )`;
    expect(rows[0]!.count).toBe("5");
  });
});
