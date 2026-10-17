-- 0493_op318_registration_request.sql
--
-- Migration: 0493_op318_registration_request
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feature/self-registration
--
-- [OP-318] Self-service registration. One table for a request that outlives
-- its token, and the accessors that are the only way in.
--
-- WHY THE TABLE CARRIES NO org_id
--
-- A registrant has no organisation — the organisation is what approval
-- CREATES. So the table is platform-level and deny-all for grc_app, reachable
-- only through the SECURITY DEFINER functions below. Same posture as
-- account_token (0484), and for the same reason.
--
-- WHY APPROVAL IS ONE FUNCTION
--
-- It writes organization, "user", user_organization_role and module_config.
-- Both of the first two are FORCE RLS, and the org context would have to
-- change half-way through (the role and module rows belong to the NEW org).
-- This function is SECURITY DEFINER and runs as the table owner, which
-- bypasses RLS entirely, so no org context is needed at all; that is also why
-- the function checks its actor itself. Doing the same from TypeScript
-- means two connections and a window in which an org exists with no user in
-- it — invisible in the queue and unfixable from the UI. One function, one
-- transaction, no window.

CREATE TYPE registration_status AS ENUM (
  'pending_verification',
  'verified',
  'approved',
  'rejected',
  'expired'
);

CREATE TABLE registration_request (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status        registration_status NOT NULL DEFAULT 'pending_verification',
  email         varchar(255) NOT NULL,
  full_name     varchar(200) NOT NULL,
  company       varchar(200) NOT NULL,
  note          text,
  org_id        uuid REFERENCES organization(id) ON DELETE SET NULL,
  user_id       uuid REFERENCES "user"(id) ON DELETE SET NULL,
  decided_by    uuid REFERENCES "user"(id) ON DELETE SET NULL,
  decided_at    timestamptz,
  reject_reason text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- One request in flight per address. A DECIDED request does not block a later
-- one: a colleague declined today may be admitted next month.
CREATE UNIQUE INDEX registration_request_open_email_uniq
  ON registration_request (email)
  WHERE status IN ('pending_verification', 'verified');

CREATE INDEX registration_request_status_idx
  ON registration_request (status, created_at DESC);

ALTER TABLE registration_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE registration_request FORCE  ROW LEVEL SECURITY;
-- No policy, deliberately. See the header.
REVOKE ALL ON registration_request FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    EXECUTE 'REVOKE ALL ON public.registration_request FROM grc_app';
  END IF;
END $$;

-- ── Create ────────────────────────────────────────────────────────────────
--
-- Returns NULL for every refusal, and the caller answers the same either way.
-- A different answer for "you already have an account" is an enumeration
-- oracle, which is the whole reason /register has one response.
CREATE OR REPLACE FUNCTION public.auth_create_registration_request(
  p_email     text,
  p_full_name text,
  p_company   text,
  p_note      text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id    uuid;
BEGIN
  IF v_email = '' OR btrim(coalesce(p_full_name, '')) = ''
     OR btrim(coalesce(p_company, '')) = '' THEN
    RETURN NULL;
  END IF;

  -- NOT auth_lookup_user_by_email: that filters deleted_at IS NULL, and a
  -- soft-deleted row still occupies the unique email index. Accepting such an
  -- address here would let approval fail forever on a constraint nobody can
  -- see from the queue.
  IF EXISTS (SELECT 1 FROM public."user" u WHERE lower(u.email) = v_email) THEN
    RETURN NULL;
  END IF;

  -- The open-state unique index would otherwise block this address for ever
  -- if the first attempt was never verified. Expired here, where it matters,
  -- by the person who cares. See the spec §10 for why there is no cron.
  UPDATE registration_request
     SET status = 'expired', updated_at = now()
   WHERE email = v_email
     AND status = 'pending_verification'
     AND created_at < now() - make_interval(secs => 24 * 3600);

  INSERT INTO registration_request (email, full_name, company, note)
  VALUES (
    left(v_email, 255),
    left(btrim(p_full_name), 200),
    left(btrim(p_company), 200),
    left(nullif(btrim(coalesce(p_note, '')), ''), 2000)
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_id;

  -- NULL when the partial unique index refused: a request is already open.
  RETURN v_id;
END $$;

-- ── Verify ────────────────────────────────────────────────────────────────
--
-- Consuming the token is single-use by construction (0484 claims the row with
-- UPDATE ... RETURNING), so two clicks on one mail link cannot both pass.
CREATE OR REPLACE FUNCTION public.auth_verify_registration(p_token_hash text)
RETURNS TABLE (request_id uuid, email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_email text;
BEGIN
  SELECT t.email INTO v_email
    FROM auth_consume_account_token('email_verify'::account_token_purpose,
                                    p_token_hash) AS t;
  IF v_email IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE registration_request r
     SET status = 'verified', updated_at = now()
   WHERE r.email = lower(btrim(v_email))
     AND r.status = 'pending_verification'
  RETURNING r.id, r.email::text;
END $$;

-- ── List ──────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.auth_list_registrations(
  p_status registration_status DEFAULT NULL
)
RETURNS TABLE (
  id            uuid,
  status        registration_status,
  email         varchar(255),
  full_name     varchar(200),
  company       varchar(200),
  note          text,
  org_id        uuid,
  user_id       uuid,
  decided_at    timestamptz,
  reject_reason text,
  created_at    timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT r.id, r.status, r.email, r.full_name, r.company, r.note,
         r.org_id, r.user_id, r.decided_at, r.reject_reason, r.created_at
    FROM registration_request r
   WHERE p_status IS NULL OR r.status = p_status
   ORDER BY r.created_at DESC
   LIMIT 500;
$$;

-- ── Approve ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.auth_approve_registration(
  p_request_id uuid,
  p_decided_by uuid
)
RETURNS TABLE (user_id uuid, org_id uuid, email text, full_name text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_email    text;
  v_name     text;
  v_company  text;
  v_org_id   uuid := gen_random_uuid();
  v_user_id  uuid := gen_random_uuid();
  v_code     text;
  v_attempt  int := 0;
BEGIN
  -- Defence in depth. The route also checks this (and is where the useful
  -- error message comes from), but a SECURITY DEFINER function that mints an
  -- admin account should not depend on its only caller being correct. NULL is
  -- refused too: an approval has an actor by definition.
  IF p_decided_by IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM platform_admin pa
        WHERE pa.user_id = p_decided_by AND pa.revoked_at IS NULL
     ) THEN
    RAISE EXCEPTION
      'OP-318: approve/reject requires an active platform administrator';
  END IF;

  -- Claim the request in one statement. A concurrent reject or a second
  -- approve matches nothing and this function returns no rows.
  UPDATE registration_request r
     SET status = 'approved', decided_by = p_decided_by,
         decided_at = now(), updated_at = now()
   WHERE r.id = p_request_id AND r.status = 'verified'
  RETURNING r.email, r.full_name, r.company
       INTO v_email, v_name, v_company;

  IF v_email IS NULL THEN
    RETURN;
  END IF;

  -- The claim above has already happened, and a RAISE rolls it back with
  -- everything else, so the request returns to 'verified' and the owner can
  -- retry once the collision is resolved. A bare constraint violation here
  -- would say "duplicate key value violates unique constraint" and name
  -- neither the address nor what to do about it.
  IF EXISTS (SELECT 1 FROM public."user" u WHERE lower(u.email) = v_email) THEN
    RAISE EXCEPTION
      'OP-318: % already has a user row; approve cannot create a second. '
      'Resolve the existing account first, then approve again.', v_email;
  END IF;

  -- org_code is unique and only 10 characters. Derive from the company name,
  -- then fall back to random suffixes. Five tries, then give up loudly rather
  -- than loop. The RAISE aborts the whole approval, including the claim
  -- above, so the request stays 'verified' and can be retried.
  LOOP
    v_attempt := v_attempt + 1;
    IF v_attempt = 1 THEN
      v_code := upper(substring(regexp_replace(v_company, '[^A-Za-z0-9]', '', 'g')
                                from 1 for 6));
      IF length(coalesce(v_code, '')) < 2 THEN
        v_code := 'ORG';
      END IF;
      v_code := v_code || substring(replace(gen_random_uuid()::text, '-', '')
                                    from 1 for 4);
    ELSE
      v_code := 'ORG' || substring(replace(gen_random_uuid()::text, '-', '')
                                   from 1 for 7);
    END IF;
    v_code := substring(v_code from 1 for 10);
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM organization o WHERE o.org_code = v_code
    );
    IF v_attempt >= 5 THEN
      RAISE EXCEPTION
        'OP-318: no free org_code after % attempts for company %',
        v_attempt, v_company;
    END IF;
  END LOOP;

  -- 'holding' because this organisation has no parent: it is the registrant's
  -- own root tenant, not a subsidiary of anybody. The column default is
  -- 'subsidiary', which would be a lie about a row with parent_org_id NULL.
  INSERT INTO organization (id, name, type, org_code)
  VALUES (v_org_id, v_company, 'holding', v_code);

  -- No password_hash: the credential is set later through the password_set
  -- token, which is the posture Project B decided. email_verified is set
  -- because this flow only reaches approval after the address was proven.
  INSERT INTO "user" (id, email, name, email_verified)
  VALUES (v_user_id, v_email, v_name, now());

  INSERT INTO user_organization_role (user_id, org_id, role)
  VALUES (v_user_id, v_org_id, 'admin');

  -- Without this, ModuleGate blocks every page with an "activate module"
  -- screen: module_config is otherwise only populated by the demo seed. Same
  -- statement as POST /api/v1/organizations.
  INSERT INTO module_config (org_id, module_key, ui_status, is_data_active,
                             enabled_at, enabled_by, created_by, updated_by)
  SELECT v_org_id, md.module_key, 'enabled', true, now(),
         v_user_id, v_user_id, v_user_id
    FROM module_definition md
   WHERE md.license_tier = 'included' AND md.is_active_in_platform = true
  ON CONFLICT (org_id, module_key) DO NOTHING;

  UPDATE registration_request
     SET org_id = v_org_id, user_id = v_user_id, updated_at = now()
   WHERE id = p_request_id;

  RETURN QUERY SELECT v_user_id, v_org_id, v_email, v_name;
END $$;

-- ── Reject ────────────────────────────────────────────────────────────────
--
-- Sends no mail; see the spec §8 for why a rejection notice is a signal and a
-- channel, not a courtesy.
CREATE OR REPLACE FUNCTION public.auth_reject_registration(
  p_request_id uuid,
  p_decided_by uuid,
  p_reason     text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  -- Defence in depth. The route also checks this (and is where the useful
  -- error message comes from), but a SECURITY DEFINER function that mints an
  -- admin account should not depend on its only caller being correct. NULL is
  -- refused too: an approval has an actor by definition.
  IF p_decided_by IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM platform_admin pa
        WHERE pa.user_id = p_decided_by AND pa.revoked_at IS NULL
     ) THEN
    RAISE EXCEPTION
      'OP-318: approve/reject requires an active platform administrator';
  END IF;

  UPDATE registration_request r
     SET status = 'rejected', decided_by = p_decided_by, decided_at = now(),
         reject_reason = nullif(btrim(coalesce(p_reason, '')), ''),
         updated_at = now()
   WHERE r.id = p_request_id
     AND r.status IN ('pending_verification', 'verified')
  RETURNING r.id INTO v_id;
  RETURN v_id IS NOT NULL;
END $$;

REVOKE ALL ON FUNCTION public.auth_create_registration_request(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_verify_registration(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_list_registrations(registration_status) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_approve_registration(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_reject_registration(uuid, uuid, text) FROM PUBLIC;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.auth_create_registration_request(text, text, text, text) TO grc_app';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.auth_verify_registration(text) TO grc_app';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.auth_list_registrations(registration_status) TO grc_app';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.auth_approve_registration(uuid, uuid) TO grc_app';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.auth_reject_registration(uuid, uuid, text) TO grc_app';
  END IF;
END $$;

-- Fail the migration if a function did not land, rather than discovering it
-- at runtime. Same guard shape as 0487.
DO $$
DECLARE v_missing text := '';
BEGIN
  IF to_regprocedure('public.auth_create_registration_request(text,text,text,text)') IS NULL
    THEN v_missing := v_missing || ' auth_create_registration_request'; END IF;
  IF to_regprocedure('public.auth_verify_registration(text)') IS NULL
    THEN v_missing := v_missing || ' auth_verify_registration'; END IF;
  IF to_regprocedure('public.auth_list_registrations(registration_status)') IS NULL
    THEN v_missing := v_missing || ' auth_list_registrations'; END IF;
  IF to_regprocedure('public.auth_approve_registration(uuid,uuid)') IS NULL
    THEN v_missing := v_missing || ' auth_approve_registration'; END IF;
  IF to_regprocedure('public.auth_reject_registration(uuid,uuid,text)') IS NULL
    THEN v_missing := v_missing || ' auth_reject_registration'; END IF;
  IF v_missing <> '' THEN
    RAISE EXCEPTION '0493: missing function(s):%', v_missing;
  END IF;
END $$;
