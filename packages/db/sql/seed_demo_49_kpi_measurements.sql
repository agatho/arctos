-- =============================================================================
-- ARCTOS demo data seed 49 -- process KPI measurements (OP-317, OP-373)
--
-- scripts/audit-demo-coverage.mjs measured this as read by the product and
-- written by no seed once POST /api/v1/bpm/kpis/measurements existed:
--
--   process_kpi_measurement   measured values of the process KPIs
--
-- Rows as that route writes them:
--
--   * One row per measurement period of the four KPIs seeded by
--     seed_demo_40 (three recent periods each, by the KPI's period).
--   * status computed from the definition's thresholds exactly as
--     computeKpiStatus does: lower is better for cycle_time, error_rate and
--     cost, higher is better otherwise.
--   * target_value copied from the definition, measured_by = the KPI owner.
--
-- Depends on: seed_demo_40 (process KPI definitions).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e4900000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

INSERT INTO process_kpi_measurement (id, kpi_definition_id, org_id, period_start, period_end,
                                     actual_value, target_value, status, data_source_detail,
                                     measured_by, measured_at)
SELECT v.id::uuid, d.id, d.org_id, v.p_start::date, v.p_end::date, v.actual, d.target_value,
       CASE WHEN d.metric_type IN ('cycle_time', 'error_rate', 'cost') THEN
              CASE WHEN v.actual <= d.threshold_green THEN 'green'
                   WHEN v.actual <= d.threshold_yellow THEN 'yellow'
                   ELSE 'red' END
            ELSE
              CASE WHEN v.actual >= d.threshold_green THEN 'green'
                   WHEN v.actual >= d.threshold_yellow THEN 'yellow'
                   ELSE 'red' END
       END,
       v.detail, d.owner_id, v.p_end::timestamptz + interval '2 days 9 hours'
FROM (VALUES
  -- Time to containment (severity 1), hours, monthly
  ('e4900000-0000-4000-8000-000000000101', 'e4000000-0000-4000-8000-000000000301',
   '2026-07-01', '2026-07-31', 3.5, 'Zwei Severity-1-Vorfaelle, Mittelwert aus dem Vorfallregister.'),
  ('e4900000-0000-4000-8000-000000000102', 'e4000000-0000-4000-8000-000000000301',
   '2026-08-01', '2026-08-31', 6.0, 'Ein Vorfall, Eindaemmung durch Wochenende verzoegert.'),
  ('e4900000-0000-4000-8000-000000000103', 'e4000000-0000-4000-8000-000000000301',
   '2026-09-01', '2026-09-30', 9.5, 'Ransomware-Uebung als Echtfall gewertet; Rufbereitschaft nicht erreichbar.'),
  -- Timely early warnings under NIS2, percent, quarterly
  ('e4900000-0000-4000-8000-000000000201', 'e4000000-0000-4000-8000-000000000302',
   '2026-01-01', '2026-03-31', 100, NULL),
  ('e4900000-0000-4000-8000-000000000202', 'e4000000-0000-4000-8000-000000000302',
   '2026-04-01', '2026-06-30', 100, NULL),
  ('e4900000-0000-4000-8000-000000000203', 'e4000000-0000-4000-8000-000000000302',
   '2026-07-01', '2026-09-30', 92, 'Eine von zwoelf Fruehwarnungen nach 26 Stunden.'),
  -- Share of failed changes, percent, monthly
  ('e4900000-0000-4000-8000-000000000301', 'e4000000-0000-4000-8000-000000000303',
   '2026-07-01', '2026-07-31', 4.2, NULL),
  ('e4900000-0000-4000-8000-000000000302', 'e4000000-0000-4000-8000-000000000303',
   '2026-08-01', '2026-08-31', 7.8, 'Zwei Rollbacks nach dem Datenbank-Upgrade.'),
  ('e4900000-0000-4000-8000-000000000303', 'e4000000-0000-4000-8000-000000000303',
   '2026-09-01', '2026-09-30', 3.1, NULL),
  -- Lead time from order to delivery, days, weekly
  ('e4900000-0000-4000-8000-000000000401', 'e4000000-0000-4000-8000-000000000304',
   '2026-09-28', '2026-10-04', 1.8, NULL),
  ('e4900000-0000-4000-8000-000000000402', 'e4000000-0000-4000-8000-000000000304',
   '2026-10-05', '2026-10-11', 2.6, 'Lieferengpass bei einem Verpackungslieferanten.'),
  ('e4900000-0000-4000-8000-000000000403', 'e4000000-0000-4000-8000-000000000304',
   '2026-10-12', '2026-10-18', 1.9, NULL)
) AS v(id, kpi_id, p_start, p_end, actual, detail)
JOIN process_kpi_definition d ON d.id = v.kpi_id::uuid
                             AND d.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;
