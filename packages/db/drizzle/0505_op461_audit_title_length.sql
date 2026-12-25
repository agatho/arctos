-- 0505_op461_audit_title_length.sql
--
-- Migration: 0505_op461_audit_title_length
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op461-audit-title-length
--
-- [OP-461] audit_trigger() copied the record's name/title into
-- audit_log.entity_title (varchar(500)) without limiting its length. Since
-- 2026-10-26 the NVD feed delivers CVEs whose title (the description, cut at
-- 1000 characters by cve-feed-sync) is longer than 500 characters; the
-- trigger's INSERT failed with "value too long for type character
-- varying(500)", and with it every such CVE insert: 147 failures on the test
-- server within minutes, in every tenant. Any other audited table with a
-- name or title over 500 characters failed the same way.
--
-- The body is the live one (0401's), unchanged except that entity_title and
-- action_detail (also varchar(500), set by the application through a GUC)
-- are cut to 500 characters. The hash chain is unaffected: it is computed by
-- audit_log_chain_assign() on the row as inserted.

CREATE OR REPLACE FUNCTION public.audit_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  v_changes        jsonb;
  v_action         audit_action;
  v_entity_id      uuid;
  v_entity_title   text;
  v_user_id        uuid;
  v_user_email     text;
  v_user_name      text;
  v_org_id         uuid;
  v_new            jsonb;
  v_old            jsonb;
  v_diff           jsonb := '{}'::jsonb;
  v_key            text;
  v_action_detail  text;
  v_reason         text;
  v_metadata       jsonb;
  v_confidential   boolean;
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new := to_jsonb(NEW);
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old := to_jsonb(OLD);
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_action := 'create';
  ELSIF TG_OP = 'DELETE' THEN
    v_action := 'delete';
  ELSIF TG_OP = 'UPDATE' THEN
    IF (v_new->>'deleted_at') IS NOT NULL AND (v_old->>'deleted_at') IS NULL THEN
      v_action := 'delete';
    ELSE
      v_action := 'update';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_entity_id := (v_old->>'id')::uuid;
  ELSE
    v_entity_id := (v_new->>'id')::uuid;
  END IF;

  IF TG_TABLE_NAME = 'organization' THEN
    v_org_id := v_entity_id;
  ELSIF TG_TABLE_NAME = 'user' THEN
    v_org_id := NULLIF(current_setting('app.current_org_id', true), '')::uuid;
  ELSE
    IF TG_OP = 'DELETE' THEN
      v_org_id := (v_old->>'org_id')::uuid;
    ELSE
      v_org_id := (v_new->>'org_id')::uuid;
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_changes := jsonb_build_object('new', v_new);
  ELSIF TG_OP = 'DELETE' THEN
    v_changes := jsonb_build_object('old', v_old);
  ELSE
    FOR v_key IN SELECT jsonb_object_keys(v_new) LOOP
      IF v_new->v_key IS DISTINCT FROM v_old->v_key THEN
        v_diff := v_diff || jsonb_build_object(
          v_key, jsonb_build_object('old', v_old->v_key, 'new', v_new->v_key)
        );
      END IF;
    END LOOP;
    v_changes := v_diff;
  END IF;

  -- [OP-461] audit_log.entity_title is varchar(500); a longer name or
  -- title (a CVE description is up to 1000 characters) made this INSERT,
  -- and with it the audited write, fail.
  IF TG_OP = 'DELETE' THEN
    v_entity_title := left(COALESCE(v_old->>'name', v_old->>'title', v_old->>'email'), 500);
  ELSE
    v_entity_title := left(COALESCE(v_new->>'name', v_new->>'title', v_new->>'email'), 500);
  END IF;

  v_user_id       := NULLIF(current_setting('app.current_user_id', true), '')::uuid;
  v_user_email    := NULLIF(current_setting('app.current_user_email', true), '');
  v_user_name     := NULLIF(current_setting('app.current_user_name', true), '');
  v_action_detail := left(NULLIF(current_setting('app.audit_action_detail', true), ''), 500);
  v_reason        := NULLIF(current_setting('app.audit_reason', true), '');

  IF v_reason IS NOT NULL THEN
    v_metadata := jsonb_build_object('reason', v_reason);
  ELSE
    v_metadata := NULL;
  END IF;

  -- S03-14 / HinSchG §8: whistleblowing tables get an identity-free
  -- existence record in the org-wide log. The full, confidential record
  -- lives in whistleblowing_audit_log with a hashed actor.
  v_confidential := TG_TABLE_NAME IN
    ('wb_case', 'wb_case_message', 'wb_case_evidence', 'wb_report', 'wb_case_task');

  IF v_confidential THEN
    v_changes       := jsonb_build_object('confidential', true);
    v_entity_title  := NULL;
    v_user_id       := NULL;
    v_user_email    := NULL;
    v_user_name     := NULL;
    v_metadata      := jsonb_build_object(
      'confidential_channel', 'whistleblowing',
      'detail_location',      'whistleblowing_audit_log'
    );
    v_action_detail := 'confidential_redacted';
  END IF;

  -- No chain arithmetic here: audit_log_chain_assign() owns it.
  INSERT INTO audit_log (
    org_id, user_id, user_email, user_name,
    entity_type, entity_id, entity_title,
    action, action_detail, changes, metadata
  ) VALUES (
    v_org_id, v_user_id, v_user_email, v_user_name,
    TG_TABLE_NAME, v_entity_id, v_entity_title,
    v_action, v_action_detail, v_changes, v_metadata
  );

  RETURN COALESCE(NEW, OLD);
END;
$function$;
