-- 0544_op357_bi_share_password_hash.sql
--
-- Migration: 0544_op357_bi_share_password_hash
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: fix/op357-bi-run-executor
--
-- [OP-357] Share links of BI reports: passwords hashed, token resolvable.
--
-- POST /api/v1/bi-reports/shares stored the password of a share link as
-- given, in plain text, in bi_shared_dashboard.password. The routes now
-- store a bcrypt hash (cost 12, packages/auth/src/password.ts).
--
-- A password written before cannot be hashed here: migrations compute no
-- hashes (scripts/check-migration-credentials.mjs, OP-267/OP-284). Leaving
-- it would keep the plain text in the table, and dropping it alone would
-- open the link to anyone holding it. So a link with a plain-text password
-- is deactivated and its password removed; the owner sets a new password
-- and reactivates it (PATCH /api/v1/bi-reports/shares/:id). A value that
-- already is a bcrypt hash is left alone, so a second run changes nothing.
--
-- Nothing read share_token: there was no public view. The view
-- (GET/POST /api/v1/portal/bi-share/:token) runs under grc_app without an
-- organisation -- the organisation follows from the token -- and the
-- FORCE-RLS policy of bi_shared_dashboard hides every row there. As for the
-- other anonymous tokens (0412), exactly the resolution goes through a
-- narrow SECURITY DEFINER function; everything after it runs under RLS in
-- the organisation it returns.

COMMENT ON COLUMN bi_shared_dashboard.password IS
  'OP-357: bcrypt hash of the share-link password, never the password itself. NULL: no password.';

DO $op357$
DECLARE
  o RECORD;
BEGIN
  FOR o IN
    SELECT DISTINCT org_id FROM bi_shared_dashboard
     WHERE password IS NOT NULL AND password !~ '^\$2[aby]\$\d\d\$'
  LOOP
    PERFORM set_config('app.current_org_id', o.org_id::text, true);
    UPDATE bi_shared_dashboard
       SET password = NULL,
           is_active = false
     WHERE org_id = o.org_id
       AND password IS NOT NULL
       AND password !~ '^\$2[aby]\$\d\d\$';
  END LOOP;
  PERFORM set_config('app.current_org_id', '', true);
END
$op357$;

CREATE OR REPLACE FUNCTION public.auth_resolve_bi_share_token(p_token text)
RETURNS TABLE (
  id uuid,
  org_id uuid,
  report_id uuid,
  password_hash varchar,
  expires_at timestamptz,
  is_active boolean
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT s.id, s.org_id, s.report_id, s.password, s.expires_at, s.is_active
    FROM public.bi_shared_dashboard s
   WHERE s.share_token = p_token
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.auth_resolve_bi_share_token(text) FROM PUBLIC;
DO $grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    GRANT EXECUTE ON FUNCTION public.auth_resolve_bi_share_token(text) TO grc_app;
  END IF;
END
$grant$;
