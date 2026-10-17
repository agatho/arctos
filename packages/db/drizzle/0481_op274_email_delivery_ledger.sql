-- 0481_op274_email_delivery_ledger.sql
--
-- Migration: 0481_op274_email_delivery_ledger
-- Breaking: no
-- Estimated-Duration: 2
-- Locking: short
-- Compensating-Required: no
-- Reviewer: feature/op274-mail-foundation
--
-- [OP-274] `notification.user_id` and `notification.org_id` are both NOT NULL,
-- so a verification mail to a person who has neither cannot be expressed in the
-- only mail queue the platform has. This ledger is that queue, with both
-- columns nullable. `notification` keeps its job as the in-app inbox and is not
-- touched by this migration.
--
-- [OP-275..OP-280] It also carries the queue state the inbox table never had:
-- an attempt counter with a next-attempt time (backoff in the table, not in a
-- sleep), a lease so a crashed run's rows come back, a priority so statutory
-- deadline mail overtakes digests, and a unique idempotency key.

CREATE TYPE email_delivery_status AS ENUM
  ('queued', 'sending', 'sent', 'skipped', 'failed');

CREATE TABLE IF NOT EXISTS email_delivery (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Nullable on purpose: a registration mail has neither yet (OP-274).
  org_id               uuid REFERENCES organization(id),
  user_id              uuid REFERENCES "user"(id),
  notification_id      uuid REFERENCES notification(id) ON DELETE SET NULL,
  to_address           text NOT NULL,
  from_name            text,
  from_address         text,
  reply_to             text,
  template_key         text NOT NULL,
  template_data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  locale               text NOT NULL DEFAULT 'de',
  priority             smallint NOT NULL DEFAULT 30,
  status               email_delivery_status NOT NULL DEFAULT 'queued',
  attempt_count        integer NOT NULL DEFAULT 0,
  next_attempt_at      timestamptz NOT NULL DEFAULT now(),
  locked_at            timestamptz,
  locked_by            text,
  idempotency_key      text NOT NULL,
  provider             text,
  provider_message_id  text,
  provider_error_code  text,
  last_error           text,
  failure_reason       text,
  sent_at              timestamptz,
  delivered_at         timestamptz,
  bounced_at           timestamptz,
  bounce_type          text,
  complained_at        timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  created_by           uuid,
  updated_by           uuid,
  deleted_at           timestamptz,
  deleted_by           uuid,
  CONSTRAINT email_delivery_locale_ck CHECK (locale IN ('de', 'en')),
  CONSTRAINT email_delivery_priority_ck CHECK (priority BETWEEN 1 AND 100),
  -- A terminal non-success state must say why. This is what turns OP-276's
  -- invisible dead letter into a row an operator can read.
  CONSTRAINT email_delivery_reason_ck CHECK (
    (status IN ('skipped', 'failed')) = (failure_reason IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS email_delivery_idempotency_uidx
  ON email_delivery (idempotency_key);

-- The claim query orders by (priority, next_attempt_at, created_at) over
-- queued rows only. Partial is safe here: the ON-CONFLICT-arbiter trap
-- documented in migration 0435 applies to conflict arbitration, not to reads.
CREATE INDEX IF NOT EXISTS email_delivery_claim_idx
  ON email_delivery (priority, next_attempt_at, created_at)
  WHERE status = 'queued';

CREATE INDEX IF NOT EXISTS email_delivery_lease_idx
  ON email_delivery (locked_at)
  WHERE status = 'sending';

CREATE INDEX IF NOT EXISTS email_delivery_provider_msg_idx
  ON email_delivery (provider_message_id)
  WHERE provider_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS email_delivery_org_created_idx
  ON email_delivery (org_id, created_at DESC);

COMMENT ON TABLE email_delivery IS
  'OP-274: the mail outbox. One row per recipient per message. org_id and '
  'user_id are nullable because a registration mail has neither; notification '
  'remains the in-app inbox and is unaffected.';
COMMENT ON COLUMN email_delivery.idempotency_key IS
  'OP-278: unique per logical message. Also sent to the provider as the '
  'Idempotency-Key header, so an ambiguous network failure cannot double-send.';

-- Hard bounces and complaints land here so a dead address is not mailed again.
CREATE TABLE IF NOT EXISTS email_suppression (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  address      text NOT NULL,
  reason       text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS email_suppression_address_uidx
  ON email_suppression (lower(address));

-- ── RLS ────────────────────────────────────────────────────────────────
-- Rows with org_id IS NULL are invisible to every tenant, which is correct:
-- a tenant admin has no business seeing mail addressed to someone who is not
-- yet in their tenant. The worker drains them because grc_worker holds
-- BYPASSRLS (and, per db-role-guard.ts, is not a superuser).
ALTER TABLE email_delivery ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_delivery FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS email_delivery_org_isolation ON email_delivery;
CREATE POLICY email_delivery_org_isolation
  ON email_delivery FOR ALL
  USING      (org_id = (NULLIF(current_setting('app.current_org_id', true), ''))::uuid)
  WITH CHECK (org_id = (NULLIF(current_setting('app.current_org_id', true), ''))::uuid);

-- email_suppression is deliberately cross-tenant: an address that hard-bounced
-- is dead for every tenant. It carries no org_id and is worker-owned.
ALTER TABLE email_suppression ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_suppression FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS email_suppression_read ON email_suppression;
CREATE POLICY email_suppression_read ON email_suppression FOR SELECT USING (true);

-- ── Audit ──────────────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS audit_email_delivery ON email_delivery;
CREATE TRIGGER audit_email_delivery
  AFTER INSERT OR UPDATE OR DELETE ON email_delivery
  FOR EACH ROW EXECUTE FUNCTION audit_trigger();

-- The recipient address and the template payload are personal data. Registering
-- them makes the scrub independent of whether the column name happens to match
-- audit_key_is_secret()'s heuristic (the lesson of migration 0466).
DO $$ BEGIN
  IF to_regclass('public.audit_sensitive_column') IS NOT NULL THEN
    INSERT INTO audit_sensitive_column (entity_type, column_name, reason)
    VALUES
      ('email_delivery', 'to_address',    'personal_data'),
      ('email_delivery', 'toAddress',     'personal_data'),
      ('email_delivery', 'template_data', 'personal_data'),
      ('email_delivery', 'templateData',  'personal_data'),
      ('email_suppression', 'address',    'personal_data')
    ON CONFLICT (entity_type, column_name) DO NOTHING;
  END IF;
END $$;

-- ── Grants ─────────────────────────────────────────────────────────────
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_delivery TO grc_app';
    EXECUTE 'GRANT SELECT ON public.email_suppression TO grc_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_delivery TO grc_worker';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_suppression TO grc_worker';
  END IF;
END $$;
