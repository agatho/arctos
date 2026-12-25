-- 0504_op439_invitation_language.sql
--
-- Migration: 0504_op439_invitation_language
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: feature/op439-invite-language
--
-- [OP-439] The invitation mail was written in the language the inviting admin
-- happened to be using, and the account created on acceptance always started
-- in German (`user.language` defaults to 'de'). An invitee invited in English
-- therefore read an English mail and landed in a German interface.
--
-- The invitation now records the language the admin chose, and
-- auth_accept_invitation gives it to the account it creates. An account that
-- already exists (invited into a second organisation) keeps its own language:
-- the person chose that, the admin did not.
--
-- The function body is 0491's, unchanged except for the column list of the
-- INSERT and the v_inv select.

ALTER TABLE invitation
  ADD COLUMN IF NOT EXISTS language varchar(5) NOT NULL DEFAULT 'de';

COMMENT ON COLUMN invitation.language IS
  'OP-439: language of the invitation mail, and of the account created when '
  'the invitation is accepted.';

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
  v_unusable  boolean;
BEGIN
  -- FOR UPDATE: two concurrent accepts of one invitation serialise here, and
  -- the second finds status <> 'pending'.
  SELECT i.id, i.org_id, i.email, i.role, i.line_of_defense,
         i.invited_by, i.status, i.expires_at, i.language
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

  -- `lower(btrim(...))` on BOTH sides. Comparing the raw column missed a row
  -- stored in mixed case and then created a duplicate at the normalised
  -- address. Unusable rows are read rather than ignored, so they can be
  -- refused: the address belongs to them either way.
  SELECT u.id,
         u.password_hash IS NOT NULL,
         u.deleted_at IS NOT NULL OR NOT u.is_active
    INTO v_uid, v_had_hash, v_unusable
    FROM "user" u
   WHERE lower(btrim(u.email)) = lower(btrim(v_inv.email));

  IF v_unusable THEN
    -- Deleted or deactivated. Returning no rows makes the caller answer
    -- "this invitation is no longer valid" (409). Granting a role to such an
    -- account and reporting success sends the invitee to a login that
    -- `providers.ts` will refuse.
    --
    -- The invitation stays `pending` to preserve the admin's record of
    -- intent. It does NOT make the mailed link reusable: the token was
    -- consumed before this function was called. Recovery is to revoke and
    -- re-invite, which issues a fresh one.
    RETURN;
  END IF;

  IF v_uid IS NULL THEN
    INSERT INTO "user" (email, name, language, is_active, password_hash,
                        email_verified, password_changed_at,
                        created_by, updated_by)
    VALUES (lower(btrim(v_inv.email)),
            coalesce(nullif(btrim(p_name), ''), split_part(v_inv.email, '@', 1)),
            v_inv.language,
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
  'already had a credential, which was kept. Returns NO ROWS when the address '
  'belongs to a deleted or deactivated account. Matches the address '
  'case-insensitively. OP-439: an account it creates starts in the '
  'invitation language; an existing account keeps its own.';

DO $$
DECLARE v_src text;
BEGIN
  SELECT prosrc INTO v_src FROM pg_proc
   WHERE oid = to_regprocedure('public.auth_accept_invitation(uuid, varchar, varchar)');
  IF v_src IS NULL THEN
    RAISE EXCEPTION '0504: auth_accept_invitation is missing';
  END IF;
  IF position('v_inv.language' in v_src) = 0 THEN
    RAISE EXCEPTION '0504: auth_accept_invitation does not pass the invitation language on';
  END IF;
  IF position('v_unusable' in v_src) = 0
     OR position('lower(btrim(u.email))' in v_src) = 0 THEN
    RAISE EXCEPTION '0504: auth_accept_invitation lost a 0491 guard';
  END IF;
END $$;
