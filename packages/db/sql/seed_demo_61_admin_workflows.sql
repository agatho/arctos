-- =============================================================================
-- ARCTOS demo data seed 61 -- platform administration workflows (OP-470/471)
--
-- The admin pages and the time tracking page read tables no seed wrote:
--
--   approval_workflow, approval_request,   approvals (a two-step sequential
--   approval_decision                      workflow; one request approved,
--                                          one waiting on step 2)
--   review_cycle, review_decision          review cycles (one in review with
--                                          the first reviewer's decision)
--   content_request                        content requests (open, overdue,
--                                          answered)
--   reminder_rule                          reminder rules (due and overdue)
--   grc_time_entry                         budget time tracking (two weeks
--                                          of GRC hours in three areas)
--
-- Depends on: seed_demo_00_platform (organisation, users), seed_demo_data
-- (controls 0201-0204). Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Timestamps are relative to the time the seed runs.
-- =============================================================================

BEGIN;

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', true);
SELECT set_config('app.current_user_email', 'demo.admin@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Demo Platform Admin', true);

-- ─── Approval workflow, requests and decisions ───────────────────────────────

INSERT INTO approval_workflow (id, org_id, name, description, workflow_type,
  entity_type, steps, is_template, is_active, created_by)
VALUES (
  'd0000000-0000-0000-0000-000000470001',
  'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  'Control change approval',
  'A changed control design is approved by the CISO, then by compliance.',
  'sequential',
  'control',
  '[{"name": "Security review", "approverIds": ["8c148f0a-f558-4a9f-8886-a3d7096da6cf"]},
    {"name": "Compliance sign-off", "approverIds": ["d4e5f6a7-b8c9-0123-def0-456789abcdef"]}]',
  false,
  true,
  'f22a4bc0-0147-4c0d-a02f-98cf65f1e768'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO approval_request (id, org_id, workflow_id, entity_type, entity_id,
  title, description, current_step, status, requested_by, requested_at,
  completed_at, due_date)
VALUES
  ('d0000000-0000-0000-0000-000000470011',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000470001',
   'control', 'd0000000-0000-0000-0000-000000000202',
   'Access control: quarterly review of privileged accounts',
   'Review frequency raised from yearly to quarterly.',
   1, 'pending', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   now() - interval '4 days', NULL, (current_date + 6)),
  ('d0000000-0000-0000-0000-000000470012',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'd0000000-0000-0000-0000-000000470001',
   'control', 'd0000000-0000-0000-0000-000000000204',
   'Vulnerability management: patch window shortened to 14 days',
   NULL,
   2, 'approved', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   now() - interval '20 days', now() - interval '15 days', (current_date - 10))
ON CONFLICT (id) DO NOTHING;

INSERT INTO approval_decision (id, request_id, step_number, approver_id,
  decision, comment, decided_at)
VALUES
  ('d0000000-0000-0000-0000-000000470021',
   'd0000000-0000-0000-0000-000000470011', 0,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'approved',
   'Agreed; the review evidence goes to the ISMS folder.',
   now() - interval '2 days'),
  ('d0000000-0000-0000-0000-000000470022',
   'd0000000-0000-0000-0000-000000470012', 0,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'approved', NULL,
   now() - interval '18 days'),
  ('d0000000-0000-0000-0000-000000470023',
   'd0000000-0000-0000-0000-000000470012', 1,
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'approved',
   'Matches the patch policy.', now() - interval '15 days')
ON CONFLICT (id) DO NOTHING;

-- ─── Review cycle ────────────────────────────────────────────────────────────

INSERT INTO review_cycle (id, org_id, entity_type, entity_id, name, reviewers,
  current_reviewer_index, status, escalation_days, escalation_to, started_at,
  due_date, created_by)
VALUES (
  'd0000000-0000-0000-0000-000000470031',
  'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  'control', 'd0000000-0000-0000-0000-000000000203',
  'Annual design review: backup and restore',
  '[{"userId": "e5f6a7b8-c9d0-1234-ef01-56789abcdef0", "order": 0},
    {"userId": "8c148f0a-f558-4a9f-8886-a3d7096da6cf", "order": 1}]',
  1, 'in_review', 5, 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768',
  now() - interval '6 days', (current_date + 8),
  'f22a4bc0-0147-4c0d-a02f-98cf65f1e768'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO review_decision (id, cycle_id, reviewer_id, decision, comment,
  decided_at)
VALUES (
  'd0000000-0000-0000-0000-000000470032',
  'd0000000-0000-0000-0000-000000470031',
  'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 'approved',
  'Restore test from last quarter covers the recovery objective.',
  now() - interval '3 days'
) ON CONFLICT (id) DO NOTHING;

-- ─── Content requests ────────────────────────────────────────────────────────

INSERT INTO content_request (id, org_id, entity_type, entity_id, title,
  description, requested_fields, requested_from, requested_by, due_date,
  priority, status, response_data, responded_at, reminder_count)
VALUES
  ('d0000000-0000-0000-0000-000000470041',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'control', 'd0000000-0000-0000-0000-000000000202',
   'Number of privileged accounts per system',
   'Needed for the quarterly access review.',
   '[{"key": "account_count", "label": "Privileged accounts", "required": true},
     {"key": "systems", "label": "Systems covered", "required": true}]',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
   (current_date + 5), 'high', 'pending', '{}', NULL, 0),
  ('d0000000-0000-0000-0000-000000470042',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   NULL, NULL,
   'Supplier list with data processing agreements',
   NULL,
   '[{"key": "supplier_list", "label": "Suppliers with DPA", "required": true}]',
   'f6a7b8c9-d0e1-2345-f012-6789abcdef01',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   (current_date - 3), 'medium', 'pending', '{}', NULL, 1),
  ('d0000000-0000-0000-0000-000000470043',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'control', 'd0000000-0000-0000-0000-000000000203',
   'Date of the last restore test',
   NULL,
   '[{"key": "restore_date", "label": "Last restore test", "required": true}]',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0',
   'f22a4bc0-0147-4c0d-a02f-98cf65f1e768',
   (current_date - 12), 'medium', 'completed',
   jsonb_build_object('restore_date', to_char(current_date - 40, 'YYYY-MM-DD')),
   now() - interval '14 days', 0)
ON CONFLICT (id) DO NOTHING;

-- ─── Reminder rules ──────────────────────────────────────────────────────────

INSERT INTO reminder_rule (id, org_id, name, entity_type, condition_field,
  condition_type, condition_value, channel, template, is_active, created_by)
VALUES
  ('d0000000-0000-0000-0000-000000470051',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Control review due in 14 days', 'control', 'review_date',
   'days_before_due', 14, 'in_app', NULL, true,
   'f22a4bc0-0147-4c0d-a02f-98cf65f1e768'),
  ('d0000000-0000-0000-0000-000000470052',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Evidence overdue', 'control', 'evidence_due_at',
   'days_overdue', 3, 'email',
   '{entityName}: evidence was due on {date} ({days} days ago).', true,
   'f22a4bc0-0147-4c0d-a02f-98cf65f1e768')
ON CONFLICT (id) DO NOTHING;

-- ─── Time entries (budget time tracking) ─────────────────────────────────────

INSERT INTO grc_time_entry (id, org_id, user_id, grc_area, department, hours,
  date, description)
SELECT
  ('d0000000-0000-0000-0000-0000004706' || lpad(to_hex(n), 2, '0'))::uuid,
  'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  (ARRAY['8c148f0a-f558-4a9f-8886-a3d7096da6cf',
         'd4e5f6a7-b8c9-0123-def0-456789abcdef',
         'e5f6a7b8-c9d0-1234-ef01-56789abcdef0'])[1 + n % 3]::uuid,
  (ARRAY['isms', 'ics', 'bcms'])[1 + n % 3]::grc_area,
  (ARRAY['Information Security', 'Compliance', 'Business Continuity'])[1 + n % 3],
  (ARRAY[2.5, 4, 1.5, 6, 3])[1 + n % 5],
  current_date - n,
  (ARRAY['Access review', 'Control testing', 'Exercise preparation'])[1 + n % 3]
FROM generate_series(1, 14) AS n
ON CONFLICT (id) DO NOTHING;

COMMIT;
