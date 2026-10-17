-- 0489_op285_accept_reports_password_set.sql
--
-- Migration: 0489_op285_accept_reports_password_set
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feature/credential-lifecycle
--
-- [OP-285] `auth_accept_invitation` would not say whether it set the
-- credential, and the route assumed it had.
--
-- When the invited address already has an account -- someone invited into a
-- second organisation -- the function deliberately keeps the existing hash:
-- `password_hash = coalesce(password_hash, p_password_hash)`. That is the
-- right call, and 0487's comment says why: the invitation proves control of
-- the mailbox, not of the account. Letting it through would turn any
-- invitation into a password reset for an existing user.
--
-- But the function returned a row either way, so POST /api/v1/auth/set-password
-- answered `200 {ok:true}` and the page told the invitee their chosen password
-- was set. It was not. They would then fail to log in with it, with nothing
-- anywhere explaining why -- and "an invited colleague cannot get in" is the
-- exact failure this whole piece of work exists to remove.
--
-- The function now reports which branch it took. `CREATE OR REPLACE` cannot
-- widen a RETURNS TABLE, so the function is dropped and recreated; the grants
-- are reapplied below because DROP takes them with it.

DROP FUNCTION IF EXISTS public.auth_accept_invitation(uuid, varchar, varchar);

CREATE FUNCTION public.auth_accept_invitation(
  p_invitation_id uuid,
  p_name          varchar,
  p_password_hash varchar
)
RETURNS TABLE (user_id uuid, org_id uuid, password_set boolean)
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_inv       record;
  v_uid       uuid;
  v_had_hash  boolean;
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

  SELECT u.id, u.password_hash IS NOT NULL
    INTO v_uid, v_had_hash
    FROM "user" u
   WHERE u.email = lower(btrim(v_inv.email));

  IF v_uid IS NULL THEN
    INSERT INTO "user" (email, name, is_active, password_hash,
                        email_verified, password_changed_at,
                        created_by, updated_by)
    VALUES (lower(btrim(v_inv.email)),
            coalesce(nullif(btrim(p_name), ''), split_part(v_inv.email, '@', 1)),
            true, p_password_hash, now(), now(),
            v_inv.invited_by, v_inv.invited_by)
    RETURNING id INTO v_uid;
    v_had_hash := false;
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

  -- false exactly when an existing credential was kept, which is the one case
  -- the caller must not describe as "your password has been set".
  RETURN QUERY SELECT v_uid, v_inv.org_id, NOT v_had_hash;
END;
$$;

COMMENT ON FUNCTION public.auth_accept_invitation(uuid, varchar, varchar) IS
  'OP-285: creates or reuses the user, sets the credential, grants the '
  'invited role and marks the invitation accepted, in one transaction. '
  'Re-checks status and expiry, because the invitation may have been revoked '
  'after its mail was sent. Returns password_set = false when the address '
  'already had a credential, which was kept.';

DO $$
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.auth_accept_invitation(uuid, varchar, varchar) FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.auth_accept_invitation(uuid, varchar, varchar) TO grc_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.auth_accept_invitation(uuid, varchar, varchar) TO grc_worker';
  END IF;
END
$$;

DO $$
DECLARE v_cols text;
BEGIN
  IF to_regprocedure('public.auth_accept_invitation(uuid, varchar, varchar)') IS NULL THEN
    RAISE EXCEPTION '0489: auth_accept_invitation is missing';
  END IF;
  -- The point of this migration is the third column; assert it is there.
  SELECT string_agg(a, ',' ORDER BY ord)
    INTO v_cols
    FROM unnest(
           (SELECT proargnames FROM pg_proc
             WHERE oid = to_regprocedure('public.auth_accept_invitation(uuid, varchar, varchar)'))
         ) WITH ORDINALITY AS t(a, ord);
  IF v_cols IS NULL OR position('password_set' in v_cols) = 0 THEN
    RAISE EXCEPTION '0489: auth_accept_invitation does not return password_set (got: %)', v_cols;
  END IF;
END $$;
