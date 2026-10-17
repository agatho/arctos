-- 0491_op285_accept_refuses_unusable_accounts.sql
--
-- Migration: 0491_op285_accept_refuses_unusable_accounts
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: feature/credential-lifecycle
--
-- [OP-285] Three defects in 0490, each reproduced by execution.
--
-- 1. THE REFUSAL WAS BYPASSABLE. 0490 refuses when the address belongs to a
--    soft-deleted account, on the stated premise that "the address stays
--    occupied until someone restores or purges the old row". That premise was
--    wrong: `user_email_unique` is `btree(email)`, not `btree(lower(email))`.
--    A soft-deleted row stored as `MixedCase@example.test` does not match
--    `lower(btrim(...))`, so the function fell through to its INSERT branch
--    and created a SECOND account at the lowercased address — new hash, role
--    granted, `password_set = true`. Mixed case is reachable:
--    `apps/web/src/app/api/v1/scim/v2/Users/route.ts` inserts the address as
--    the IdP sent it, unlike the OIDC and SAML paths.
--
--    Fixed in two places, because one is not enough. The lookup now compares
--    `lower(btrim(u.email))`, so it sees the row whatever case it is stored
--    in. And a unique index on `lower(email)` makes the premise TRUE for
--    every writer, not just this function — SCIM included. Measured before
--    adding it: zero case-duplicate addresses and zero rows where
--    `email <> lower(email)`, so it cannot fail on existing data.
--
-- 2. `is_active = false` HAD THE SAME DEFECT, and worse. A deactivated
--    account was treated as reusable: its hash was kept, the invited role was
--    granted to it, the invitation was marked ACCEPTED, and the invitee was
--    sent to `/login?joined=1` — where `providers.ts` refuses a deactivated
--    account. A dead end presented as success. Deactivated accounts are now
--    refused alongside deleted ones.
--
-- 3. 0490's OWN COMMENT WAS FALSE. It said the invitation is left `pending`
--    "so restoring the account makes the same link work rather than forcing a
--    reinvite". It does not: `apps/web/src/app/api/v1/auth/set-password/route.ts`
--    consumes the one-shot token BEFORE calling this function, so by the time
--    a refusal happens the link is already spent. That is true of the other
--    refusal paths too (revoked, expired) and is the price of making single
--    use atomic — but it was not true of what 0490 claimed, and a test
--    asserted the claim. The invitation is still left `pending` on purpose:
--    it keeps the admin's record of intent, and recovery is to revoke and
--    re-invite, which issues a fresh token.

-- ── The premise, made true for every writer ──────────────────────────────
-- Locking: a brief ACCESS EXCLUSIVE on `user` while the index builds.
-- CONCURRENTLY is unavailable here because migrate-all.ts runs each migration
-- inside one transaction, and that is the right trade: the guarantee is worth
-- more than the milliseconds.
CREATE UNIQUE INDEX IF NOT EXISTS user_email_lower_unique
  ON "user" (lower(email));

COMMENT ON INDEX user_email_lower_unique IS
  'OP-285: `user_email_unique` is case-SENSITIVE, so two rows could differ '
  'only by case and every lookup that normalises with lower() would see one '
  'of them. SCIM inserts the address as the IdP sent it.';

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
  'already had a credential, which was kept. Returns NO ROWS when the address '
  'belongs to a deleted or deactivated account. Matches the address '
  'case-insensitively.';

DO $$
DECLARE v_src text;
BEGIN
  SELECT prosrc INTO v_src FROM pg_proc
   WHERE oid = to_regprocedure('public.auth_accept_invitation(uuid, varchar, varchar)');
  IF v_src IS NULL THEN
    RAISE EXCEPTION '0491: auth_accept_invitation is missing';
  END IF;
  IF position('v_unusable' in v_src) = 0 THEN
    RAISE EXCEPTION '0491: auth_accept_invitation does not refuse unusable accounts';
  END IF;
  IF position('lower(btrim(u.email))' in v_src) = 0 THEN
    RAISE EXCEPTION '0491: auth_accept_invitation still matches the raw address';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = 'public' AND indexname = 'user_email_lower_unique'
  ) THEN
    RAISE EXCEPTION '0491: user_email_lower_unique is missing';
  END IF;
END $$;
