-- 0486_op284_account_token_revoke_worker.sql
--
-- Migration: 0486_op284_account_token_revoke_worker
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feature/credential-lifecycle
--
-- [OP-284] account_token holds credential token hashes; a hash IS the
-- capability to redeem the token. 0484 revoked the table from PUBLIC and
-- grc_app, but never granted grc_worker anything on the table: grc_worker
-- received arwd from the default privileges set up by 0399 for new tables
-- owned by grc. BYPASSRLS skips row policies, not table privileges, so that
-- default grant is what would let a compromised worker enumerate every hash.
--
-- The worker's legitimate route is EXECUTE on auth_issue_account_token and
-- auth_consume_account_token, which 0484 already grants. This removes the raw
-- table grant so a fresh migrate lands in the right state without the
-- provisioning script.

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker') THEN
    EXECUTE 'REVOKE ALL ON public.account_token FROM grc_worker';
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker')
     AND has_table_privilege('grc_worker', 'public.account_token',
                             'SELECT, INSERT, UPDATE, DELETE') THEN
    RAISE EXCEPTION '0486: grc_worker still holds a privilege on account_token';
  END IF;
END $$;
