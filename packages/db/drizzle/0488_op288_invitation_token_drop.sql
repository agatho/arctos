-- 0488_op288_invitation_token_drop.sql
--
-- Migration: 0488_op288_invitation_token_drop
-- Breaking: yes-breaking
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feature/credential-lifecycle
--
-- [OP-288] `invitation.token` held a plaintext crypto.randomUUID() with a
-- UNIQUE constraint, and GET /api/v1/invitations returned it to any org
-- admin. A value that grants account creation was readable at rest and over
-- an ordinary list endpoint.
--
-- Credentials now live in account_token as a SHA-256 hash (0484), so the
-- column has no remaining purpose.
--
-- WHY PENDING INVITATIONS ARE EXPIRED RATHER THAN MIGRATED
--
-- A token can only be mailed as its raw secret, and we store only hashes.
-- The plaintext in this column could technically be re-sent, but every one
-- of these invitations was unusable anyway: the accept route discarded the
-- password (OP-285), so nobody who followed such a link could log in. There
-- is nothing working to preserve. The count is printed so the operator knows
-- how many people to re-invite.

DO $$
DECLARE v_pending integer;
BEGIN
  SELECT count(*) INTO v_pending
    FROM invitation
   WHERE status = 'pending' AND deleted_at IS NULL;

  UPDATE invitation
     SET status = 'expired', updated_at = now()
   WHERE status = 'pending' AND deleted_at IS NULL;

  RAISE NOTICE '0488: expired % pending invitation(s); they were unusable '
               'because the accept route discarded the password (OP-285). '
               'Re-invite those addresses.', v_pending;
END $$;

DROP INDEX IF EXISTS inv_token_idx;
ALTER TABLE invitation DROP COLUMN IF EXISTS token;

DROP FUNCTION IF EXISTS public.auth_resolve_invitation_token(varchar);

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'invitation'
       AND column_name = 'token'
  ) THEN
    RAISE EXCEPTION '0488: invitation.token still present';
  END IF;
END $$;
