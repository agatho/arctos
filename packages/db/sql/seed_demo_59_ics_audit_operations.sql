-- =============================================================================
-- ARCTOS demo data seed 59 -- control operations and audit follow-up (OP-472)
--
-- Seven pages read tables no seed wrote, so a tester saw empty masks:
--
--   ccm_connector, ccm_evidence        CCM dashboard (one connector, a month
--                                      of daily results for two controls)
--   evidence_request                   evidence requests (overdue, submitted,
--                                      accepted)
--   control_monitoring_rule, _result   control monitoring (three rules with
--                                      their recent checks)
--   audit_sample                       audit sampling (one concluded, one
--                                      drawn and in testing)
--   exception_report                   exception reports (open and resolved)
--   root_cause_analysis                root cause analyses of two findings
--
-- Depends on: seed_demo_00_platform (organisation, users), seed_demo_data
-- (controls 0201-0204), seed_demo_03_audit (audit 0630, findings 0670/0671).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING. Timestamps are relative to
-- the time the seed runs, so the dashboards look current on a fresh install.
-- =============================================================================

BEGIN;

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- ─── CCM connector and evidence ──────────────────────────────────────────────

INSERT INTO ccm_connector (id, org_id, name, connector_type, config,
  target_control_ids, schedule, evaluation_rules, is_active, last_run_at,
  last_run_status, created_by)
VALUES (
  'd0000000-0000-0000-0000-000000472001',
  'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  'Directory: privileged accounts and MFA',
  'azure_ad',
  '{"tenant": "demo", "scope": "privileged-accounts"}',
  '["d0000000-0000-0000-0000-000000000202", "d0000000-0000-0000-0000-000000000204"]',
  'daily',
  '[{"field": "mfa_coverage_pct", "operator": "gte", "expectedValue": 98}]',
  true,
  now() - interval '3 hours',
  'success',
  '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
) ON CONFLICT (id) DO NOTHING;

-- Thirty daily results per control: access control drifts downwards (MFA
-- coverage of privileged accounts erodes), vulnerability management is
-- stable and passing.
INSERT INTO ccm_evidence (id, connector_id, org_id, control_id, collected_at,
  raw_data, evaluation_result, evaluation_detail, score)
SELECT
  ('d0000000-0000-0000-0000-0000004721' || lpad(to_hex(d), 2, '0'))::uuid,
  'd0000000-0000-0000-0000-000000472001',
  'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  'd0000000-0000-0000-0000-000000000202',
  now() - make_interval(days => d, hours => 3),
  jsonb_build_object('mfa_coverage_pct', 99 - (29 - d) / 3),
  CASE WHEN 99 - (29 - d) / 3 >= 98 THEN 'pass'
       WHEN 99 - (29 - d) / 3 >= 95 THEN 'degraded'
       ELSE 'fail' END,
  'MFA coverage of privileged accounts',
  99 - (29 - d) / 3
FROM generate_series(0, 29) AS d
ON CONFLICT (id) DO NOTHING;

INSERT INTO ccm_evidence (id, connector_id, org_id, control_id, collected_at,
  raw_data, evaluation_result, evaluation_detail, score)
SELECT
  ('d0000000-0000-0000-0000-0000004722' || lpad(to_hex(d), 2, '0'))::uuid,
  'd0000000-0000-0000-0000-000000472001',
  'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  'd0000000-0000-0000-0000-000000000204',
  now() - make_interval(days => d, hours => 3),
  jsonb_build_object('critical_open_over_sla', 0),
  'pass',
  'No critical vulnerability open beyond its SLA',
  96 + (d % 3)
FROM generate_series(0, 29) AS d
ON CONFLICT (id) DO NOTHING;

-- ─── Evidence requests ───────────────────────────────────────────────────────

INSERT INTO evidence_request (id, org_id, control_id, audit_id, title,
  description, requested_from, requested_by, due_date, priority, status,
  response_note, responded_at, created_at)
VALUES
  ('d0000000-0000-0000-0000-000000472101',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000202',
   'd0000000-0000-0000-0000-000000000630',
   'Recertification of privileged accounts, Q3',
   'Export of the completed recertification campaign with the approvers of every privileged account.',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234',
   current_date - 5, 'high', 'open', NULL, NULL, now() - interval '20 days'),
  ('d0000000-0000-0000-0000-000000472102',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000203',
   NULL,
   'Restore test of the ERP database',
   'Protocol of the last restore test including the measured recovery time.',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0',
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234',
   current_date + 10, 'medium', 'submitted',
   'Restore protocol of last month attached; recovery took 3.5 hours.',
   now() - interval '2 days', now() - interval '9 days'),
  ('d0000000-0000-0000-0000-000000472103',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000201',
   NULL,
   'Approval of the information security policy',
   'Signed management approval of policy version 3.2.',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234',
   current_date - 30, 'low', 'accepted',
   'Signed approval from the January management meeting.',
   now() - interval '35 days', now() - interval '40 days')
ON CONFLICT (id) DO NOTHING;

-- ─── Control monitoring ──────────────────────────────────────────────────────

INSERT INTO control_monitoring_rule (id, org_id, control_id, name, description,
  rule_type, configuration, check_frequency, is_active, last_checked_at,
  last_result, consecutive_failures, alert_threshold, created_by)
VALUES
  ('d0000000-0000-0000-0000-000000472201',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000202',
   'MFA coverage of privileged accounts',
   'The latest CCM score must reach 98.',
   'threshold',
   '{"metric": "ccm_score_latest", "operator": "gte", "value": 98, "warningValue": 99, "windowDays": 90}',
   'daily', true, now() - interval '2 hours', 'critical', 4, 3,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('d0000000-0000-0000-0000-000000472202',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000201',
   'Policy control tested within a year',
   'A completed control test must not be older than 365 days.',
   'time_since',
   '{"event": "control_test", "maxDays": 365, "warningDays": 300}',
   'weekly', true, now() - interval '1 day', 'ok', 0, 3,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('d0000000-0000-0000-0000-000000472203',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000204',
   'Vulnerability checks passing',
   'At least 95 percent of the CCM checks of the last 30 days pass.',
   'ratio',
   '{"windowDays": 30, "minRatio": 95}',
   'daily', false, now() - interval '6 days', 'ok', 0, 3,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT (id) DO NOTHING;

INSERT INTO control_monitoring_result (id, rule_id, org_id, result, value,
  expected_value, deviation, details, checked_at)
SELECT
  ('d0000000-0000-0000-0000-0000004723' || lpad(to_hex(d), 2, '0'))::uuid,
  'd0000000-0000-0000-0000-000000472201',
  'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  CASE WHEN d < 4 THEN 'critical' WHEN d < 6 THEN 'warning' ELSE 'ok' END,
  CASE WHEN d < 4 THEN 90 WHEN d < 6 THEN 98 ELSE 99 END,
  98,
  CASE WHEN d < 4 THEN -8 WHEN d < 6 THEN 0 ELSE 1 END,
  '{"metric": "ccm_score_latest", "operator": "gte"}',
  now() - make_interval(days => d, hours => 2)
FROM generate_series(0, 9) AS d
ON CONFLICT (id) DO NOTHING;

INSERT INTO control_monitoring_result (id, rule_id, org_id, result, value,
  expected_value, deviation, details, checked_at)
VALUES
  ('d0000000-0000-0000-0000-000000472310',
   'd0000000-0000-0000-0000-000000472202',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'ok', 120, 365, -245, '{"event": "control_test"}', now() - interval '1 day')
ON CONFLICT (id) DO NOTHING;

-- ─── Audit samples ───────────────────────────────────────────────────────────

-- Concluded: 59 purchase orders, no exception, upper deviation limit 4.95 %.
INSERT INTO audit_sample (id, org_id, control_id, audit_id, sample_method,
  population_size, sample_size, confidence_level, tolerable_error,
  sample_items, results, exceptions_found, status, sampled_at, sampled_by,
  reviewed_by, reviewed_at, created_by)
SELECT
  'd0000000-0000-0000-0000-000000472401',
  'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  'd0000000-0000-0000-0000-000000000202',
  'd0000000-0000-0000-0000-000000000630',
  'systematic', 1180, 59, 95.0, 5.0,
  (SELECT jsonb_agg(jsonb_build_object('position', 1 + p * 20,
                                       'ref', 'USR-' || (1 + p * 20)))
     FROM generate_series(0, 58) AS p),
  jsonb_build_object(
    'expectedDeviationRate', 0,
    'selection', jsonb_build_object('seed', 'demo-fy2026-access', 'algorithm',
      'cyrb128-sfc32-v1', 'method', 'systematic', 'drawnAt', now() - interval '25 days'),
    'evaluation', jsonb_build_object('deviations', 0, 'sampleDeviationRate', 0,
      'upperDeviationLimit', 4.95, 'tolerableDeviationRate', 5,
      'supportsReliance', true, 'statistical', true)),
  0, 'completed',
  now() - interval '25 days', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234',
  'c9d0e1f2-a3b4-5678-2345-9abcdef01234', now() - interval '18 days',
  'c9d0e1f2-a3b4-5678-2345-9abcdef01234'
ON CONFLICT (id) DO NOTHING;

-- Planned for the backup control; the auditor draws it on the page.
INSERT INTO audit_sample (id, org_id, control_id, sample_method,
  population_size, sample_size, confidence_level, tolerable_error,
  sample_items, results, exceptions_found, status, created_by)
VALUES (
  'd0000000-0000-0000-0000-000000472402',
  'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  'd0000000-0000-0000-0000-000000000203',
  'random', 365, 93, 95.0, 5.0,
  '[]', '{"expectedDeviationRate": 1}', 0, 'planned',
  'c9d0e1f2-a3b4-5678-2345-9abcdef01234'
) ON CONFLICT (id) DO NOTHING;

-- ─── Exception reports ───────────────────────────────────────────────────────

INSERT INTO exception_report (id, org_id, entity_type, entity_id,
  exception_type, severity, title, description, detected_method,
  expected_value, actual_value, deviation, is_resolved, resolved_by,
  resolved_at, resolution_note, created_by, created_at)
VALUES
  ('d0000000-0000-0000-0000-000000472501',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'control', 'd0000000-0000-0000-0000-000000000202',
   'threshold_breach', 'high',
   'MFA coverage of privileged accounts below target',
   'Four consecutive daily checks below 98 percent.',
   'automated', '>= 98', '90', -8.16, false, NULL, NULL, NULL,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', now() - interval '3 days'),
  ('d0000000-0000-0000-0000-000000472502',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'finding', 'd0000000-0000-0000-0000-000000000670',
   'deadline_missed', 'critical',
   'Recertification of privileged accounts overdue',
   'The quarterly recertification is more than six months overdue.',
   'manual', 'quarterly', 'none for 6 months', NULL, false, NULL, NULL, NULL,
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', now() - interval '12 days'),
  ('d0000000-0000-0000-0000-000000472503',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'control', 'd0000000-0000-0000-0000-000000000203',
   'variance', 'medium',
   'Restore time above the documented recovery time objective',
   'The restore test took 3.5 hours against an objective of 3 hours.',
   'reconciliation', '3 h', '3.5 h', 16.67, true,
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', now() - interval '1 day',
   'Recovery time objective confirmed at 4 hours by the process owner; documentation updated.',
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', now() - interval '8 days')
ON CONFLICT (id) DO NOTHING;

-- ─── Root cause analyses ─────────────────────────────────────────────────────

INSERT INTO root_cause_analysis (id, org_id, finding_id, title, description,
  methodology, root_causes, contributing_factors, corrective_actions,
  preventive_actions, status, owner_id, due_date, created_by)
VALUES
  ('d0000000-0000-0000-0000-000000472601',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000670',
   'Orphaned administrator accounts',
   'Why were the accounts of leavers not deactivated?',
   '5_why',
   '[{"description": "Leavers are reported to IT by e-mail; there is no HR feed into the identity system.", "category": "why 5"}]',
   '[{"description": "Administrator accounts are created outside the joiner process.", "category": "process"}]',
   '[{"description": "Deactivate the three orphaned accounts.", "ownerId": "b8c9d0e1-f2a3-4567-1234-89abcdef0123", "status": "done"}]',
   '[{"description": "Connect the HR system to the identity system for leaver events.", "ownerId": "b8c9d0e1-f2a3-4567-1234-89abcdef0123", "status": "in_progress"}]',
   'in_progress', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', current_date + 30,
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234'),
  ('d0000000-0000-0000-0000-000000472602',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000000671',
   'Incomplete backup documentation',
   NULL,
   'fishbone',
   '[]', '[]', '[]', '[]',
   'open', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', current_date + 45,
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234')
ON CONFLICT (id) DO NOTHING;

COMMIT;
