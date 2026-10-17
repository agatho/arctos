-- 0487_op284_account_appliers.sql
--
-- Migration: 0487_op284_account_appliers
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feature/credential-lifecycle
--
-- [OP-285, OP-286] The three writes that a pre-authentication request cannot
-- perform for itself.
--
-- `user` is FORCE RLS and its policies key off app.current_user_id, which a
-- public route has not got. `email_delivery` keys off app.current_org_id,
-- which a password reset has not got either -- its policy is
-- `org_id = current_org`, so an org-less INSERT fails WITH CHECK even though
-- the column is nullable. Migration 0483 set this precedent for the Resend
-- webhook with three narrow settlers; these are the same shape.
--
-- Each function is parameterised by an opaque identifier, never by an
-- organisation, so a caller cannot choose a tenant to write into.

-- ── Set a credential ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.auth_set_password(
  p_user_id       uuid,
  p_password_hash varchar
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
VOLATILE
SET search_path = pg_catalog, public
AS $$
  UPDATE "user"
     SET password_hash          = p_password_hash,
         must_change_password   = false,
         password_changed_at    = now(),
         failed_login_attempts  = 0,
         last_failed_login_at   = NULL,
         locked_until           = NULL,
         -- Every other session for this user dies. A credential change that
         -- leaves old sessions alive is not a credential change.
         sessions_valid_from    = now(),
         updated_at             = now()
   WHERE id = p_user_id;
$$;

-- ── Accept an invitation ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.auth_accept_invitation(
  p_invitation_id uuid,
  p_name          varchar,
  p_password_hash varchar
)
RETURNS TABLE (user_id uuid, org_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inv  record;
  v_uid  uuid;
BEGIN
  -- FOR UPDATE: two concurrent accepts of one invitation serialise here, and
  -- the second finds status <> 'pending'.
  SELECT i.id, i.org_id, i.email, i.role, i.line_of_defense,
         i.invited_by, i.status, i.expires_at
    INTO v_inv
    FROM invitation i
   WHERE i.id = p_invitation_id
     AND i.deleted_at IS NULL
   FOR UPDATE;

  -- Checked HERE, not only when the token was issued. The admin may have
  -- revoked the invitation after the mail went out.
  IF v_inv.id IS NULL
     OR v_inv.status <> 'pending'
     OR v_inv.expires_at <= now() THEN
    RETURN;
  END IF;

  SELECT u.id INTO v_uid FROM "user" u WHERE u.email = lower(btrim(v_inv.email));

  IF v_uid IS NULL THEN
    INSERT INTO "user" (email, name, is_active, password_hash,
                        email_verified, password_changed_at,
                        created_by, updated_by)
    VALUES (lower(btrim(v_inv.email)),
            coalesce(nullif(btrim(p_name), ''), split_part(v_inv.email, '@', 1)),
            true, p_password_hash, now(), now(),
            v_inv.invited_by, v_inv.invited_by)
    RETURNING id INTO v_uid;
  ELSE
    -- The address already has an account (invited into a second org). Do NOT
    -- overwrite an existing credential: the invitation proves control of the
    -- mailbox, not of the account.
    UPDATE "user"
       SET email_verified = coalesce(email_verified, now()),
           password_hash  = coalesce(password_hash, p_password_hash),
           updated_at     = now()
     WHERE id = v_uid;
  END IF;

  INSERT INTO user_organization_role
    (user_id, org_id, role, line_of_defense, created_by, updated_by)
  VALUES (v_uid, v_inv.org_id, v_inv.role, v_inv.line_of_defense,
          v_inv.invited_by, v_inv.invited_by)
  ON CONFLICT DO NOTHING;

  UPDATE invitation
     SET status = 'accepted', accepted_at = now(), updated_at = now()
   WHERE id = v_inv.id;

  RETURN QUERY SELECT v_uid, v_inv.org_id;
END;
$$;

-- ── Enqueue an org-less mail ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.auth_enqueue_account_mail(
  p_template_key    text,
  p_to_address      text,
  p_template_data   jsonb,
  p_locale          text,
  p_idempotency_key text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_to varchar;
  v_id uuid;
BEGIN
  -- An allowlist, so this cannot become a generic cross-tenant mail cannon.
  IF p_template_key NOT IN (
    'user_invited', 'account_verify_email',
    'account_password_reset', 'account_pending_approval'
  ) THEN
    RAISE EXCEPTION '% is not an account mail template', p_template_key;
  END IF;

  v_to := lower(btrim(p_to_address));

  -- Same courtesy enqueueEmail extends: a suppressed address is not mailed.
  IF EXISTS (SELECT 1 FROM email_suppression WHERE address = v_to) THEN
    RETURN NULL;
  END IF;

  INSERT INTO email_delivery
    (org_id, to_address, template_key, template_data, locale, priority,
     status, idempotency_key)
  VALUES
    (NULL, v_to, p_template_key, coalesce(p_template_data, '{}'::jsonb),
     CASE WHEN p_locale = 'en' THEN 'en' ELSE 'de' END,
     20,            -- interactive: priority.ts names verification, reset, invitation
     'queued', p_idempotency_key)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

COMMENT ON FUNCTION public.auth_set_password(uuid, varchar) IS
  'OP-286: sets a credential, clears lockout and must_change_password, and '
  'invalidates every existing session via sessions_valid_from.';
COMMENT ON FUNCTION public.auth_accept_invitation(uuid, varchar, varchar) IS
  'OP-285: creates or reuses the user, sets the credential, grants the '
  'invited role and marks the invitation accepted, in one transaction. '
  'Re-checks status and expiry, because the invitation may have been revoked '
  'after its mail was sent.';
COMMENT ON FUNCTION public.auth_enqueue_account_mail(
  text, text, jsonb, text, text) IS
  'OP-286: enqueues ONE org-less email_delivery row. grc_app cannot insert '
  'one directly because the RLS policy is org_id = current_org.';

DO $$
DECLARE
  fn text;
  fns text[] := ARRAY[
    'public.auth_set_password(uuid, varchar)',
    'public.auth_accept_invitation(uuid, varchar, varchar)',
    'public.auth_enqueue_account_mail(text, text, jsonb, text, text)'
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

DO $$
DECLARE v_missing text;
BEGIN
  SELECT string_agg(f, ', ') INTO v_missing
    FROM unnest(ARRAY[
      'auth_set_password(uuid, varchar)',
      'auth_accept_invitation(uuid, varchar, varchar)',
      'auth_enqueue_account_mail(text, text, jsonb, text, text)'
    ]) AS f
   WHERE to_regprocedure('public.' || f) IS NULL;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION '0487: missing function(s): %', v_missing;
  END IF;
END $$;
