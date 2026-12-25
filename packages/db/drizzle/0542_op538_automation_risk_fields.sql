-- 0542_op538_automation_risk_fields.sql
--
-- Migration: 0542_op538_automation_risk_fields
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: fix/op536-esg-materiality-emission-factors
--
-- [OP-538] Automation rules on risks name the columns risk really has.
--
-- The condition builder offered `residual_score`, `inherent_score` and
-- `category` for risks (packages/automation/src/entity-fields.ts), and the
-- built-in template "Risiko über Risikoappetit" (0040) watches
-- `residual_score` and prints `{entity.residual_score}`. risk has none of
-- them: the scores are risk_score_residual and risk_score_inherent
-- (compute_risk_scores(), 0006), the category is risk_category. A rule on
-- them never matched, so the template could never fire.
--
-- The field list is corrected in code. This migration rewrites the stored
-- rules and templates whose trigger is a risk: in trigger_config,
-- conditions and actions, the whole words residual_score, inherent_score
-- and the field "category" / placeholder {entity.category}. A second run
-- finds nothing to replace. Rules of other entity types are not touched.
--
-- automation_rule has RLS; migrations run as grc, the superuser, and the
-- context is set per organisation so the audit trigger records each change
-- in its own organisation (as in 0496).

CREATE OR REPLACE FUNCTION pg_temp.op538_risk_fields(j jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(
           regexp_replace(
             regexp_replace(
               regexp_replace(j::text, '\mresidual_score\M', 'risk_score_residual', 'g'),
               '\minherent_score\M', 'risk_score_inherent', 'g'),
             '"field": "category"', '"field": "risk_category"', 'g'),
           '\{entity\.category\}', '{entity.risk_category}', 'g')::jsonb
$$;

UPDATE automation_rule_template
   SET trigger_config = pg_temp.op538_risk_fields(trigger_config),
       conditions = pg_temp.op538_risk_fields(conditions),
       actions = pg_temp.op538_risk_fields(actions)
 WHERE trigger_config->>'entityType' = 'risk'
   AND (trigger_config IS DISTINCT FROM pg_temp.op538_risk_fields(trigger_config)
        OR conditions IS DISTINCT FROM pg_temp.op538_risk_fields(conditions)
        OR actions IS DISTINCT FROM pg_temp.op538_risk_fields(actions));

DO $op538$
DECLARE
  o RECORD;
BEGIN
  FOR o IN
    SELECT DISTINCT org_id FROM automation_rule
     WHERE trigger_config->>'entityType' = 'risk'
  LOOP
    PERFORM set_config('app.current_org_id', o.org_id::text, true);
    UPDATE automation_rule
       SET trigger_config = pg_temp.op538_risk_fields(trigger_config),
           conditions = pg_temp.op538_risk_fields(conditions),
           actions = pg_temp.op538_risk_fields(actions),
           updated_at = now()
     WHERE org_id = o.org_id
       AND trigger_config->>'entityType' = 'risk'
       AND (trigger_config IS DISTINCT FROM pg_temp.op538_risk_fields(trigger_config)
            OR conditions IS DISTINCT FROM pg_temp.op538_risk_fields(conditions)
            OR actions IS DISTINCT FROM pg_temp.op538_risk_fields(actions));
  END LOOP;
  PERFORM set_config('app.current_org_id', '', true);
END
$op538$;
