-- 0485_op284_account_token_normalisation.sql
--
-- Migration: 0485_op284_account_token_normalisation
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feature/credential-lifecycle
--
-- [OP-284] 0484 normalised the address with btrim(), which strips only the
-- space. normaliseEmail() uses JS trim(), which also strips tab, CR, LF, VT,
-- FF and NBSP, so those variants of one address got separate buckets and each
-- its own cap of three live tokens. This replaces the function body; the
-- signature and search_path are unchanged and the grants are re-asserted.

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
  -- Mirrors normaliseEmail() in packages/auth/src/providers.ts, which is
  -- trim().toLowerCase(). JS trim() strips the ECMAScript WhiteSpace and
  -- LineTerminator sets; the class below lists exactly those code points
  -- (tab, LF, VT, FF, CR, space, NBSP, U+1680, U+2000-200A, U+2028/2029,
  -- U+202F, U+205F, U+3000, BOM). btrim() alone strips only the space.
  -- lower() is not identical to toLowerCase() for exotic scripts; for the
  -- ASCII addresses this guards, the two agree.
  v_email := lower(regexp_replace(
    p_email, '^[\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$', '', 'g'));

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

REVOKE ALL ON FUNCTION public.auth_issue_account_token(
  account_token_purpose, varchar, varchar, integer, uuid, uuid) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    GRANT EXECUTE ON FUNCTION public.auth_issue_account_token(
      account_token_purpose, varchar, varchar, integer, uuid, uuid) TO grc_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker') THEN
    GRANT EXECUTE ON FUNCTION public.auth_issue_account_token(
      account_token_purpose, varchar, varchar, integer, uuid, uuid) TO grc_worker;
  END IF;
END $$;
