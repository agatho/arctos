-- =============================================================================
-- ARCTOS demo data seed 26 -- supplier due-diligence questionnaires (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   questionnaire_template   8 API routes: designer, publish, invite, portal
--   questionnaire_section    7
--   questionnaire_question   5
--   dd_response              4  session results, portal resume, scoring
--
-- plus dd_session, which the measurement counts as seeded only because a
-- migration names it, and which held no row either.
--
-- One published template in three sections, built the way the designer and
-- the publish route build it: options carry value, labelDe, labelEn and
-- score (questionOptionSchema); max_score is the best achievable option
-- score; publishing raised the version from 1 to 2 and stored the sum of
-- max_score as total_max_score. Response scores follow the portal's
-- responses route (choice: sum of chosen option scores; yes_no: the score of
-- option "yes" or "no"); a submitted session's totals follow the submit
-- route; progress is answered / required, rounded.
--
-- Sessions are NOT portal credentials. The portal finds a session only by
-- access_token_hash (auth_resolve_dd_session_token); every session here
-- leaves it NULL and carries a placeholder in access_token, so none can be
-- opened from outside -- this file is published, and a known token would be
-- a usable link on every deployed demo. For the same reason no
-- vendor_due_diligence row is created: the legacy submit route matches that
-- table's access_token in plaintext. The one link to due diligence is the
-- existing, token-less completed review of seed_demo_04.
--
-- No question requires evidence and dd_evidence stays empty: an evidence row
-- points at an uploaded file, and a row without its file is a broken
-- download, not demo data.
--
-- Dates are fixed. Against 2026-10-20: one session submitted, one in
-- progress with a reminder sent, one invited, one expired unanswered.
--
-- Depends on: seed_demo_00 (tenant, personas), seed_demo_04 (vendors, the
-- completed due diligence).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e2600000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', true);
SELECT set_config('app.current_user_email', 'demo.contracts@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Michael Hoffmann', true);

-- -----------------------------------------------------------------------------
-- Template, sections, questions.
-- -----------------------------------------------------------------------------
INSERT INTO questionnaire_template (id, org_id, name, description, version, status,
                                    target_tier, target_topics, is_default,
                                    total_max_score, estimated_minutes, created_by)
SELECT 'e2600000-0000-4000-8000-000000000001', o.id,
       'Lieferanten-Sicherheitsbewertung',
       'Standardfragebogen fuer Lieferanten mit Zugriff auf Systeme oder personenbezogene Daten.',
       2, 'published', 'critical', ARRAY['isms', 'dpms', 'bcms'], true, 55, 45,
       'f6a7b8c9-d0e1-2345-f012-6789abcdef01'
FROM organization o WHERE o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

INSERT INTO questionnaire_section (id, template_id, title_de, title_en, description_de,
                                   description_en, sort_order, weight)
SELECT v.id::uuid, t.id, v.de, v.en, v.dde, v.den, v.ord, v.weight
FROM (VALUES
  ('e2600000-0000-4000-8000-000000000011', 'Informationssicherheit', 'Information security',
   'Organisation und Technik der Informationssicherheit.', 'How information security is organised and implemented.', 0, 1.5),
  ('e2600000-0000-4000-8000-000000000012', 'Datenschutz', 'Data protection',
   'Verarbeitung personenbezogener Daten im Auftrag.', 'Processing of personal data on our behalf.', 1, 1.0),
  ('e2600000-0000-4000-8000-000000000013', 'Geschaeftskontinuitaet', 'Business continuity',
   'Vorsorge fuer Ausfaelle und Wiederanlauf.', 'Preparedness for outages and recovery.', 2, 1.0)
) AS v(id, de, en, dde, den, ord, weight)
JOIN questionnaire_template t ON t.id = 'e2600000-0000-4000-8000-000000000001'
ON CONFLICT (id) DO NOTHING;

INSERT INTO questionnaire_question (id, section_id, question_type, question_de, question_en,
                                    help_text_de, help_text_en, options, is_required,
                                    is_evidence_required, weight, max_score, sort_order)
SELECT v.id::uuid, s.id, v.qtype::question_type, v.de, v.en, v.hde, v.hen,
       v.opts::jsonb, true, false, 1.0, v.max, v.ord
FROM (VALUES
  ('e2600000-0000-4000-8000-000000000101', 'e2600000-0000-4000-8000-000000000011', 'yes_no',
   'Betreiben Sie ein zertifiziertes Informationssicherheits-Managementsystem (z. B. ISO/IEC 27001)?',
   'Do you operate a certified information security management system (e.g. ISO/IEC 27001)?',
   'Bitte Geltungsbereich und Gueltigkeit des Zertifikats im Freitext der letzten Frage nennen.',
   'Please state the certificate''s scope and validity in the free text of the last question.',
   '[{"value":"yes","labelDe":"Ja","labelEn":"Yes","score":10},{"value":"no","labelDe":"Nein","labelEn":"No","score":0}]', 10, 0),
  ('e2600000-0000-4000-8000-000000000102', 'e2600000-0000-4000-8000-000000000011', 'single_choice',
   'Wie oft werden Ihre Systeme auf Schwachstellen geprueft?',
   'How often are your systems scanned for vulnerabilities?', NULL, NULL,
   '[{"value":"monthly","labelDe":"Monatlich oder oefter","labelEn":"Monthly or more often","score":10},{"value":"quarterly","labelDe":"Quartalsweise","labelEn":"Quarterly","score":6},{"value":"yearly","labelDe":"Jaehrlich","labelEn":"Yearly","score":3},{"value":"never","labelDe":"Nicht regelmaessig","labelEn":"Not regularly","score":0}]', 10, 1),
  ('e2600000-0000-4000-8000-000000000103', 'e2600000-0000-4000-8000-000000000011', 'multi_choice',
   'Welche Massnahmen zur Zugriffskontrolle setzen Sie ein?',
   'Which access control measures do you use?', NULL, NULL,
   '[{"value":"mfa","labelDe":"Mehr-Faktor-Anmeldung","labelEn":"Multi-factor authentication","score":4},{"value":"pam","labelDe":"Verwaltung privilegierter Zugaenge","labelEn":"Privileged access management","score":3},{"value":"rbac","labelDe":"Rollenbasierte Berechtigungen","labelEn":"Role-based permissions","score":3}]', 10, 2),
  ('e2600000-0000-4000-8000-000000000104', 'e2600000-0000-4000-8000-000000000011', 'date',
   'Wann fand der letzte externe Penetrationstest statt?',
   'When did the last external penetration test take place?', NULL, NULL, '[]', 0, 3),
  ('e2600000-0000-4000-8000-000000000105', 'e2600000-0000-4000-8000-000000000012', 'yes_no',
   'Haben Sie einen Datenschutzbeauftragten benannt?',
   'Have you appointed a data protection officer?', NULL, NULL,
   '[{"value":"yes","labelDe":"Ja","labelEn":"Yes","score":5},{"value":"no","labelDe":"Nein","labelEn":"No","score":0}]', 5, 0),
  ('e2600000-0000-4000-8000-000000000106', 'e2600000-0000-4000-8000-000000000012', 'single_choice',
   'Wo werden unsere Daten verarbeitet?',
   'Where is our data processed?', NULL, NULL,
   '[{"value":"eu","labelDe":"Ausschliesslich in der EU/im EWR","labelEn":"Only in the EU/EEA","score":10},{"value":"adequacy","labelDe":"Auch in Laendern mit Angemessenheitsbeschluss","labelEn":"Also in countries with an adequacy decision","score":7},{"value":"third_country","labelDe":"Auch in sonstigen Drittlaendern","labelEn":"Also in other third countries","score":2}]', 10, 1),
  ('e2600000-0000-4000-8000-000000000107', 'e2600000-0000-4000-8000-000000000012', 'text',
   'Nennen Sie Ihre Unterauftragsverarbeiter mit Sitz und Leistung.',
   'List your sub-processors with location and service.', NULL, NULL, '[]', 0, 2),
  ('e2600000-0000-4000-8000-000000000108', 'e2600000-0000-4000-8000-000000000013', 'yes_no',
   'Gibt es einen Notfallplan, der in den letzten zwoelf Monaten geuebt wurde?',
   'Is there a contingency plan that was exercised in the last twelve months?', NULL, NULL,
   '[{"value":"yes","labelDe":"Ja","labelEn":"Yes","score":10},{"value":"no","labelDe":"Nein","labelEn":"No","score":0}]', 10, 0),
  ('e2600000-0000-4000-8000-000000000109', 'e2600000-0000-4000-8000-000000000013', 'number',
   'Welche Wiederherstellungszeit (RTO) sichern Sie in Stunden zu?',
   'Which recovery time objective (RTO) do you commit to, in hours?', NULL, NULL, '[]', 0, 1)
) AS v(id, section, qtype, de, en, hde, hen, opts, max, ord)
JOIN questionnaire_section s ON s.id = v.section::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Sessions. access_token is a placeholder and access_token_hash stays NULL:
-- see the header, none of these can be opened through the portal.
-- -----------------------------------------------------------------------------
INSERT INTO dd_session (id, org_id, vendor_id, due_diligence_id, template_id, template_version,
                        access_token, token_expires_at, token_used_at, status, language,
                        progress_percent, total_score, max_possible_score, submitted_at,
                        invited_at, last_reminder_at, supplier_email, supplier_name,
                        created_by)
SELECT v.id::uuid, ven.org_id, ven.id,
       (SELECT d.id FROM vendor_due_diligence d WHERE d.id = v.dd::uuid),
       t.id, t.version, 'seeded-demo-session-without-portal-access-' || v.n,
       v.expires::timestamptz, v.used::timestamptz, v.status::dd_session_status, 'de',
       v.progress, v.total, v.max_score, v.submitted::timestamptz,
       v.invited::timestamptz, v.reminded::timestamptz, v.email, ven.name,
       'f6a7b8c9-d0e1-2345-f012-6789abcdef01'
FROM (VALUES
  ('e2600000-0000-4000-8000-000000000201', 1, 'd0000000-0000-0000-0000-000000000701', 'd0000000-0000-0000-0000-000000000730',
   'submitted', '2025-12-31 23:00:00+00', '2025-12-19 15:40:00+00', 100, 51, 55, '2025-12-19 15:40:00+00',
   '2025-12-01 09:00:00+00', NULL, 'security@cloudnova.example'),
  ('e2600000-0000-4000-8000-000000000202', 2, 'd0000000-0000-0000-0000-000000000703', NULL,
   'in_progress', '2026-11-05 23:00:00+00', NULL, 56, NULL, NULL, NULL,
   '2026-10-05 09:00:00+00', '2026-10-15 07:00:00+00', 'dsb@paypilot.example'),
  ('e2600000-0000-4000-8000-000000000203', 3, 'd0000000-0000-0000-0000-000000000702', NULL,
   'invited', '2026-11-16 23:00:00+00', NULL, 0, NULL, NULL, NULL,
   '2026-10-16 09:00:00+00', NULL, 'compliance@salestech.example'),
  ('e2600000-0000-4000-8000-000000000204', 4, 'd0000000-0000-0000-0000-000000000704', NULL,
   'expired', '2026-09-01 23:00:00+00', NULL, 0, NULL, NULL, NULL,
   '2026-08-01 09:00:00+00', '2026-08-25 07:00:00+00', 'info@floorclean.example')
) AS v(id, n, vendor, dd, status, expires, used, progress, total, max_score, submitted,
       invited, reminded, email)
JOIN vendor ven ON ven.id = v.vendor::uuid
JOIN questionnaire_template t ON t.id = 'e2600000-0000-4000-8000-000000000001'
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Responses with the scores the responses route computes.
--   submitted:   10 + 6 + 10 + 0 + 5 + 10 + 0 + 10 + 0 = 51 of 55
--   in progress: 5 of 9 required questions answered -> 56 %
-- -----------------------------------------------------------------------------
INSERT INTO dd_response (id, session_id, question_id, answer_text, answer_choice,
                         answer_number, answer_date, answer_boolean, score)
SELECT v.id::uuid, s.id, q.id, v.txt, v.choice::text[], v.num, v.dt::date, v.bool, v.score
FROM (VALUES
  ('e2600000-0000-4000-8000-000000000301', 'e2600000-0000-4000-8000-000000000201', 'e2600000-0000-4000-8000-000000000101', NULL, NULL, NULL, NULL, true, 10),
  ('e2600000-0000-4000-8000-000000000302', 'e2600000-0000-4000-8000-000000000201', 'e2600000-0000-4000-8000-000000000102', NULL, '{quarterly}', NULL, NULL, NULL, 6),
  ('e2600000-0000-4000-8000-000000000303', 'e2600000-0000-4000-8000-000000000201', 'e2600000-0000-4000-8000-000000000103', NULL, '{mfa,pam,rbac}', NULL, NULL, NULL, 10),
  ('e2600000-0000-4000-8000-000000000304', 'e2600000-0000-4000-8000-000000000201', 'e2600000-0000-4000-8000-000000000104', NULL, NULL, NULL, '2025-09-15', NULL, NULL),
  ('e2600000-0000-4000-8000-000000000305', 'e2600000-0000-4000-8000-000000000201', 'e2600000-0000-4000-8000-000000000105', NULL, NULL, NULL, NULL, true, 5),
  ('e2600000-0000-4000-8000-000000000306', 'e2600000-0000-4000-8000-000000000201', 'e2600000-0000-4000-8000-000000000106', NULL, '{eu}', NULL, NULL, NULL, 10),
  ('e2600000-0000-4000-8000-000000000307', 'e2600000-0000-4000-8000-000000000201', 'e2600000-0000-4000-8000-000000000107',
   'Colocation-Anbieter, Rechenzentrum Frankfurt (Stellplatz und Strom); zweites eigenes Rechenzentrum in Basel (Sicherungskopien).', NULL, NULL, NULL, NULL, NULL),
  ('e2600000-0000-4000-8000-000000000308', 'e2600000-0000-4000-8000-000000000201', 'e2600000-0000-4000-8000-000000000108', NULL, NULL, NULL, NULL, true, 10),
  ('e2600000-0000-4000-8000-000000000309', 'e2600000-0000-4000-8000-000000000201', 'e2600000-0000-4000-8000-000000000109', NULL, NULL, 4, NULL, NULL, NULL),
  ('e2600000-0000-4000-8000-000000000311', 'e2600000-0000-4000-8000-000000000202', 'e2600000-0000-4000-8000-000000000101', NULL, NULL, NULL, NULL, true, 10),
  ('e2600000-0000-4000-8000-000000000312', 'e2600000-0000-4000-8000-000000000202', 'e2600000-0000-4000-8000-000000000102', NULL, '{yearly}', NULL, NULL, NULL, 3),
  ('e2600000-0000-4000-8000-000000000313', 'e2600000-0000-4000-8000-000000000202', 'e2600000-0000-4000-8000-000000000103', NULL, '{mfa}', NULL, NULL, NULL, 4),
  ('e2600000-0000-4000-8000-000000000315', 'e2600000-0000-4000-8000-000000000202', 'e2600000-0000-4000-8000-000000000105', NULL, NULL, NULL, NULL, true, 5),
  ('e2600000-0000-4000-8000-000000000316', 'e2600000-0000-4000-8000-000000000202', 'e2600000-0000-4000-8000-000000000106', NULL, '{third_country}', NULL, NULL, NULL, 2)
) AS v(id, sess, question, txt, choice, num, dt, bool, score)
JOIN dd_session s ON s.id = v.sess::uuid
JOIN questionnaire_question q ON q.id = v.question::uuid
-- Bare: (session_id, question_id) is unique as well, and an answer given
-- through the portal must not make a re-run fail.
ON CONFLICT DO NOTHING;
