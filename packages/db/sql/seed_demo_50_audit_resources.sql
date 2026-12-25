-- =============================================================================
-- ARCTOS demo data seed 50 -- audit resource allocations and time entries
-- (OP-317, OP-375)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed once POST /audit-mgmt/audits/[id]/resources (OP-354)
-- and POST /audit-mgmt/time-entries (OP-375) existed:
--
--   audit_resource_allocation   auditors allocated to an audit
--   audit_time_entry            hours an auditor logged on an audit
--
-- Rows as those routes write them:
--
--   * Allocations of the two auditor profiles of seed_demo_39 to the two
--     internal audits of seed_demo_03, with role and planned hours, dates
--     taken from the audit. The auditor persona is not allocated to the NIS2
--     gap analysis: that persona is its QA reviewer, and the QA route refuses a
--     reviewer allocated to the audit (IIA 1130).
--   * Time entries only on audits the profile is allocated to, on working
--     days inside the audit's actual period, none in the future.
--   * actual_hours of each allocation is the sum of its time entries, as
--     the time-entry route recomputes it.
--
-- Depends on: seed_demo_03 (audits), seed_demo_39 (auditor profiles).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING; the recomputation gives the
-- same result on every run.
-- Deterministic ids: e5000000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', true);
SELECT set_config('app.current_user_email', 'demo.auditor@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Dr. Klaus Richter', true);

-- -- allocations --------------------------------------------------------------

INSERT INTO audit_resource_allocation (id, org_id, audit_id, auditor_id, role, planned_hours,
                                       start_date, end_date)
SELECT v.id::uuid, a.org_id, a.id, p.id, v.role, v.planned, a.planned_start, a.planned_end
FROM (VALUES
  -- ISO 27001 pre-audit (AUD-001)
  ('e5000000-0000-4000-8000-000000000101', 'd0000000-0000-0000-0000-000000000630',
   'e3900000-0000-4000-8000-000000000102', 'lead', 60),
  ('e5000000-0000-4000-8000-000000000102', 'd0000000-0000-0000-0000-000000000630',
   'e3900000-0000-4000-8000-000000000101', 'team_member', 120),
  -- NIS2 gap analysis (AUD-002)
  ('e5000000-0000-4000-8000-000000000103', 'd0000000-0000-0000-0000-000000000631',
   'e3900000-0000-4000-8000-000000000102', 'lead', 80)
) AS v(id, audit_id, profile_id, role, planned)
JOIN audit a ON a.id = v.audit_id::uuid
JOIN auditor_profile p ON p.id = v.profile_id::uuid
ON CONFLICT DO NOTHING;

-- -- time entries -------------------------------------------------------------

INSERT INTO audit_time_entry (id, org_id, auditor_id, audit_id, work_date, hours,
                              description, created_by, created_at)
SELECT v.id::uuid, ara.org_id, ara.auditor_id, ara.audit_id, v.work_date::date, v.hours,
       v.descr, p.user_id, v.work_date::date + interval '17 hours'
FROM (VALUES
  ('e5000000-0000-4000-8000-000000000201', 'e5000000-0000-4000-8000-000000000101', '2026-01-20', 3.0,
   'Eröffnungsgespräch mit der IT-Leitung, Abstimmung des Prüfprogramms'),
  ('e5000000-0000-4000-8000-000000000202', 'e5000000-0000-4000-8000-000000000101', '2026-02-25', 4.0,
   'Abschlussbesprechung, Freigabe des Berichtsentwurfs'),
  ('e5000000-0000-4000-8000-000000000203', 'e5000000-0000-4000-8000-000000000102', '2026-01-21', 7.5,
   'Dokumentenprüfung ISMS-Leitlinie, Geltungsbereich, Risikomethodik'),
  ('e5000000-0000-4000-8000-000000000204', 'e5000000-0000-4000-8000-000000000102', '2026-01-27', 8.0,
   'Stichprobe Berechtigungsvergabe (A.5.15–A.5.18)'),
  ('e5000000-0000-4000-8000-000000000205', 'e5000000-0000-4000-8000-000000000102', '2026-02-03', 6.5,
   'Prüfung Backup-Konzept und Wiederherstellungstests'),
  ('e5000000-0000-4000-8000-000000000206', 'e5000000-0000-4000-8000-000000000102', '2026-02-10', 7.0,
   'Interviews Awareness-Programm, Auswertung Schulungsquoten'),
  ('e5000000-0000-4000-8000-000000000207', 'e5000000-0000-4000-8000-000000000102', '2026-02-17', 5.5,
   'Feststellungen formuliert und mit Fachbereichen abgestimmt'),
  ('e5000000-0000-4000-8000-000000000208', 'e5000000-0000-4000-8000-000000000103', '2026-03-02', 6.0,
   'Kick-off NIS2-Gap-Analyse, Abgrenzung der wesentlichen Dienste'),
  ('e5000000-0000-4000-8000-000000000209', 'e5000000-0000-4000-8000-000000000103', '2026-03-09', 7.0,
   'Abgleich Art. 21 Abs. 2 gegen bestehende Kontrollen'),
  ('e5000000-0000-4000-8000-000000000210', 'e5000000-0000-4000-8000-000000000103', '2026-03-16', 4.5,
   'Workshop Meldeprozess (Art. 23) mit dem Incident-Team')
) AS v(id, allocation_id, work_date, hours, descr)
JOIN audit_resource_allocation ara ON ara.id = v.allocation_id::uuid
JOIN auditor_profile p ON p.id = ara.auditor_id
ON CONFLICT DO NOTHING;

-- -- actual hours, as the time-entry route recomputes them --------------------

UPDATE audit_resource_allocation ara
   SET actual_hours = (SELECT COALESCE(sum(te.hours), 0) FROM audit_time_entry te
                        WHERE te.auditor_id = ara.auditor_id AND te.audit_id = ara.audit_id)
 WHERE ara.id IN ('e5000000-0000-4000-8000-000000000101', 'e5000000-0000-4000-8000-000000000102',
                  'e5000000-0000-4000-8000-000000000103');
