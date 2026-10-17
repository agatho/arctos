-- 0482_op277_email_delivery_backfill.sql
--
-- Migration: 0482_op277_email_delivery_backfill
-- Breaking: no
-- Estimated-Duration: 5
-- Locking: short
-- Compensating-Required: no
-- Reviewer: feature/op274-mail-foundation
--
-- [OP-277] The obvious backfill would, on first deploy, mail months of
-- accumulated backlog in one burst. Rows with scheduled_for IS NULL have been
-- excluded by `lte(scheduled_for, NOW())` since the beginning, so they are
-- exactly the oldest and the most numerous. The backfill is therefore graded,
-- and the cutoff is a named constant rather than a predicate buried in a WHERE.
--
-- [Fix round 1] Grading by age alone was not enough — three more ways this
-- would have sent mail it should not:
--   - a recipient who previously hard-bounced (email_suppression) must not
--     be re-mailed just because their backlog looks otherwise sendable.
--     Checked ahead of the age arm, after the exhausted-retry arm (an
--     exhausted row is already terminal and unsent either way, so retry
--     count keeps priority for what failure_reason records).
--   - notification.scheduled_for, when set, must survive into
--     next_attempt_at — enqueue.ts does the same mapping for live traffic;
--     otherwise a row deliberately scheduled for next month goes out
--     immediately on first deploy.
--   - a soft-deleted or deactivated user's backlog must not be queued at
--     all: nobody reads that mailbox any more.
--
-- [Whole-branch review, Important 3] A fourth way, found after the branch's
-- own worker started running: this backfill keys its rows
-- `'migrated:' || n.id`, while live traffic (`enqueueEmail`, via
-- `notify.ts`) keys them with a SHA-256 derived from template/recipient/
-- notification id. The two key spaces never collide, so ANY notification the
-- new worker already enqueued individually — between deploy of the ledger
-- code and this migration running — gets a SECOND, differently-keyed row
-- from THIS statement and is mailed twice to a real person. The fix is the
-- same signal Critical 2 uses for the digest: a notification whose id
-- already appears in `email_delivery` (any status) has already been
-- accounted for and must not be inserted again here, regardless of key.

DO $$
DECLARE
  stale_cutoff_days constant int := 7;
  n_exhausted int; n_stale int; n_suppressed int; n_queued int;
BEGIN
  INSERT INTO email_delivery (
    org_id, user_id, notification_id, to_address, template_key, template_data,
    locale, priority, status, failure_reason, attempt_count, idempotency_key,
    next_attempt_at, created_at
  )
  SELECT n.org_id, n.user_id, n.id, u.email,
         COALESCE(n.template_key, 'task_reminder'),
         COALESCE(n.template_data, '{}'::jsonb),
         CASE WHEN u.language = 'en' THEN 'en' ELSE 'de' END,
         40,
         CASE
           WHEN n.retry_count >= 3 THEN 'failed'::email_delivery_status
           WHEN EXISTS (
             SELECT 1 FROM email_suppression s
              WHERE lower(s.address) = lower(u.email)
           ) THEN 'skipped'::email_delivery_status
           WHEN n.created_at < now() - make_interval(days => stale_cutoff_days)
             THEN 'skipped'::email_delivery_status
           ELSE 'queued'::email_delivery_status
         END,
         CASE
           WHEN n.retry_count >= 3 THEN 'migrated_exhausted'
           WHEN EXISTS (
             SELECT 1 FROM email_suppression s
              WHERE lower(s.address) = lower(u.email)
           ) THEN 'suppressed'
           WHEN n.created_at < now() - make_interval(days => stale_cutoff_days)
             THEN 'migrated_stale'
           ELSE NULL
         END,
         COALESCE(n.retry_count, 0),
         'migrated:' || n.id::text,
         -- Never earlier than now(): a scheduled_for already in the past (the
         -- common case for this backlog) must not create a next_attempt_at
         -- that is itself stale by construction. A future scheduled_for
         -- survives untouched, same as enqueue.ts's live-traffic mapping.
         GREATEST(now(), COALESCE(n.scheduled_for, now())),
         n.created_at
    FROM notification n
    JOIN "user" u ON u.id = n.user_id
   WHERE n.channel IN ('email', 'both')
     AND n.email_sent_at IS NULL
     AND n.deleted_at IS NULL
     -- Nobody reads a soft-deleted or deactivated user's mailbox.
     AND u.deleted_at IS NULL
     AND u.is_active
     -- [Important 3] Already accounted for by live traffic (a different,
     -- SHA-256 idempotency key) — inserting again here would double-send.
     AND NOT EXISTS (
       SELECT 1 FROM email_delivery ed WHERE ed.notification_id = n.id
     )
  ON CONFLICT (idempotency_key) DO NOTHING;

  SELECT count(*) FILTER (WHERE failure_reason = 'migrated_exhausted'),
         count(*) FILTER (WHERE failure_reason = 'migrated_stale'),
         count(*) FILTER (WHERE failure_reason = 'suppressed'),
         count(*) FILTER (WHERE status = 'queued')
    INTO n_exhausted, n_stale, n_suppressed, n_queued
    FROM email_delivery WHERE idempotency_key LIKE 'migrated:%';

  -- These counts are the state of every 'migrated:%' row at the moment this
  -- runs, not just what THIS execution inserted (ON CONFLICT DO NOTHING
  -- makes a second run a no-op for rows already migrated). Accurate as a
  -- "what happened" report on first deploy; on a later re-run it reports
  -- ledger state, not fresh activity.
  RAISE NOTICE 'backfill: % exhausted (now visible), % stale (recorded, not sent), % suppressed (recorded, not sent), % queued',
    n_exhausted, n_stale, n_suppressed, n_queued;
END $$;
