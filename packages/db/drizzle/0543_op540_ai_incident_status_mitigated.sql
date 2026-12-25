-- 0543_op540_ai_incident_status_mitigated.sql
--
-- Migration: 0543_op540_ai_incident_status_mitigated
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: fix/op540-ai-act-system-picker
--
-- [OP-540] One value for the AI incident status "mitigated".
--
-- The update schema of PUT /api/v1/ai-act/incidents/{id} accepts
-- detected, investigating, mitigated, resolved and closed. The detail page
-- offered "mitigating" instead of "mitigated", and the demo seed
-- (seed_demo_12_ai_act.sql) stored "contained" for incident AII-001, a value
-- of the ISMS and DORA incident vocabularies. A row with either value showed
-- an empty status field, and saving the page sent the stored value back and
-- was rejected with 422. The page and the seed now use "mitigated"; this
-- migration moves the stored rows. A second run finds nothing to change.
--
-- ai_incident has RLS; migrations run as grc, the superuser, and the context
-- is set per organisation so the audit trigger records each change in its
-- own organisation (as in 0542).

DO $op540$
DECLARE
  o RECORD;
BEGIN
  FOR o IN
    SELECT DISTINCT org_id FROM ai_incident
     WHERE status IN ('mitigating', 'contained')
  LOOP
    PERFORM set_config('app.current_org_id', o.org_id::text, true);
    UPDATE ai_incident
       SET status = 'mitigated',
           updated_at = now()
     WHERE org_id = o.org_id
       AND status IN ('mitigating', 'contained');
  END LOOP;
  PERFORM set_config('app.current_org_id', '', true);
END
$op540$;
