-- 0490_op285_accept_refuses_deleted_account.sql
--
-- Migration: 0490_op285_accept_refuses_deleted_account
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feature/credential-lifecycle
--
-- [OP-285] `auth_accept_invitation` matched soft-deleted accounts.
--
-- Its lookup was `WHERE u.email = lower(btrim(v_inv.email))` with no
-- `deleted_at` filter, carried over from 0487. A soft-deleted row therefore
-- counted as "the address already has an account": the function kept that
-- row's `password_hash`, granted the invited role TO THE DELETED USER, and
-- marked the invitation accepted.
--
-- 0489 made that visible rather than silent — it now returns
-- `password_set = false`, so the page tells the invitee to sign in with their
-- previous password. On a deleted account. Verified by execution before this
-- migration: `password_set` came back false for a row with `deleted_at` set.
--
-- Creating a fresh row instead is not available: `user_email_unique` is an
-- unconditional unique index, so the address is occupied until someone
-- restores or purges the old row. The honest answer is therefore to refuse
-- the invitation — the function returns no rows, which the route already
-- renders as "this invitation is no longer valid" (409), and an administrator
-- has to deal with the deleted account first.
--
-- `CREATE OR REPLACE` is enough here: the signature and return type are
-- unchanged from 0489, so the grants survive.

CREATE OR REPLACE FUNCTION public.auth_accept_invitation(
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
  v_deleted   boolean;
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

  -- Soft-deleted rows are read too, so they can be REFUSED rather than
  -- silently reused. Ignoring them is not an option: the address is still
  -- taken by the unique index.
  SELECT u.id,
         u.password_hash IS NOT NULL,
         u.deleted_at IS NOT NULL
    INTO v_uid, v_had_hash, v_deleted
    FROM "user" u
   WHERE u.email = lower(btrim(v_inv.email));

  IF v_deleted THEN
    -- No row returned: the caller answers "this invitation is no longer
    -- valid". The invitation is deliberately left `pending`, so restoring the
    -- account makes the same link work rather than forcing a reinvite.
    RETURN;
  END IF;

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
  'already had a credential, which was kept. Refuses (no rows) when the '
  'address belongs to a soft-deleted account.';

DO $$
DECLARE v_src text;
BEGIN
  SELECT prosrc INTO v_src FROM pg_proc
   WHERE oid = to_regprocedure('public.auth_accept_invitation(uuid, varchar, varchar)');
  IF v_src IS NULL THEN
    RAISE EXCEPTION '0490: auth_accept_invitation is missing';
  END IF;
  IF position('v_deleted' in v_src) = 0 THEN
    RAISE EXCEPTION '0490: auth_accept_invitation does not check deleted_at';
  END IF;
END $$;
