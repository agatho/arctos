-- =============================================================================
-- ARCTOS demo data seed 30 -- GRC Academy: courses, lessons, enrollments
-- (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   academy_course       course list, course detail, academy dashboard
--   academy_lesson       course detail, lesson routes
--   academy_enrollment   enrollments, dashboard completion and overdue figures
--
-- Values are the ones the API validates against
-- (packages/shared/src/schemas/academy.ts): quiz questions carry question,
-- options and correctIndex; an enrollment's completed lessons, progress and
-- timestamps are what the progress route would have written lesson by lesson
-- (progress is the share of the course's lessons completed; completion sets
-- completed_at).
--
-- Since completion is decided on the server (apps/web/src/lib/
-- academy-completion.ts, academy-enrollment.ts) a completed enrolment has a
-- passed quiz attempt and a certificate, and its expiry follows the course's
-- validity. Both are seeded here exactly as the product writes them:
--   * academy_quiz_attempt -- one passed attempt on the course's quiz for each
--     completed enrolment, taken at the completion time.
--   * academy_certificate -- number CERT-<UTC year>-<last twelve hex digits of
--     the enrolment id>, SHA-256 over number|enrolment|user|course|issued-at
--     (ISO 8601, milliseconds, UTC), expiry = issued-at + validity days.
--
-- The demo administrator has two open enrolments, so the course player can
-- be tried with the account every tester signs in with.
--
-- Dates are fixed. Against 2026-10-20: the information security course is
-- overdue for two people, due within six weeks for others; one person is
-- exempted.
--
-- Depends on: seed_demo_00 (tenant, personas).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING (an enrollment is unique per
-- user and course as well, hence the bare clause there).
-- Deterministic ids: e3000000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- -----------------------------------------------------------------------------
-- Courses.
-- -----------------------------------------------------------------------------
INSERT INTO academy_course (id, org_id, course_type, title, description, duration_minutes,
                            passing_score_pct, is_mandatory, is_active, validity_days,
                            target_roles, target_departments, content_json, language, version,
                            created_by)
SELECT v.id::uuid, o.id, v.ctype::academy_course_type, v.title, v.descr, v.minutes, v.pass,
       v.mandatory, true, v.validity, v.roles::jsonb, v.depts::jsonb, '{}'::jsonb, 'de',
       v.version, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('e3000000-0000-4000-8000-000000000001', 'info_security', 'Informationssicherheit Grundlagen 2026',
   'Pflichtschulung fuer alle Beschaeftigten: Passwoerter, Geraete, Meldewege.', 45, 80, true, 365,
   '[]', '[]', 3),
  ('e3000000-0000-4000-8000-000000000002', 'gdpr', 'Datenschutz am Arbeitsplatz',
   'Grundsaetze der DSGVO, Betroffenenrechte und was bei einer Datenpanne zu tun ist.', 30, 80, true, 730,
   '[]', '[]', 2),
  ('e3000000-0000-4000-8000-000000000003', 'phishing', 'Phishing erkennen',
   'Typische Merkmale betruegerischer Nachrichten und der richtige Umgang damit.', 20, 70, false, NULL,
   '[]', '["Finanzen","Einkauf"]', 1)
) AS v(id, ctype, title, descr, minutes, pass, mandatory, validity, roles, depts, version)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Lessons. Quiz questions in the shape createAcademyLessonSchema accepts.
-- -----------------------------------------------------------------------------
INSERT INTO academy_lesson (id, org_id, course_id, title, lesson_type, content_json,
                            duration_minutes, sort_order, quiz_questions_json, is_active)
SELECT v.id::uuid, c.org_id, c.id, v.title, v.ltype::academy_lesson_type, v.content::jsonb,
       v.minutes, v.ord, v.quiz::jsonb, true
FROM (VALUES
  ('e3000000-0000-4000-8000-000000000101', 'e3000000-0000-4000-8000-000000000001', 'Warum Informationssicherheit uns alle betrifft', 'text',
   '{"text":"Die meisten Sicherheitsvorfaelle beginnen bei einem Menschen, nicht bei einer Maschine."}', 10, 0, '[]'),
  ('e3000000-0000-4000-8000-000000000102', 'e3000000-0000-4000-8000-000000000001', 'Passwoerter und Mehr-Faktor-Anmeldung', 'text',
   '{"text":"Lange Passphrasen, ein Passwortmanager und ein zweiter Faktor fuer alle Konten mit Zugriff auf Unternehmensdaten."}', 10, 1, '[]'),
  ('e3000000-0000-4000-8000-000000000103', 'e3000000-0000-4000-8000-000000000001', 'Sicherheitsvorfaelle melden', 'interactive',
   '{"steps":["Verdacht erkennen","Nichts loeschen, nichts weiterleiten","Service Desk anrufen","Vorfall im Portal erfassen"]}', 10, 2, '[]'),
  ('e3000000-0000-4000-8000-000000000104', 'e3000000-0000-4000-8000-000000000001', 'Abschlusstest', 'quiz', '{}', 15, 3,
   '[{"question":"Was tun Sie zuerst, wenn Sie einen Sicherheitsvorfall vermuten?","options":["Den Rechner neu starten","Den Service Desk informieren","Die verdaechtige Datei loeschen"],"correctIndex":1,"explanation":"Spuren bleiben erhalten, und die Fachleute koennen sofort handeln."},{"question":"Welche Anmeldung ist am sichersten?","options":["Kurzes Passwort, oft gewechselt","Lange Passphrase mit zweitem Faktor","Dasselbe Passwort fuer alle Dienste"],"correctIndex":1}]'),
  ('e3000000-0000-4000-8000-000000000201', 'e3000000-0000-4000-8000-000000000002', 'Grundsaetze der Verarbeitung', 'text',
   '{"text":"Rechtmaessigkeit, Zweckbindung, Datenminimierung, Richtigkeit, Speicherbegrenzung, Vertraulichkeit."}', 10, 0, '[]'),
  ('e3000000-0000-4000-8000-000000000202', 'e3000000-0000-4000-8000-000000000002', 'Betroffenenrechte und Datenpannen', 'text',
   '{"text":"Auskunft, Berichtigung, Loeschung; eine Datenpanne melden Sie sofort an die Datenschutzbeauftragte."}', 10, 1, '[]'),
  ('e3000000-0000-4000-8000-000000000203', 'e3000000-0000-4000-8000-000000000002', 'Abschlusstest', 'quiz', '{}', 10, 2,
   '[{"question":"Innerhalb welcher Frist ist eine meldepflichtige Datenpanne der Aufsichtsbehoerde zu melden?","options":["24 Stunden","72 Stunden","14 Tage"],"correctIndex":1}]'),
  ('e3000000-0000-4000-8000-000000000301', 'e3000000-0000-4000-8000-000000000003', 'Merkmale einer Phishing-Nachricht', 'text',
   '{"text":"Zeitdruck, unpassende Absenderadresse, Links, deren Ziel nicht zum Text passt, Bitte um Zugangsdaten oder Zahlungen."}', 10, 0, '[]'),
  ('e3000000-0000-4000-8000-000000000302', 'e3000000-0000-4000-8000-000000000003', 'Kurztest', 'quiz', '{}', 10, 1,
   '[{"question":"Eine Nachricht der Geschaeftsfuehrung bittet um eine dringende Ueberweisung an ein neues Konto. Was tun Sie?","options":["Sofort ueberweisen","Ueber einen bekannten Weg rueckfragen","Die Nachricht an das Team weiterleiten"],"correctIndex":1}]')
) AS v(id, course, title, ltype, content, minutes, ord, quiz)
JOIN academy_course c ON c.id = v.course::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Enrollments. completed holds the lessons done in course order; progress is
-- their share of the course's lessons, as the progress route stores it.
-- -----------------------------------------------------------------------------
INSERT INTO academy_enrollment (id, org_id, user_id, course_id, status, progress_pct,
                                completed_lessons, last_lesson_id, assigned_by, due_date,
                                started_at, completed_at)
SELECT v.id::uuid, c.org_id, v.member::uuid, c.id, v.status::academy_enrollment_status,
       CASE WHEN v.done = 0 THEN 0
            ELSE round(100.0 * v.done / (SELECT count(*) FROM academy_lesson l WHERE l.course_id = c.id))::int END,
       coalesce((SELECT jsonb_agg(l.id ORDER BY l.sort_order)
                   FROM academy_lesson l WHERE l.course_id = c.id AND l.sort_order < v.done), '[]'::jsonb),
       (SELECT l.id FROM academy_lesson l WHERE l.course_id = c.id AND l.sort_order = v.done - 1),
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf', v.due::timestamptz, v.started::timestamptz,
       v.completed::timestamptz
FROM (VALUES
  -- information security, due 2026-09-30 for the first wave, 2026-11-30 for the second
  ('e3000000-0000-4000-8000-000000001001', 'e3000000-0000-4000-8000-000000000001', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'completed',   4, '2026-09-30', '2026-08-03 09:00:00+00', '2026-08-03 09:52:00+00'),
  ('e3000000-0000-4000-8000-000000001002', 'e3000000-0000-4000-8000-000000000001', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'completed',   4, '2026-09-30', '2026-08-10 13:00:00+00', '2026-08-10 13:41:00+00'),
  ('e3000000-0000-4000-8000-000000001003', 'e3000000-0000-4000-8000-000000000001', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 'completed',   4, '2026-09-30', '2026-09-02 08:00:00+00', '2026-09-04 16:10:00+00'),
  ('e3000000-0000-4000-8000-000000001004', 'e3000000-0000-4000-8000-000000000001', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 'overdue',     2, '2026-09-30', '2026-09-21 10:00:00+00', NULL),
  ('e3000000-0000-4000-8000-000000001005', 'e3000000-0000-4000-8000-000000000001', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', 'overdue',     0, '2026-09-30', NULL, NULL),
  ('e3000000-0000-4000-8000-000000001006', 'e3000000-0000-4000-8000-000000000001', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'in_progress', 3, '2026-11-30', '2026-10-14 11:00:00+00', NULL),
  ('e3000000-0000-4000-8000-000000001007', 'e3000000-0000-4000-8000-000000000001', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 'assigned',    0, '2026-11-30', NULL, NULL),
  ('e3000000-0000-4000-8000-000000001008', 'e3000000-0000-4000-8000-000000000001', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'exempted',    0, NULL, NULL, NULL),
  -- data protection
  ('e3000000-0000-4000-8000-000000001011', 'e3000000-0000-4000-8000-000000000002', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'completed',   3, '2026-06-30', '2026-05-05 09:00:00+00', '2026-05-05 09:31:00+00'),
  ('e3000000-0000-4000-8000-000000001012', 'e3000000-0000-4000-8000-000000000002', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', 'completed',   3, '2026-06-30', '2026-06-11 14:00:00+00', '2026-06-11 14:26:00+00'),
  ('e3000000-0000-4000-8000-000000001013', 'e3000000-0000-4000-8000-000000000002', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 'in_progress', 1, '2026-12-15', '2026-10-19 15:00:00+00', NULL),
  ('e3000000-0000-4000-8000-000000001014', 'e3000000-0000-4000-8000-000000000002', 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', 'assigned',    0, '2026-12-15', NULL, NULL),
  -- phishing (finance and procurement)
  ('e3000000-0000-4000-8000-000000001021', 'e3000000-0000-4000-8000-000000000003', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 'completed',   2, NULL, '2026-09-23 08:30:00+00', '2026-09-23 08:49:00+00'),
  ('e3000000-0000-4000-8000-000000001022', 'e3000000-0000-4000-8000-000000000003', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'assigned',    0, NULL, NULL, NULL),
  ('e3000000-0000-4000-8000-000000001023', 'e3000000-0000-4000-8000-000000000003', 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', 'assigned',    0, NULL, NULL, NULL)
) AS v(id, course, member, status, done, due, started, completed)
JOIN academy_course c ON c.id = v.course::uuid
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Passed quiz of each completed enrolment: every question answered correctly,
-- at the moment of completion. Ids: e3000000-0000-4000-8000-000000002NNN,
-- NNN being the last three digits of the enrolment id.
-- -----------------------------------------------------------------------------
INSERT INTO academy_quiz_attempt (id, org_id, enrollment_id, lesson_id, user_id, answers_json,
                                  score_pct, passed, attempt_number, duration_seconds, created_at)
SELECT ('e3000000-0000-4000-8000-000000002' || right(e.id::text, 3))::uuid, e.org_id, e.id, l.id,
       e.user_id,
       (SELECT jsonb_agg(jsonb_build_object('questionIndex', q.ord - 1,
                                            'selectedIndex', (q.item ->> 'correctIndex')::int)
                         ORDER BY q.ord)
          FROM jsonb_array_elements(l.quiz_questions_json) WITH ORDINALITY AS q(item, ord)),
       100, true, 1, 240, e.completed_at
FROM academy_enrollment e
JOIN academy_lesson l ON l.course_id = e.course_id
                     AND l.is_active
                     AND jsonb_array_length(l.quiz_questions_json) > 0
WHERE e.id::text LIKE 'e3000000-0000-4000-8000-000000001%'
  AND e.status = 'completed'
  AND e.completed_at IS NOT NULL
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Certificates, in the format certificateFor() produces. Ids:
-- e3000000-0000-4000-8000-000000003NNN.
-- -----------------------------------------------------------------------------
INSERT INTO academy_certificate (id, org_id, enrollment_id, user_id, course_id,
                                 certificate_number, issued_at, expires_at, verification_hash)
SELECT ('e3000000-0000-4000-8000-000000003' || right(e.id::text, 3))::uuid, e.org_id, e.id,
       e.user_id, e.course_id, n.number, e.completed_at,
       CASE WHEN c.validity_days > 0
            THEN e.completed_at + c.validity_days * interval '24 hours' END,
       encode(sha256(convert_to(concat_ws('|', n.number, e.id::text, e.user_id::text,
                                          e.course_id::text,
                                          to_char(e.completed_at AT TIME ZONE 'UTC',
                                                  'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
                                'UTF8')), 'hex')
FROM academy_enrollment e
JOIN academy_course c ON c.id = e.course_id
CROSS JOIN LATERAL (
  SELECT 'CERT-' || to_char(e.completed_at AT TIME ZONE 'UTC', 'YYYY') || '-'
         || upper(right(replace(e.id::text, '-', ''), 12)) AS number
) n
WHERE e.id::text LIKE 'e3000000-0000-4000-8000-000000001%'
  AND e.status = 'completed'
  AND e.completed_at IS NOT NULL
ON CONFLICT DO NOTHING;

-- The enrolment expires with its certificate. A separate statement, so that a
-- database seeded before certificates existed catches up; it changes nothing
-- on a second run.
UPDATE academy_enrollment e
   SET expires_at = c.expires_at
  FROM academy_certificate c
 WHERE c.enrollment_id = e.id
   AND e.id::text LIKE 'e3000000-0000-4000-8000-000000001%'
   AND c.expires_at IS NOT NULL
   AND e.expires_at IS NULL;
