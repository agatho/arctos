-- =============================================================================
-- ARCTOS demo data seed 41 -- processes, roles: step RACI and segregation of
-- duties rules (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   process_step_raci   RACI per process step, diagram overlay
--   sod_rule            segregation-of-duties rules
--
-- Both point at the organisation's system roles, which every organisation
-- has since migration 0498 (OP-355); the roles are looked up by their
-- system key, never by a fixed id.
--
--   * PUT /processes/[id]/step-raci/[stepId]: the step's entries replace any
--     earlier ones, source `manual`, one role at most once per letter.
--   * POST /processes/sod-rules: one rule per role pair in either order
--     (unique on the pair), active by default.
--
-- Depends on: seed_demo_00, 09 (processes and steps), migration 0498 (system
-- roles). Rows whose parent is missing are skipped.
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e4100000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', true);
SELECT set_config('app.current_user_email', 'demo.contracts@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Michael Hoffmann', true);

-- -----------------------------------------------------------------------------
-- RACI for the incident response and change management steps.
-- -----------------------------------------------------------------------------
INSERT INTO process_step_raci (id, org_id, process_step_id, role_id, raci_role, source, note,
                               created_by)
SELECT v.id::uuid, s.org_id, s.id, cr.id, v.letter, 'manual', v.note,
       'f6a7b8c9-d0e1-2345-f012-6789abcdef01'
FROM (VALUES
  -- Detection and triage
  ('e4100000-0000-4000-8000-000000000101', 'd0000000-0000-0000-0000-000000000C21', 'security_analyst', 'R', NULL),
  ('e4100000-0000-4000-8000-000000000102', 'd0000000-0000-0000-0000-000000000C21', 'ciso',             'A', NULL),
  ('e4100000-0000-4000-8000-000000000103', 'd0000000-0000-0000-0000-000000000C21', 'dpo',              'I', 'Bei Verdacht auf personenbezogene Daten sofort.'),
  -- Containment and eradication
  ('e4100000-0000-4000-8000-000000000111', 'd0000000-0000-0000-0000-000000000C22', 'security_analyst', 'R', NULL),
  ('e4100000-0000-4000-8000-000000000112', 'd0000000-0000-0000-0000-000000000C22', 'ciso',             'A', NULL),
  ('e4100000-0000-4000-8000-000000000113', 'd0000000-0000-0000-0000-000000000C22', 'bcm_manager',      'C', 'Wenn kritische Prozesse betroffen sind.'),
  -- Recovery
  ('e4100000-0000-4000-8000-000000000121', 'd0000000-0000-0000-0000-000000000C23', 'bcm_manager',      'R', NULL),
  ('e4100000-0000-4000-8000-000000000122', 'd0000000-0000-0000-0000-000000000C23', 'ciso',             'A', NULL),
  ('e4100000-0000-4000-8000-000000000123', 'd0000000-0000-0000-0000-000000000C23', 'department_head',  'I', NULL),
  -- Post-incident review and lessons learned
  ('e4100000-0000-4000-8000-000000000131', 'd0000000-0000-0000-0000-000000000C24', 'ciso',             'R', NULL),
  ('e4100000-0000-4000-8000-000000000132', 'd0000000-0000-0000-0000-000000000C24', 'risk_manager',     'A', NULL),
  ('e4100000-0000-4000-8000-000000000133', 'd0000000-0000-0000-0000-000000000C24', 'auditor',          'I', NULL),
  -- Create change request
  ('e4100000-0000-4000-8000-000000000141', 'd0000000-0000-0000-0000-000000000C31', 'department_head',  'R', NULL),
  ('e4100000-0000-4000-8000-000000000142', 'd0000000-0000-0000-0000-000000000C31', 'process_owner',    'A', NULL),
  -- Assessment and risk analysis
  ('e4100000-0000-4000-8000-000000000151', 'd0000000-0000-0000-0000-000000000C32', 'process_owner',    'R', NULL),
  ('e4100000-0000-4000-8000-000000000152', 'd0000000-0000-0000-0000-000000000C32', 'security_analyst', 'C', NULL),
  -- Approval by the CAB
  ('e4100000-0000-4000-8000-000000000161', 'd0000000-0000-0000-0000-000000000C33', 'process_owner',    'A', NULL),
  ('e4100000-0000-4000-8000-000000000162', 'd0000000-0000-0000-0000-000000000C33', 'ciso',             'C', NULL),
  -- Implementation and validation
  ('e4100000-0000-4000-8000-000000000171', 'd0000000-0000-0000-0000-000000000C34', 'security_analyst', 'R', NULL),
  ('e4100000-0000-4000-8000-000000000172', 'd0000000-0000-0000-0000-000000000C34', 'process_owner',    'A', NULL),
  ('e4100000-0000-4000-8000-000000000173', 'd0000000-0000-0000-0000-000000000C34', 'quality_manager',  'I', NULL)
) AS v(id, step, role_key, letter, note)
JOIN process_step s ON s.id = v.step::uuid
JOIN custom_role cr ON cr.org_id = s.org_id AND cr.is_system AND cr.system_role_key = v.role_key
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Segregation-of-duties rules.
-- -----------------------------------------------------------------------------
INSERT INTO sod_rule (id, org_id, role_a_id, role_b_id, severity, rationale, framework_ref,
                      created_by, updated_by)
SELECT v.id::uuid, a.org_id, a.id, b.id, v.severity, v.rationale, v.ref,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('e4100000-0000-4000-8000-000000000201', 'process_owner', 'auditor', 'critical',
   'Wer einen Prozess verantwortet, prueft ihn nicht selbst.', 'IIA 1100'),
  ('e4100000-0000-4000-8000-000000000202', 'control_owner', 'auditor', 'high',
   'Kontrollverantwortung und Kontrollpruefung gehoeren in getrennte Haende.', 'ISO 27001 A.5.3'),
  ('e4100000-0000-4000-8000-000000000203', 'process_owner', 'process_owner', 'medium',
   'Antrag und Freigabe eines Changes nicht durch dieselbe Rolle.', 'ISO 27001 A.8.32'),
  ('e4100000-0000-4000-8000-000000000204', 'contract_manager', 'compliance_officer', 'low',
   'Vertragsabschluss und Compliance-Pruefung des Lieferanten getrennt halten.', NULL)
) AS v(id, role_a, role_b, severity, rationale, ref)
JOIN custom_role a ON a.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND a.is_system
                  AND a.system_role_key = v.role_a
JOIN custom_role b ON b.org_id = a.org_id AND b.is_system AND b.system_role_key = v.role_b
ON CONFLICT DO NOTHING;
