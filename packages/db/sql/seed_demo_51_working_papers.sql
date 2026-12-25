-- =============================================================================
-- ARCTOS demo data seed 51 -- audit working papers with review notes
-- (OP-317, OP-376)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed once the working-paper review routes existed:
--
--   audit_wp_folder              working paper index of an audit
--   audit_working_paper          working papers
--   audit_wp_review_note         reviewer notes on a paper
--   audit_wp_review_note_reply   replies in a note's thread
--
-- Rows as the routes write them:
--
--   * References are <folder code>.<n>, as generateWpReference assigns them.
--   * Preparer, reviewer and approver are three different personas on
--     every paper that got that far, as the transition route enforces. The
--     auditor persona does not touch the NIS2 gap analysis: it is that
--     audit's QA reviewer and must stay independent of the engagement.
--   * Statuses follow WP_STATUS_TRANSITIONS: the completed ISO 27001
--     pre-audit has approved papers; the NIS2 analysis in fieldwork has a
--     draft, one paper in review held back by an open note that requires
--     action, and one sent back for revision.
--   * Notes on the approved papers are closed (a paper is only reviewed once
--     its notes requiring action are resolved); each has the preparer's
--     reply.
--
-- Depends on: seed_demo_00 (personas), seed_demo_03 (audits).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e5100000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- -- folders ------------------------------------------------------------------

INSERT INTO audit_wp_folder (id, org_id, audit_id, code, title, sort_order, created_by, created_at)
SELECT v.id::uuid, a.org_id, a.id, v.code, v.title, v.sort, v.by::uuid, v.at::timestamptz
FROM (VALUES
  ('e5100000-0000-4000-8000-000000000101', 'd0000000-0000-0000-0000-000000000630', 'A',
   'Planung und Prüfprogramm', 0, '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-01-19 08:00:00+00'),
  ('e5100000-0000-4000-8000-000000000102', 'd0000000-0000-0000-0000-000000000630', 'B',
   'Zugriffskontrolle', 1, '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-01-19 08:05:00+00'),
  ('e5100000-0000-4000-8000-000000000103', 'd0000000-0000-0000-0000-000000000630', 'C',
   'Datensicherung und Wiederherstellung', 2, '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-01-19 08:10:00+00'),
  ('e5100000-0000-4000-8000-000000000104', 'd0000000-0000-0000-0000-000000000631', 'A',
   'Governance und Verantwortlichkeiten', 0, '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-03-02 08:00:00+00'),
  ('e5100000-0000-4000-8000-000000000105', 'd0000000-0000-0000-0000-000000000631', 'B',
   'Meldeprozess (Art. 23)', 1, '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-03-02 08:05:00+00')
) AS v(id, audit_id, code, title, sort, by, at)
JOIN audit a ON a.id = v.audit_id::uuid
ON CONFLICT DO NOTHING;

-- -- working papers -----------------------------------------------------------
-- prepared_by / reviewed_by / approved_by:
--   ISO pre-audit: auditor prepares, CISO (lead) reviews, admin approves.
--   NIS2 analysis: CISO (lead) prepares, compliance officer reviews.

INSERT INTO audit_working_paper (id, org_id, audit_id, folder_id, reference, title, objective,
                                 scope, procedure_performed, results, conclusion, status,
                                 prepared_by, prepared_at, reviewed_by, reviewed_at,
                                 approved_by, approved_at, created_at, updated_at)
SELECT v.id::uuid, f.org_id, f.audit_id, f.id, v.ref, v.title, v.objective, v.scope, v.proc,
       v.results, v.concl, v.status,
       v.prep::uuid, v.prep_at::timestamptz, v.rev::uuid, v.rev_at::timestamptz,
       v.appr::uuid, v.appr_at::timestamptz, v.prep_at::timestamptz,
       COALESCE(v.appr_at, v.rev_at, v.prep_at)::timestamptz
FROM (VALUES
  ('e5100000-0000-4000-8000-000000000201', 'e5100000-0000-4000-8000-000000000101', 'A.1',
   'Prüfprogramm ISO 27001 Voraudit',
   'Prüfungsziele, Umfang und Vorgehen festlegen.',
   'Annex-A-Kontrollen der IT-Abteilung.',
   'Risikoorientierte Auswahl der Kontrollen anhand der SoA und der offenen Feststellungen aus 2025.',
   '42 Kontrollen ausgewählt, davon 12 mit Stichprobe.',
   'Prüfprogramm mit der IT-Leitung abgestimmt.',
   'approved',
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', '2026-01-20 15:00:00+00',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-01-21 09:00:00+00',
   'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', '2026-01-21 14:00:00+00'),
  ('e5100000-0000-4000-8000-000000000202', 'e5100000-0000-4000-8000-000000000102', 'B.1',
   'Stichprobe Berechtigungsvergabe und -entzug',
   'Wirksamkeit von A.5.15 bis A.5.18 prüfen.',
   'Eintritte, Wechsel und Austritte Juli bis Dezember 2025.',
   'Zufallsstichprobe von 25 Austritten aus dem HR-Export; Abgleich mit dem Verzeichnisdienst.',
   '23 von 25 Konten binnen zwei Arbeitstagen deaktiviert; zwei nach elf und vierzehn Tagen.',
   'Kontrolle wirksam mit Abweichungen; Feststellung zur Fristüberschreitung beim Entzug.',
   'approved',
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', '2026-01-28 16:00:00+00',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-02-04 10:00:00+00',
   'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', '2026-02-05 11:00:00+00'),
  ('e5100000-0000-4000-8000-000000000203', 'e5100000-0000-4000-8000-000000000103', 'C.1',
   'Backup-Konzept und Wiederherstellungstests',
   'A.8.13 prüfen: Sicherungen vorhanden, getestet, getrennt aufbewahrt.',
   'Rechenzentrum und Cloud-Speicher.',
   'Durchsicht Backup-Konzept, Protokolle der Wiederherstellungstests 2025, Begehung.',
   'Quartalstests durchgeführt; Offline-Kopie nur monatlich.',
   'Kontrolle wirksam.',
   'approved',
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', '2026-02-03 17:00:00+00',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-02-06 09:30:00+00',
   'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', '2026-02-06 15:00:00+00'),
  ('e5100000-0000-4000-8000-000000000204', 'e5100000-0000-4000-8000-000000000104', 'A.1',
   'Governance-Strukturen nach Art. 20',
   'Verantwortung der Leitungsorgane und Schulung nachweisen.',
   'Geschäftsleitung und Informationssicherheitsorganisation.',
   'Interviews mit der Geschäftsleitung, Durchsicht der Geschäftsordnung.',
   'Billigung der Maßnahmen dokumentiert; Schulungsnachweise der Geschäftsleitung fehlen für zwei Mitglieder.',
   NULL,
   'in_review',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-03-10 16:00:00+00',
   NULL, NULL, NULL, NULL),
  ('e5100000-0000-4000-8000-000000000205', 'e5100000-0000-4000-8000-000000000105', 'B.1',
   'Meldeprozess: Fristen 24 h / 72 h / 1 Monat',
   'Fähigkeit zur fristgerechten Meldung erheblicher Sicherheitsvorfälle prüfen.',
   'Incident-Response-Prozess und Meldewege zur zuständigen Behörde.',
   'Workshop mit dem Incident-Team, Nachvollzug zweier Vorfälle aus 2025.',
   'Frühwarnung in beiden Fällen binnen 24 h; Abschlussbericht in einem Fall nach sechs Wochen.',
   'Prozess grundsätzlich geeignet.',
   'needs_revision',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-03-16 17:00:00+00',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-03-18 10:00:00+00',
   NULL, NULL),
  ('e5100000-0000-4000-8000-000000000206', 'e5100000-0000-4000-8000-000000000105', 'B.2',
   'Lieferkette: Meldepflichten in Dienstleisterverträgen',
   'Vertragliche Meldepflichten der wesentlichen IT-Dienstleister prüfen.',
   'Verträge der zehn kritischen Dienstleister.',
   NULL, NULL, NULL,
   'draft',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-03-19 09:00:00+00',
   NULL, NULL, NULL, NULL)
) AS v(id, folder_id, ref, title, objective, scope, proc, results, concl, status,
       prep, prep_at, rev, rev_at, appr, appr_at)
JOIN audit_wp_folder f ON f.id = v.folder_id::uuid
ON CONFLICT DO NOTHING;

-- -- review notes -------------------------------------------------------------

INSERT INTO audit_wp_review_note (id, working_paper_id, section, note_text, severity, status,
                                  created_by, created_at, resolved_by, resolved_at)
SELECT v.id::uuid, wp.id, v.section, v.note, v.severity, v.status, v.by::uuid,
       v.at::timestamptz, v.res_by::uuid, v.res_at::timestamptz
FROM (VALUES
  ('e5100000-0000-4000-8000-000000000301', 'e5100000-0000-4000-8000-000000000202', 'procedure',
   'Auswahlverfahren der Stichprobe ist nicht dokumentiert; ohne Zufallszahl und Grundgesamtheit nicht nachvollziehbar.',
   'requires_action', 'closed', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-01-30 09:00:00+00',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-02-04 09:45:00+00'),
  ('e5100000-0000-4000-8000-000000000302', 'e5100000-0000-4000-8000-000000000203', 'results',
   'Bitte die Aufbewahrungsdauer der Offline-Kopie ergänzen.',
   'informational', 'closed', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-02-05 08:30:00+00',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-02-06 09:15:00+00'),
  ('e5100000-0000-4000-8000-000000000303', 'e5100000-0000-4000-8000-000000000204', 'conclusion',
   'Schlussfolgerung fehlt. Bewertung der fehlenden Schulungsnachweise ergänzen: Feststellung oder Hinweis?',
   'requires_action', 'open', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-03-11 10:00:00+00',
   NULL, NULL),
  ('e5100000-0000-4000-8000-000000000304', 'e5100000-0000-4000-8000-000000000205', 'results',
   'Der verspätete Abschlussbericht widerspricht der Schlussfolgerung „grundsätzlich geeignet". Bitte als Abweichung bewerten.',
   'blocking', 'addressed', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-03-18 09:45:00+00',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-03-19 16:00:00+00')
) AS v(id, wp_id, section, note, severity, status, by, at, res_by, res_at)
JOIN audit_working_paper wp ON wp.id = v.wp_id::uuid
ON CONFLICT DO NOTHING;

INSERT INTO audit_wp_review_note_reply (id, review_note_id, reply_text, created_by, created_at)
SELECT v.id::uuid, n.id, v.reply, v.by::uuid, v.at::timestamptz
FROM (VALUES
  ('e5100000-0000-4000-8000-000000000401', 'e5100000-0000-4000-8000-000000000301',
   'Ergänzt in Abschnitt 3: Grundgesamtheit 214 Austritte, Auswahl per Zufallszahlengenerator, Startwert dokumentiert.',
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', '2026-02-02 14:00:00+00'),
  ('e5100000-0000-4000-8000-000000000402', 'e5100000-0000-4000-8000-000000000302',
   'Ergänzt: zwölf Monate, Rotation über drei Medien.',
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', '2026-02-05 16:00:00+00'),
  ('e5100000-0000-4000-8000-000000000403', 'e5100000-0000-4000-8000-000000000304',
   'Als Abweichung aufgenommen; Schlussfolgerung wird nach Rücksprache mit dem Incident-Team überarbeitet.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-03-19 16:00:00+00')
) AS v(id, note_id, reply, by, at)
JOIN audit_wp_review_note n ON n.id = v.note_id::uuid
ON CONFLICT DO NOTHING;
