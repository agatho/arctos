-- =============================================================================
-- ARCTOS demo data seed 20 -- risk and control self-assessment (RCSA)
-- (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured all four RCSA tables as read by
-- the product and written by no seed:
--
--   rcsa_campaign    read by 14 API routes
--   rcsa_assignment  read by  9
--   rcsa_response, rcsa_result  read by results, trend, heatmap, discrepancies
--
-- This file reproduces what the product does rather than inventing rows:
--
--   * assignments follow api/v1/rcsa/campaigns/[id]/launch: every risk and
--     every control of the tenant that has an owner, assigned to that owner,
--     entity_type 'risk' or 'control', deadline at the end of the period;
--   * responses carry exactly the fields of the two submit schemas in
--     packages/shared/src/schemas/rcsa.ts, with their value sets;
--   * the result row follows api/v1/rcsa/campaigns/[id]/close: totals and
--     completion over all assignments, averages and trend counts over the
--     risk responses, effectiveness counts over the control responses, and a
--     discrepancy wherever a self-rating contradicts the control's latest test
--     ('effective' against 'ineffective' or the reverse).
--
-- Two campaigns:
--   H1 2026  closed, 33 of 38 answered (86.84 %), with a result row
--   H2 2026  active, 15 of 38 answered, no result yet -- open work for a tester
--
-- Ratings are derived from the tenant's own data: a risk response restates
-- the risk's residual likelihood and impact, a control response follows the
-- control's status (effective, implemented -> partially effective, designed
-- -> ineffective). One deliberate exception: the owner of the backup control
-- rates it ineffective while its latest test found it effective, so the
-- discrepancy view has the case it exists for (the close route calls it
-- 'underconfident').
--
-- The discrepancy window is the close route's own: the latest test of the
-- control, if it is at most twelve months old. The demo control tests are
-- stamped with the time they were seeded, so the window is taken from now(),
-- as the route takes it at the moment of closing. Once written, the result
-- row is never recomputed by this file.
--
-- Depends on: seed_demo_00, seed_demo_data and seed_demo_11 (risks and
-- controls with owners), seed_demo_10 (control tests).
-- Idempotent: fixed campaign ids, assignments by their unique key, responses
-- and the result guarded by "none exists yet".
-- Deterministic ids: e2000000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', true);
SELECT set_config('app.current_user_email', 'demo.risk@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Peter Zimmermann', true);

-- -----------------------------------------------------------------------------
-- Campaigns. Status values from rcsaCampaignStatusTransitions.
-- -----------------------------------------------------------------------------
INSERT INTO rcsa_campaign
  (id, org_id, name, description, period_start, period_end, frequency, status,
   target_scope, reminder_days_before, ces_weight, created_by, launched_at,
   closed_at)
VALUES
  ('e2000000-0000-4000-8000-000000000001', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'RCSA 1. Halbjahr 2026',
   'Halbjaehrliche Selbstbeurteilung aller Risiken und Kontrollen durch ihre Verantwortlichen.',
   '2026-01-01', '2026-06-30', 'semi_annual', 'closed', '{}'::jsonb, 7, 15,
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456', '2026-01-05 08:00:00+00', '2026-07-03 16:00:00+00'),
  ('e2000000-0000-4000-8000-000000000002', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'RCSA 2. Halbjahr 2026',
   'Halbjaehrliche Selbstbeurteilung aller Risiken und Kontrollen durch ihre Verantwortlichen.',
   '2026-07-01', '2026-12-31', 'semi_annual', 'active', '{}'::jsonb, 7, 15,
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456', '2026-07-06 08:00:00+00', NULL)
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Assignments, as the launch route creates them. A helper table numbers the
-- tenant's owned risks and controls once, so both campaigns use the same
-- order. Plain temporary table, dropped at both ends: the deploy entrypoint
-- runs seeds in psql autocommit, where ON COMMIT DROP would lose it at once.
-- -----------------------------------------------------------------------------
DROP TABLE IF EXISTS seed20_entity;
CREATE TEMP TABLE seed20_entity AS
SELECT 'risk'::text AS entity_type, r.id AS entity_id, r.owner_id,
       row_number() OVER (ORDER BY r.id) AS n,
       count(*) OVER () AS total,
       coalesce(r.residual_likelihood, r.inherent_likelihood, 3) AS likelihood,
       coalesce(r.residual_impact, r.inherent_impact, 3) AS impact,
       NULL::text AS control_status
FROM risk r
WHERE r.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
  AND r.deleted_at IS NULL AND r.owner_id IS NOT NULL
UNION ALL
SELECT 'control', c.id, c.owner_id,
       row_number() OVER (ORDER BY c.id),
       count(*) OVER (),
       NULL, NULL, c.status::text
FROM control c
WHERE c.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
  AND c.deleted_at IS NULL AND c.owner_id IS NOT NULL;

INSERT INTO rcsa_assignment
  (campaign_id, org_id, user_id, entity_type, entity_id, status, deadline,
   submitted_at, reminders_sent)
SELECT k.campaign_id, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', e.owner_id,
       e.entity_type, e.entity_id,
       CASE WHEN k.answered THEN 'submitted' ELSE 'pending' END,
       k.deadline,
       CASE WHEN k.answered THEN k.answered_at END,
       CASE WHEN k.answered THEN 0 ELSE 2 END
FROM seed20_entity e
CROSS JOIN LATERAL (VALUES
  -- H1: everything answered except the last three risks and last two controls
  ('e2000000-0000-4000-8000-000000000001'::uuid,
   '2026-06-30 23:59:59+00'::timestamptz,
   e.n <= e.total - CASE e.entity_type WHEN 'risk' THEN 3 ELSE 2 END,
   ('2026-05-04 09:00:00+00'::timestamptz + (e.n * interval '1 day'))),
  -- H2: the first eight risks and first seven controls answered so far
  ('e2000000-0000-4000-8000-000000000002'::uuid,
   '2026-12-31 23:59:59+00'::timestamptz,
   e.n <= CASE e.entity_type WHEN 'risk' THEN 8 ELSE 7 END,
   ('2026-09-01 09:00:00+00'::timestamptz + (e.n * interval '1 day')))
) AS k(campaign_id, deadline, answered, answered_at)
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Responses for every submitted assignment
-- -----------------------------------------------------------------------------
INSERT INTO rcsa_response
  (assignment_id, org_id, risk_still_relevant, likelihood_assessment,
   impact_assessment, risk_trend, control_effectiveness, control_operating,
   control_weaknesses, comment, confidence, responded_at)
SELECT a.id, a.org_id,
       -- risk fields (submitRiskResponseSchema)
       CASE WHEN a.entity_type = 'risk' THEN NOT (a.campaign_id = 'e2000000-0000-4000-8000-000000000001' AND e.n = 7) END,
       CASE WHEN a.entity_type = 'risk' THEN least(greatest(e.likelihood, 1), 5) END,
       CASE WHEN a.entity_type = 'risk' THEN least(greatest(e.impact, 1), 5) END,
       CASE WHEN a.entity_type = 'risk' THEN
         CASE WHEN e.n % 5 = 0 THEN 'increasing'
              WHEN e.n % 3 = 0 THEN 'decreasing'
              ELSE 'stable' END
       END,
       -- control fields (submitControlResponseSchema)
       CASE WHEN a.entity_type = 'control' THEN ce.rating END,
       CASE WHEN a.entity_type = 'control' THEN ce.rating <> 'ineffective' END,
       CASE WHEN a.entity_type = 'control' AND ce.rating = 'partially_effective'
              THEN 'Umgesetzt, aber Nachweise nicht fuer jeden Durchlauf vorhanden.'
            WHEN a.entity_type = 'control' AND ce.rating = 'ineffective'
              THEN CASE WHEN ce.deliberate
                        THEN 'Nach dem Wechsel des Verantwortlichen ist unklar, ob die Wiederherstellung noch geprobt wird.'
                        ELSE 'Konzipiert, aber noch nicht in Betrieb.' END
       END,
       CASE WHEN a.entity_type = 'risk' AND a.campaign_id = 'e2000000-0000-4000-8000-000000000001' AND e.n = 7
              THEN 'Das Risiko ist mit der Abloesung des Altsystems entfallen.'
            WHEN a.entity_type = 'risk' AND e.n % 5 = 0
              THEN 'Haeufigere Vorfaelle in der Branche; Lage beobachten.'
       END,
       CASE WHEN a.entity_type = 'risk' AND e.n % 5 = 0 THEN 3 ELSE 4 END,
       a.submitted_at
FROM rcsa_assignment a
JOIN seed20_entity e ON e.entity_type = a.entity_type AND e.entity_id = a.entity_id
CROSS JOIN LATERAL (
  SELECT
    -- the backup control: self-rated ineffective against an effective test
    (a.entity_id = 'd0000000-0000-0000-0000-000000000203') AS deliberate,
    CASE
      WHEN a.entity_id = 'd0000000-0000-0000-0000-000000000203' THEN 'ineffective'
      WHEN e.control_status = 'effective'   THEN 'effective'
      WHEN e.control_status = 'implemented' THEN 'partially_effective'
      ELSE 'ineffective'
    END AS rating
) ce
WHERE a.campaign_id IN ('e2000000-0000-4000-8000-000000000001',
                        'e2000000-0000-4000-8000-000000000002')
  AND a.status = 'submitted'
  AND NOT EXISTS (SELECT 1 FROM rcsa_response x WHERE x.assignment_id = a.id);

DROP TABLE IF EXISTS seed20_entity;

-- -----------------------------------------------------------------------------
-- The H1 result, computed the way the close route computes it
-- (rr_campaign_uniq_idx: one result per campaign)
-- -----------------------------------------------------------------------------
INSERT INTO rcsa_result
  (campaign_id, org_id, total_assignments, completed_count, completion_rate,
   avg_likelihood, avg_impact, risks_increasing, risks_stable,
   risks_decreasing, controls_effective, controls_partial,
   controls_ineffective, discrepancy_count, discrepancies, computed_at)
SELECT c.id, c.org_id, t.total, t.done,
       CASE WHEN t.total > 0 THEN round(100.0 * t.done / t.total, 2) ELSE 0 END,
       r.avg_l, r.avg_i, r.inc, r.stab, r.dec,
       k.eff, k.part, k.ineff,
       coalesce(jsonb_array_length(d.list), 0),
       coalesce(d.list, '[]'::jsonb),
       c.closed_at
FROM rcsa_campaign c
CROSS JOIN LATERAL (
  SELECT count(*) AS total, count(*) FILTER (WHERE status = 'submitted') AS done
  FROM rcsa_assignment WHERE campaign_id = c.id
) t
CROSS JOIN LATERAL (
  SELECT round(avg(x.likelihood_assessment), 2) AS avg_l,
         round(avg(x.impact_assessment), 2) AS avg_i,
         count(*) FILTER (WHERE x.risk_trend = 'increasing') AS inc,
         count(*) FILTER (WHERE x.risk_trend = 'stable') AS stab,
         count(*) FILTER (WHERE x.risk_trend = 'decreasing') AS dec
  FROM rcsa_response x
  JOIN rcsa_assignment a ON a.id = x.assignment_id
  WHERE a.campaign_id = c.id AND a.status = 'submitted' AND a.entity_type = 'risk'
) r
CROSS JOIN LATERAL (
  SELECT count(*) FILTER (WHERE x.control_effectiveness = 'effective') AS eff,
         count(*) FILTER (WHERE x.control_effectiveness = 'partially_effective') AS part,
         count(*) FILTER (WHERE x.control_effectiveness = 'ineffective') AS ineff
  FROM rcsa_response x
  JOIN rcsa_assignment a ON a.id = x.assignment_id
  WHERE a.campaign_id = c.id AND a.status = 'submitted' AND a.entity_type = 'control'
) k
CROSS JOIN LATERAL (
  SELECT jsonb_agg(jsonb_build_object(
           'entityType', 'control',
           'entityId', q.control_id,
           'rcsaRating', q.rating,
           'auditRating', q.audit,
           'type', CASE WHEN q.rating = 'effective' THEN 'overconfident'
                        ELSE 'underconfident' END)) AS list
  FROM (
    SELECT a.entity_id AS control_id, x.control_effectiveness AS rating,
           (SELECT coalesce(ct.toe_result::text, ct.tod_result::text)
              FROM control_test ct
             WHERE ct.control_id = a.entity_id AND ct.org_id = c.org_id
               AND ct.created_at >= now() - interval '12 months'
             ORDER BY ct.created_at DESC LIMIT 1) AS audit
    FROM rcsa_response x
    JOIN rcsa_assignment a ON a.id = x.assignment_id
    WHERE a.campaign_id = c.id AND a.status = 'submitted' AND a.entity_type = 'control'
  ) q
  WHERE (q.rating = 'effective' AND q.audit = 'ineffective')
     OR (q.rating = 'ineffective' AND q.audit = 'effective')
) d
WHERE c.id = 'e2000000-0000-4000-8000-000000000001'
  AND NOT EXISTS (SELECT 1 FROM rcsa_result x WHERE x.campaign_id = c.id);
