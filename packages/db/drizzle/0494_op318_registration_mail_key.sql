-- 0494_op318_registration_mail_key.sql
--
-- Migration: 0494_op318_registration_mail_key
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feature/self-registration
--
-- [OP-318] auth_enqueue_account_mail allowlists the template keys it will
-- queue, and 0487 named four. Project B deliberately included
-- account_verify_email and account_pending_approval for this project, so only
-- the approval mail is new: it carries the password_set link and therefore
-- cannot reuse account_password_reset, whose copy says "reset" about an
-- account that has never had a password.
--
-- The whole function is replaced rather than patched, because the allowlist is
-- a literal inside it. Everything else is copied verbatim from 0487. CREATE OR
-- REPLACE keeps the existing grants and comment.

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
     CASE WHEN p_locale = 'en' THEN 'en' ELSE 'de' END,
     20,            -- interactive: priority.ts names verification, reset, invitation
     'queued', p_idempotency_key)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;
