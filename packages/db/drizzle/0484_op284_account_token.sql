-- 0484_op284_account_token.sql
--
-- Migration: 0484_op284_account_token
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feature/credential-lifecycle
--
-- [OP-284] One table for every one-time credential link, and the two
-- functions that issue and redeem one.
--
-- WHY THE TABLE CARRIES NO org_id
--
-- Every use is pre-authentication. A registrant (Project C) has no
-- organisation; a password reset must work for a user whose membership is
-- irrelevant to proving they control the address. So the table is
-- platform-level and deny-all for grc_app, reachable only through the
-- SECURITY DEFINER functions below. Migration 0392 gave `verification_token`
-- the same posture; the difference is that this one has working accessors,
-- which is why that table stays dead instead of being revived (and
-- tests/rls/authjs-adapter-tables.test.ts fails if anything references it).
--
-- WHY SINGLE USE IS ONE STATEMENT
--
-- `UPDATE ... RETURNING` claims and reads the row in one go, so a second
-- concurrent call matches nothing. The invitation accept path this replaces
-- did read-then-write, so two clicks both passed its status check.

CREATE TYPE account_token_purpose AS ENUM (
  'email_verify',   -- prove control of an address (Project C; unused in B)
  'password_set',   -- first credential: invitation accept, approval
  'password_reset'  -- recovery for an existing account
);

CREATE TABLE account_token (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose       account_token_purpose NOT NULL,
  -- NULL until the user row exists: Project C issues a token before there is
  -- anyone to point at, and invitation acceptance creates the user on consume.
  user_id       uuid REFERENCES "user"(id) ON DELETE CASCADE,
  -- Always set, and always normalised by auth_issue_account_token. This is
  -- what the per-address cap counts and what consume returns -- never a
  -- client-supplied address.
  email         varchar(255) NOT NULL,
  token_hash    varchar(64) NOT NULL UNIQUE,
  expires_at    timestamptz NOT NULL,
  consumed_at   timestamptz,
  invitation_id uuid REFERENCES invitation(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid
);

CREATE INDEX account_token_email_idx ON account_token (purpose, email)
  WHERE consumed_at IS NULL;
CREATE INDEX account_token_expiry_idx ON account_token (expires_at)
  WHERE consumed_at IS NULL;

ALTER TABLE account_token ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_token FORCE  ROW LEVEL SECURITY;
-- No policy, deliberately. See the header.
REVOKE ALL ON account_token FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    EXECUTE 'REVOKE ALL ON public.account_token FROM grc_app';
  END IF;
END $$;

-- The hash is a credential equivalent: anyone holding it can redeem the
-- token, so it must not travel into the audit trail.
DO $$ BEGIN
  IF to_regclass('public.audit_sensitive_column') IS NOT NULL THEN
    INSERT INTO audit_sensitive_column (entity_type, column_name, reason)
    VALUES
      ('account_token', 'token_hash', 'credential'),
      ('account_token', 'tokenHash',  'credential'),
      ('account_token', 'email',      'personal_data')
    ON CONFLICT (entity_type, column_name) DO NOTHING;
  END IF;
END $$;

-- ── Issue ────────────────────────────────────────────────────────────────
--
-- The advisory lock is what makes the cap a cap. Counting and inserting in
-- one INSERT ... SELECT ... WHERE (count) < 3 is NOT atomic: two concurrent
-- callers both read 2 and both insert, giving 4. A transaction-level
-- advisory lock keyed on (purpose, email) serialises the pair, and it is the
-- same mechanism withJobLock already uses for cron overlap.
CREATE OR REPLACE FUNCTION public.auth_issue_account_token(
  p_purpose       account_token_purpose,
  p_email         varchar,
  p_token_hash    varchar,
  p_ttl_seconds   integer,
  p_user_id       uuid DEFAULT NULL,
  p_invitation_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_email varchar;
  v_live  integer;
  v_id    uuid;
BEGIN
  -- Same rule as normaliseEmail() in packages/auth/src/providers.ts.
  v_email := lower(btrim(p_email));

  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_purpose::text || ':' || v_email, 0)
  );

  SELECT count(*) INTO v_live
    FROM account_token
   WHERE purpose = p_purpose
     AND email = v_email
     AND consumed_at IS NULL
     AND expires_at > now();

  IF v_live >= 3 THEN
    -- NULL, not an exception: the caller must answer the same way whether or
    -- not it issued anything, so that /forgot-password cannot be used to
    -- discover which addresses exist.
    RETURN NULL;
  END IF;

  INSERT INTO account_token (
    purpose, user_id, email, token_hash, expires_at, invitation_id, created_by
  ) VALUES (
    p_purpose, p_user_id, v_email, p_token_hash,
    now() + make_interval(secs => p_ttl_seconds),
    p_invitation_id, p_user_id
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- ── Consume ──────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.auth_consume_account_token(
  p_purpose    account_token_purpose,
  p_token_hash varchar
)
RETURNS TABLE (id uuid, user_id uuid, email varchar, invitation_id uuid)
LANGUAGE sql
SECURITY DEFINER
VOLATILE
SET search_path = pg_catalog, public
AS $$
  UPDATE account_token
     SET consumed_at = now()
   WHERE token_hash = p_token_hash
     AND purpose = p_purpose
     AND consumed_at IS NULL
     AND expires_at > now()
  RETURNING id, user_id, email, invitation_id;
$$;

COMMENT ON FUNCTION public.auth_issue_account_token(
  account_token_purpose, varchar, varchar, integer, uuid, uuid) IS
  'OP-284: issues a one-time credential token. Returns NULL when the address '
  'already holds three live tokens of that purpose. Normalises the address.';
COMMENT ON FUNCTION public.auth_consume_account_token(
  account_token_purpose, varchar) IS
  'OP-284: redeems a token exactly once via UPDATE ... RETURNING. Zero rows '
  'when absent, expired or already consumed.';

DO $$
DECLARE
  fn text;
  fns text[] := ARRAY[
    'public.auth_issue_account_token(account_token_purpose, varchar, varchar, integer, uuid, uuid)',
    'public.auth_consume_account_token(account_token_purpose, varchar)'
  ];
BEGIN
  FOREACH fn IN ARRAY fns LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO grc_app', fn);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO grc_worker', fn);
    END IF;
  END LOOP;
END
$$;

-- ── End-state check ──────────────────────────────────────────────────────
-- A migration that silently does nothing is the placebo this project's own
-- review process exists to catch.
DO $$
DECLARE v_missing text;
BEGIN
  SELECT string_agg(f, ', ') INTO v_missing
    FROM unnest(ARRAY[
      'auth_issue_account_token(account_token_purpose, varchar, varchar, integer, uuid, uuid)',
      'auth_consume_account_token(account_token_purpose, varchar)'
    ]) AS f
   WHERE to_regprocedure('public.' || f) IS NULL;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION '0484: missing function(s): %', v_missing;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = 'account_token'
       AND c.relrowsecurity AND c.relforcerowsecurity
  ) THEN
    RAISE EXCEPTION '0484: account_token lacks RLS or FORCE';
  END IF;
END $$;
