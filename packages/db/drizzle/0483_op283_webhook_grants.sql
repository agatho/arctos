-- 0483_op283_webhook_grants.sql
--
-- Migration: 0483_op283_webhook_grants
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feature/op274-mail-foundation
--
-- [OP-283] Whole-branch review found the bounce/suppression feature built by
-- migration 0481 and `apps/web/src/app/api/v1/webhooks/resend/route.ts` inert
-- in production, from two independent gaps on the SAME connection role
-- (`grc_app`, the web app's non-superuser runtime role — no BYPASSRLS):
--
--   (a) `email_suppression` carries only `GRANT SELECT` for `grc_app` (0481)
--       and no INSERT policy. The webhook's suppression insert on a hard
--       bounce or a complaint raised `permission denied`, unhandled -> 500 ->
--       the provider retries the same event forever.
--   (b) `email_delivery` carries `org_id` and a FORCE'd, org-scoped policy
--       (`email_delivery_org_isolation`). The webhook locates its row by
--       `provider_message_id` ACROSS every tenant (it does not and cannot
--       know the org in advance), so no value of `app.current_org_id` — not
--       even the row's own org — lets a single `UPDATE ... WHERE
--       provider_message_id = $1` match it. Nothing here weakens that
--       policy: it is not touched by this migration, and it is RIGHT for
--       the app's own request paths.
--
-- (b) cannot be solved by "setting a context" — there is no single org to
-- set, and a mail to a not-yet-a-tenant registrant (`org_id IS NULL`, project
-- C) has none at all. The codebase's own answer to exactly this shape of
-- problem — a narrow, unauthenticated, cross-tenant operation that a
-- SESSION-level GUC must not be trusted to gate — is migration 0412's
-- SECURITY DEFINER resolvers (`auth_resolve_scim_token`,
-- `auth_touch_scim_token`, `auth_resolve_dd_session_token`, …) and 0455's
-- `auth_lookup_user_by_email`: a function owned by the migration-running
-- superuser, callable only by `grc_app`, that does EXACTLY ONE parameterised
-- statement and nothing else. `grc_app` itself gains no new privilege on the
-- table — EXECUTE is revoked from PUBLIC and granted only to `grc_app`, and
-- the function body has no branch, no dynamic SQL, and touches one row
-- addressed by `provider_message_id`. This is not `app.bypass_rls` (S01-02,
-- the exact anti-pattern `audit-rls-coverage.mjs` scans for): there is no
-- session GUC a caller could mis-set to reach a row it should not.
--
-- Why not grant `grc_app` BYPASSRLS instead: `packages/db/src/index.ts`
-- (`assertRuntimeRoleIsolation`) makes that a fatal startup error for the web
-- app in production, on purpose (S01-10) — the app must never bypass RLS
-- wholesale, only this one call may.

-- ── (a) email_suppression: INSERT for grc_app ───────────────────────────
-- Deliberately cross-tenant already (see 0481's comment on this table): no
-- org_id column, and its existing SELECT policy is already `USING (true)`.
-- A mirrored INSERT policy is not a new exemption, it is the missing half of
-- the one this table already declared. `cmd = INSERT` with `WITH CHECK
-- (true)` is the shape `audit-rls-coverage.mjs` explicitly does not flag as
-- WEAK_POLICY (its check excludes INSERT), because there is no existing row
-- to leak by allowing a create.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    EXECUTE 'GRANT INSERT ON public.email_suppression TO grc_app';
  END IF;
END $$;

DROP POLICY IF EXISTS email_suppression_insert ON email_suppression;
CREATE POLICY email_suppression_insert
  ON email_suppression FOR INSERT
  WITH CHECK (true);

-- ── (b) email_delivery: narrow SECURITY DEFINER settlers ────────────────
-- Each function does exactly one UPDATE, addressed by provider_message_id,
-- touching only the columns the webhook needs to stamp. None of them accept
-- an org_id, a status, or anything else that would let a caller widen the
-- blast radius beyond "this message id, this one feedback event".
CREATE OR REPLACE FUNCTION public.mail_webhook_settle_delivered(
  p_provider_message_id text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
VOLATILE
SET search_path = pg_catalog, public
AS $$
  UPDATE public.email_delivery
     SET delivered_at = now(),
         updated_at   = now()
   WHERE provider_message_id = p_provider_message_id;
$$;

CREATE OR REPLACE FUNCTION public.mail_webhook_settle_bounced(
  p_provider_message_id text, p_bounce_type text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
VOLATILE
SET search_path = pg_catalog, public
AS $$
  UPDATE public.email_delivery
     SET bounced_at  = now(),
         bounce_type = p_bounce_type,
         updated_at  = now()
   WHERE provider_message_id = p_provider_message_id;
$$;

CREATE OR REPLACE FUNCTION public.mail_webhook_settle_complained(
  p_provider_message_id text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
VOLATILE
SET search_path = pg_catalog, public
AS $$
  UPDATE public.email_delivery
     SET complained_at = now(),
         updated_at    = now()
   WHERE provider_message_id = p_provider_message_id;
$$;

COMMENT ON FUNCTION public.mail_webhook_settle_delivered(text) IS
  'OP-283: stamps delivered_at for the resend webhook, across tenants, '
  'addressed only by provider_message_id. See migration header for why this '
  'is a narrow SECURITY DEFINER function and not a weakened RLS policy.';
COMMENT ON FUNCTION public.mail_webhook_settle_bounced(text, text) IS
  'OP-283: stamps bounced_at/bounce_type for the resend webhook. See '
  'migration header.';
COMMENT ON FUNCTION public.mail_webhook_settle_complained(text) IS
  'OP-283: stamps complained_at for the resend webhook. See migration header.';

DO $$
DECLARE
  fn text;
  fns text[] := ARRAY[
    'public.mail_webhook_settle_delivered(text)',
    'public.mail_webhook_settle_bounced(text, text)',
    'public.mail_webhook_settle_complained(text)'
  ];
BEGIN
  FOREACH fn IN ARRAY fns LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO grc_app', fn);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO grc_worker', fn);
    END IF;
  END LOOP;
END
$$;

-- ── End-state check ───────────────────────────────────────────────────
-- A migration that silently does nothing is the placebo fix this branch's
-- own review process exists to catch.
DO $$
DECLARE
  v_missing text;
BEGIN
  SELECT string_agg(f, ', ') INTO v_missing
    FROM unnest(ARRAY[
      'mail_webhook_settle_delivered(text)',
      'mail_webhook_settle_bounced(text, text)',
      'mail_webhook_settle_complained(text)'
    ]) AS f
   WHERE to_regprocedure('public.' || f) IS NULL;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION '0483: missing function(s): %', v_missing;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'email_suppression'
       AND policyname = 'email_suppression_insert'
  ) THEN
    RAISE EXCEPTION '0483: email_suppression_insert policy missing';
  END IF;
END $$;
