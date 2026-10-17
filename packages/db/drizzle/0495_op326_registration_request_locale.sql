-- 0495_op326_registration_request_locale.sql
--
-- Migration: 0495_op326_registration_request_locale
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op326-registration-locale-column
--
-- [OP-326] The language of a registration, recorded where it can still be
-- read when the person who knows it is no longer the one making the request.
--
-- WHY A COLUMN AND NOT THE COOKIE
--
-- Four call sites passed a hardcoded `locale: "en"`. Two of them --
-- `/auth/register` and `/auth/verify-email` -- were fixed by reading the
-- requester's own locale, because there the requester IS the recipient. The
-- other two are not: `registrations/[id]/approve` and `.../resend` are acted
-- on by a REVIEWER, and the reviewer's browser is not the applicant's
-- language. Using the cookie there would rebuild OP-224 -- "the text is
-- fixed when it is written, the recipient is only known when it is read".
--
-- So the language has to be written down at the one moment it is known: when
-- the request is created. That is this column.
--
-- WHY A FORMAT CHECK AND NOT A VALUE LIST
--
-- The register proposed `varchar(2) NOT NULL DEFAULT 'de'` with
-- `CHECK (locale IN ('de','en'))`. Both halves are changed deliberately:
--
--   * the default is `'en'`, decided by the owner on 2026-10-15, closing the
--     product question this entry left open: the audience is European and not
--     German-speaking, so English is the answer when nothing is known about
--     the reader. `DEFAULT_LOCALE` in `packages/shared/src/locales.ts` is the
--     same decision for the page and the mail (OP-341);
--   * a closed VALUE list would be one migration per language. ARCTOS is
--     meant to be able to speak nearly any of them, so the constraint checks
--     the SHAPE of a language tag instead. `varchar(5)` holds `de` and
--     `de-AT`; anything longer is not a base language with a region.
--
-- A tag the platform ships no catalogue for is not a database error either:
-- `packages/mail/src/dispatch.ts` resolves it and `renderMessage` falls back
-- to the default. The database's job here is to refuse nonsense, not to hold
-- an opinion about which languages exist.
--
-- WHY THE RLS GUARD DOES NOT FIRE
--
-- `registration_request` carries an `org_id` (set when approval creates the
-- organisation), so the permanent guard from 0477 wakes up on ANY `ALTER
-- TABLE` against it and checks at COMMIT that RLS is enabled, forced and
-- carries at least one policy (OP-321). All three hold:
-- `docs/security/rls-coverage-report.md` records the table as
-- `✅ / ✅ / 1 policy`. 0493's header says "No policy, deliberately" -- the
-- guard added `registration_request_org_isolation` at CREATE TABLE time
-- regardless, which changes nothing about the posture that actually protects
-- the table (`REVOKE ALL ... FROM grc_app`, reachable only through the
-- SECURITY DEFINER functions below). So the ALTER settles instead of being
-- repaired, and no exemption via `arctos.rls_guard_allow_unprotected` is
-- needed.
--
-- WHY THREE FUNCTIONS ARE DROPPED AND RECREATED
--
-- `auth_list_registrations` and `auth_approve_registration` change their
-- RETURNS TABLE, which `CREATE OR REPLACE` cannot do. `DROP` loses the grants
-- from 0493, so they are re-issued below -- all three of them, because a
-- missing GRANT EXECUTE here does not fail loudly: it fails the first time
-- somebody registers.
--
-- `auth_create_registration_request` gains a parameter, which creates a
-- SECOND function rather than replacing the first. The four-argument version
-- is dropped: leaving it would let a caller create a request whose locale is
-- nobody's choice, which is the defect this migration exists to close.

-- ── 1. The column ─────────────────────────────────────────────────────────
ALTER TABLE registration_request
  ADD COLUMN locale varchar(5) NOT NULL DEFAULT 'en';

ALTER TABLE registration_request
  ADD CONSTRAINT registration_request_locale_shape
  CHECK (locale ~ '^[a-z]{2}(-[A-Za-z]{2,3})?$');

COMMENT ON COLUMN registration_request.locale IS
  '[OP-326] The language the applicant used, so approve and resend can write to them in it rather than in the reviewer''s language. A BCP-47 base tag, optionally with a region. The default en is DEFAULT_LOCALE.';

-- ── 2. Create: take the locale and keep it ────────────────────────────────
CREATE OR REPLACE FUNCTION public.auth_create_registration_request(
  p_email     text,
  p_full_name text,
  p_company   text,
  p_note      text,
  p_locale    text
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

  INSERT INTO registration_request (email, full_name, company, note, locale)
  VALUES (
    left(v_email, 255),
    left(btrim(p_full_name), 200),
    left(btrim(p_company), 200),
    left(nullif(btrim(coalesce(p_note, '')), ''), 2000),
    -- [OP-326] The language the applicant filled the form in, kept so that
    -- approve and resend can write to them in it. An empty or absent value
    -- becomes the platform default rather than an error: a request must not
    -- fail to exist because a locale did not arrive.
    coalesce(nullif(btrim(coalesce(p_locale, '')), ''), 'en')
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_id;

  -- NULL when the partial unique index refused: a request is already open.
  RETURN v_id;
END $$;

DROP FUNCTION IF EXISTS public.auth_create_registration_request(text, text, text, text);

REVOKE ALL ON FUNCTION
  public.auth_create_registration_request(text, text, text, text, text)
  FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.auth_create_registration_request(text, text, text, text, text) TO grc_app';
  END IF;
END $do$;

-- ── 3. List: hand the locale out again ────────────────────────────────────
DROP FUNCTION IF EXISTS public.auth_list_registrations(registration_status);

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
  locale        varchar(5),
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
  SELECT r.id, r.status, r.email, r.full_name, r.company, r.note, r.locale,
         r.org_id, r.user_id, r.decided_at, r.reject_reason, r.created_at
    FROM registration_request r
   WHERE p_status IS NULL OR r.status = p_status
   ORDER BY r.created_at DESC
   LIMIT 500;
$$;

REVOKE ALL ON FUNCTION public.auth_list_registrations(registration_status) FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.auth_list_registrations(registration_status) TO grc_app';
  END IF;
END $do$;

-- ── 4. Approve: return the locale with the account it just created ────────
DROP FUNCTION IF EXISTS public.auth_approve_registration(uuid, uuid);

CREATE OR REPLACE FUNCTION public.auth_approve_registration(
  p_request_id uuid,
  p_decided_by uuid
)
RETURNS TABLE (user_id uuid, org_id uuid, email text, full_name text,
               locale text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_email    text;
  v_name     text;
  v_company  text;
  v_locale   text;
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
  RETURNING r.email, r.full_name, r.company, r.locale
       INTO v_email, v_name, v_company, v_locale;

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

  RETURN QUERY SELECT v_user_id, v_org_id, v_email, v_name, v_locale;
END $$;

REVOKE ALL ON FUNCTION public.auth_approve_registration(uuid, uuid) FROM PUBLIC;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.auth_approve_registration(uuid, uuid) TO grc_app';
  END IF;
END $do$;

-- ── 5. The mail queue stops collapsing every tag to German ────────────────
--
-- Same signature, so CREATE OR REPLACE keeps the grants from 0487.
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
    'account_password_reset', 'account_pending_approval',
    'account_registration_approved'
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
     -- [OP-341] Was `CASE WHEN p_locale = 'en' THEN 'en' ELSE 'de' END`,
     -- which sent every tag that was not exactly 'en' in German -- 'de-AT'
     -- correctly and by accident, 'en-GB' and everything else wrongly. The
     -- tag is stored as given; `packages/mail/src/dispatch.ts` resolves it,
     -- and `renderMessage` is the one place that says what it does with a tag
     -- it has no template for. An empty value becomes the platform default.
     coalesce(nullif(btrim(coalesce(p_locale, '')), ''), 'en'),
     20,            -- interactive: priority.ts names verification, reset, invitation
     'queued', p_idempotency_key)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;
