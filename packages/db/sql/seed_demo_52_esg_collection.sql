-- =============================================================================
-- ARCTOS demo data seed 52 -- ESG data collection campaign (OP-317, OP-384)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   esg_collection_campaign     data collection campaigns
--   esg_collection_assignment   one metric value requested from one person
--
-- Rows as the collection routes write them:
--
--   * One active campaign for the reporting year 2026, deadline in February
--     2027, as POST /esg/collection/campaigns creates it (active at once).
--   * Four assignments on demo metrics of seed_demo_19: the metric's
--     responsible person submits, a second persona reviews; never the same
--     person, as the route requires.
--   * Statuses as the submit and review routes leave them: one submitted
--     value waiting for review, one returned with a reason, two still open.
--     None is approved yet: an approval writes a 2026 measurement, and the
--     year is not over.
--   * previous_period_value is the metric's 2025 measurement.
--
-- Depends on: seed_demo_00 (personas), seed_demo_19 (ESRS metrics and
-- measurements).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e5200000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', true);
SELECT set_config('app.current_user_email', 'demo.qm@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Andrea Fischer', true);

INSERT INTO esg_collection_campaign (id, org_id, title, reporting_period_start,
                                     reporting_period_end, deadline, status,
                                     created_by, created_at)
VALUES ('e5200000-0000-4000-8000-000000000101', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
        'Umweltkennzahlen Berichtsjahr 2026', '2026-01-01', '2026-12-31', '2027-02-15',
        'active', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', '2026-10-01 08:00:00+00')
ON CONFLICT (id) DO NOTHING;

INSERT INTO esg_collection_assignment (id, campaign_id, org_id, metric_id, assignee_id,
                                       reviewer_id, status, submitted_value, submitted_unit,
                                       submitted_evidence, submitted_notes, submitted_at,
                                       reviewed_at, rejection_reason, previous_period_value)
SELECT v.id::uuid, c.id, c.org_id, m.id, v.assignee::uuid, v.reviewer::uuid, v.status,
       v.value, CASE WHEN v.value IS NULL THEN NULL ELSE m.unit END, v.evidence, v.notes,
       v.submitted_at::timestamptz, v.reviewed_at::timestamptz, v.reason,
       (SELECT em.value FROM esg_measurement em
         WHERE em.metric_id = m.id AND em.period_start = '2025-01-01'
         ORDER BY em.recorded_at DESC LIMIT 1)
FROM (VALUES
  -- Total energy consumption: submitted, waiting for the review.
  ('e5200000-0000-4000-8000-000000000201', 'e1900000-0000-4000-8000-000000000105',
   'a7b8c9d0-e1f2-3456-0123-789abcdef012', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   'submitted', 9480.0::numeric, 'Zaehlerstaende Januar bis September, Oktober bis Dezember hochgerechnet',
   'Hochrechnung; Jahreswert wird im Februar ersetzt.', '2026-10-14 15:30:00+00', NULL::text, NULL::text),
  -- Waste: returned by the reviewer.
  ('e5200000-0000-4000-8000-000000000202', 'e1900000-0000-4000-8000-000000000108',
   'a7b8c9d0-e1f2-3456-0123-789abcdef012', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   'rejected', 212.0, 'Entsorgernachweise Q1 bis Q3', NULL, '2026-10-09 10:00:00+00',
   '2026-10-12 09:15:00+00', 'Gefaehrliche Abfaelle fehlen; bitte den Nachweis des Sonderabfallentsorgers ergaenzen.'),
  -- Water consumption: open.
  ('e5200000-0000-4000-8000-000000000203', 'e1900000-0000-4000-8000-000000000107',
   'a7b8c9d0-e1f2-3456-0123-789abcdef012', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   'pending', NULL, NULL, NULL, NULL, NULL, NULL),
  -- Headcount: open, other way round.
  ('e5200000-0000-4000-8000-000000000204', 'e1900000-0000-4000-8000-000000000109',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'a7b8c9d0-e1f2-3456-0123-789abcdef012',
   'pending', NULL, NULL, NULL, NULL, NULL, NULL)
) AS v(id, metric_id, assignee, reviewer, status, value, evidence, notes, submitted_at,
       reviewed_at, reason)
JOIN esg_collection_campaign c ON c.id = 'e5200000-0000-4000-8000-000000000101'
JOIN esrs_metric m ON m.id = v.metric_id::uuid
ON CONFLICT (id) DO NOTHING;
