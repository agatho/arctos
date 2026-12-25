-- =============================================================================
-- ARCTOS demo data seed 48 -- manual compliance calendar events (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured this as read by the product and
-- written by no seed:
--
--   compliance_calendar_event   manual events of the compliance calendar
--
-- Every other calendar entry (audits, control tests, reviews, due dates) is
-- aggregated from its own table at query time; this table holds what only a
-- person can enter: recurring governance meetings, trainings and deadlines.
--
-- Rows as POST /api/v1/calendar/events writes them:
--
--   * created_by is the persona who would plan the event; module is one of
--     the calendar's module keys.
--   * Recurring events start on their first real date and are expanded by
--     the calendar (OP-364); recurrence_end_at only where a series ends.
--   * One event is soft-deleted (deleted_by set), as the DELETE route leaves
--     it, so the calendar's deleted_at filter has something to filter.
--
-- Depends on: seed_demo_00 (tenant, personas).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e4800000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

INSERT INTO compliance_calendar_event (id, org_id, title, description, start_at, end_at,
                                       is_all_day, event_type, module, recurrence,
                                       recurrence_end_at, created_at, updated_at,
                                       created_by, deleted_at, deleted_by)
SELECT v.id::uuid, o.id, v.title, v.descr, v.start_at::timestamptz, v.end_at::timestamptz,
       v.all_day, v.etype::calendar_event_type, v.module, v.rec::calendar_recurrence,
       v.rec_end::timestamptz, v.created::timestamptz, v.created::timestamptz,
       v.created_by::uuid, v.deleted::timestamptz,
       CASE WHEN v.deleted IS NULL THEN NULL ELSE v.created_by::uuid END
FROM (VALUES
  ('e4800000-0000-4000-8000-000000000101', 'ISMS-Lenkungskreis',
   'Quartalssitzung: Kennzahlen, offene Feststellungen, Freigabe von Maßnahmen.',
   '2026-01-20 09:00:00+00', '2026-01-20 11:00:00+00', false, 'meeting', 'isms',
   'quarterly', NULL, '2025-12-01 08:00:00+00',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', NULL),
  ('e4800000-0000-4000-8000-000000000102', 'Risikokomitee',
   'Monatliche Durchsicht der Top-Risiken und der überschrittenen Toleranzen.',
   '2026-01-28 13:00:00+00', '2026-01-28 14:30:00+00', false, 'review', 'erm',
   'monthly', NULL, '2025-12-01 08:15:00+00',
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456', NULL),
  ('e4800000-0000-4000-8000-000000000103', 'Managementbewertung ISMS (ISO 27001 Kap. 9.3)',
   'Jährliche Bewertung durch die Geschäftsleitung.',
   '2026-11-24 09:00:00+00', '2026-11-24 12:00:00+00', false, 'review', 'isms',
   'annually', NULL, '2026-01-12 10:00:00+00',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', NULL),
  ('e4800000-0000-4000-8000-000000000104', 'Security-Awareness-Pflichtschulung',
   'Online-Schulung für alle Beschäftigten, Teilnahme wird im Lernsystem erfasst.',
   '2026-03-02 00:00:00+00', NULL, true, 'training', 'isms',
   'quarterly', '2026-12-31 23:59:59+00', '2026-01-12 10:30:00+00',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', NULL),
  ('e4800000-0000-4000-8000-000000000105', 'Datenschutz-Jour-fixe',
   'Abstimmung DSB mit IT und Fachbereichen: Betroffenenanfragen, neue Verarbeitungen.',
   '2026-02-04 14:00:00+00', '2026-02-04 15:00:00+00', false, 'meeting', 'dpms',
   'monthly', NULL, '2026-01-20 09:00:00+00',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', NULL),
  ('e4800000-0000-4000-8000-000000000106', 'Abgabe Nachhaltigkeitsbericht (CSRD)',
   'Frist für den geprüften Bericht nach ESRS.',
   '2027-04-30 00:00:00+00', NULL, true, 'deadline', 'esg',
   'none', NULL, '2026-06-15 09:00:00+00',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', NULL),
  ('e4800000-0000-4000-8000-000000000107', 'Notfallübung Rechenzentrum',
   'Umschaltung auf das Ausweich-Rechenzentrum mit Wiederanlauf der Kernsysteme.',
   '2026-11-12 07:00:00+00', '2026-11-12 15:00:00+00', false, 'workshop', 'bcms',
   'none', NULL, '2026-08-20 11:00:00+00',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', NULL),
  ('e4800000-0000-4000-8000-000000000108', 'Lieferantenbewertung kritische Dienstleister',
   'Halbjährliche Sichtung der Bewertungen und SLA-Berichte, ersetzt durch den Quartalstermin.',
   '2026-03-15 09:00:00+00', '2026-03-15 10:00:00+00', false, 'review', 'tprm',
   'none', NULL, '2026-02-01 09:00:00+00',
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456', '2026-02-20 09:00:00+00')
) AS v(id, title, descr, start_at, end_at, all_day, etype, module, rec, rec_end, created,
       created_by, deleted)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;
