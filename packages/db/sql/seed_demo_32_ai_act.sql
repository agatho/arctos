-- =============================================================================
-- ARCTOS demo data seed 32 -- EU AI Act: human oversight log, transparency
-- entries, framework mapping (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   ai_human_oversight_log   oversight log list and the AI system detail
--   ai_transparency_entry    transparency register
--   ai_framework_mapping     framework mapping view (ISO/IEC 42001, NIST AI
--                            RMF, EU AI Act)
--
-- seed_demo_12 creates five AI systems, from minimal to unacceptable risk;
-- nothing recorded how they are overseen or disclosed.
--
-- Values are the ones the API validates against
-- (packages/shared/src/schemas/ai-act.ts). The decision override carries
-- the AI decision, the human decision, the override reason and the number of
-- people affected (columns since migration 0497, OP-350); the other log types
-- have no decisions to record, and the intervention gives no count it could
-- not back up.
--
-- Dates are fixed. Transparency entries for the high-risk systems are
-- published; the chatbot's user notice is published; the unacceptable
-- system has none, since it may not be placed on the market.
--
-- Depends on: seed_demo_00 (personas), seed_demo_12 (AI systems).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e3200000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', true);
SELECT set_config('app.current_user_email', 'demo.dpo@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Dr. Julia Krause', true);

-- -----------------------------------------------------------------------------
-- Human oversight (Art. 14, Art. 26).
-- -----------------------------------------------------------------------------
INSERT INTO ai_human_oversight_log (id, org_id, ai_system_id, log_type, description, risk_level,
                                    action_taken, reviewed_by, reviewed_at, tags,
                                    ai_decision, human_decision, override_reason, affected_count)
SELECT v.id::uuid, s.org_id, s.id, v.ltype, v.descr, v.risk, v.action, v.reviewer::uuid,
       v.at::timestamptz, v.tags::text[], v.ai_dec, v.human_dec, v.reason, v.affected
FROM (VALUES
  ('e3200000-0000-4000-8000-000000000101', 'a1000000-0000-0000-0000-000000000001', 'decision_override',
   'Das System stufte eine Bewerbung wegen einer Luecke im Lebenslauf als ungeeignet ein; die Luecke war eine Elternzeit.',
   'high', 'Bewerbung von der Personalabteilung manuell weitergegeben; Merkmal Lebenslaufluecke zur Pruefung an den Anbieter gemeldet.',
   'a7b8c9d0-e1f2-3456-0123-789abcdef012', '2026-07-08 10:15:00+00', '{bewerbung,ueberstimmung}',
   'Bewerbung ungeeignet: Luecke von 14 Monaten im Lebenslauf',
   'Bewerbung geeignet, an die Fachabteilung weitergegeben',
   'Die Luecke ist eine Elternzeit und kein Eignungsmerkmal.', 1),
  ('e3200000-0000-4000-8000-000000000102', 'a1000000-0000-0000-0000-000000000001', 'bias_review',
   'Quartalspruefung der Vorauswahl nach Geschlecht und Alter fuer Q2/2026.',
   'medium', 'Auswahlquote der Altersgruppe ueber 50 rund 8 Prozentpunkte unter dem Durchschnitt; Ursachenanalyse beauftragt.',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', '2026-07-15 14:00:00+00', '{bias,quartal}', NULL, NULL, NULL, NULL),
  ('e3200000-0000-4000-8000-000000000103', 'a1000000-0000-0000-0000-000000000002', 'monitoring_check',
   'Monatliche Pruefung der Ablehnungsquote und der Stichprobe manuell gepruefter Entscheidungen.',
   'low', 'Keine Auffaelligkeiten; Stichprobe von 40 Entscheidungen bestaetigt.',
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456', '2026-09-30 09:00:00+00', '{monatlich}', NULL, NULL, NULL, NULL),
  ('e3200000-0000-4000-8000-000000000104', 'a1000000-0000-0000-0000-000000000002', 'intervention',
   'Modell nach Datenlieferung mit fehlenden Einkommensangaben angehalten.',
   'critical', 'Automatische Entscheidungen fuer 26 Stunden ausgesetzt, Antraege manuell bearbeitet, Datenlieferung korrigiert.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-08-19 07:40:00+00', '{aussetzung,datenqualitaet}', NULL, NULL, NULL, NULL),
  ('e3200000-0000-4000-8000-000000000105', 'a1000000-0000-0000-0000-000000000003', 'performance_review',
   'Halbjahresauswertung der Weiterleitungen an Mitarbeitende.',
   'low', 'Weiterleitungsquote stabil bei 18 Prozent; Antworten zu Lieferzeiten ueberarbeitet.',
   'a7b8c9d0-e1f2-3456-0123-789abcdef012', '2026-07-01 12:00:00+00', '{halbjahr}', NULL, NULL, NULL, NULL)
) AS v(id, sys, ltype, descr, risk, action, reviewer, at, tags,
        ai_dec, human_dec, reason, affected)
JOIN ai_system s ON s.id = v.sys::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Transparency (Art. 49 registration, Art. 50 information duties).
-- -----------------------------------------------------------------------------
INSERT INTO ai_transparency_entry (id, org_id, ai_system_id, entry_type, title, content, audience,
                                   published_at, status, tags, public_url, registration_ref,
                                   published_by)
SELECT v.id::uuid, s.org_id, s.id, v.etype, v.title, v.content, v.audience, v.at::timestamptz,
       v.status, v.tags::text[], NULL, v.reg, v.by::uuid
FROM (VALUES
  ('e3200000-0000-4000-8000-000000000201', 'a1000000-0000-0000-0000-000000000001', 'eu_database_registration',
   'Registrierung Bewerbermanagement', 'Eintrag in der EU-Datenbank fuer Hochrisiko-KI-Systeme nach Art. 49.',
   'Aufsichtsbehoerden', '2026-03-02 09:00:00+00', 'published', '{art49}', 'EU-DB-REG-0001', 'd0e1f2a3-b4c5-6789-3456-abcdef012345'),
  ('e3200000-0000-4000-8000-000000000202', 'a1000000-0000-0000-0000-000000000001', 'user_notification',
   'Hinweis fuer Bewerberinnen und Bewerber',
   'Ihre Unterlagen werden mit Unterstuetzung eines KI-Systems vorausgewaehlt. Jede Ablehnung wird von einer Person geprueft; Sie koennen eine Begruendung verlangen.',
   'Bewerberinnen und Bewerber', '2026-03-02 09:00:00+00', 'published', '{art50,art86}', NULL, 'd0e1f2a3-b4c5-6789-3456-abcdef012345'),
  ('e3200000-0000-4000-8000-000000000203', 'a1000000-0000-0000-0000-000000000002', 'eu_database_registration',
   'Registrierung Kreditwuerdigkeitsbewertung', 'Eintrag nach Art. 49 vorbereitet, Freigabe durch die Geschaeftsleitung ausstehend.',
   'Aufsichtsbehoerden', NULL, 'draft', '{art49}', NULL, NULL),
  ('e3200000-0000-4000-8000-000000000204', 'a1000000-0000-0000-0000-000000000003', 'user_notification',
   'Hinweis im Kundenservice-Chat',
   'Sie chatten mit einem KI-Assistenten. Sie koennen jederzeit eine Mitarbeiterin oder einen Mitarbeiter verlangen.',
   'Kundinnen und Kunden', '2025-11-17 08:00:00+00', 'updated', '{art50}', NULL, 'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e3200000-0000-4000-8000-000000000205', 'a1000000-0000-0000-0000-000000000003', 'marking_labeling',
   'Kennzeichnung erzeugter Antworten', 'Vom Assistenten erzeugte Texte tragen den Vermerk „automatisch erstellt“.',
   'Kundinnen und Kunden', '2025-11-17 08:00:00+00', 'published', '{art50}', NULL, 'a7b8c9d0-e1f2-3456-0123-789abcdef012')
) AS v(id, sys, etype, title, content, audience, at, status, tags, reg, by)
JOIN ai_system s ON s.id = v.sys::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Framework mapping.
-- -----------------------------------------------------------------------------
INSERT INTO ai_framework_mapping (id, org_id, control_reference, control_title, framework,
                                  ai_act_article, implementation_status, evidence_ids, notes, tags)
SELECT v.id::uuid, o.id, v.ref, v.title, v.fw, v.art, v.status, '[]'::jsonb, v.notes, v.tags::text[]
FROM (VALUES
  ('e3200000-0000-4000-8000-000000000301', '5.2',     'KI-Leitlinie',                                     'iso_42001',   'Art. 4',  'implemented', NULL, '{governance}'),
  ('e3200000-0000-4000-8000-000000000302', '6.1.4',   'Folgenabschaetzung fuer KI-Systeme',               'iso_42001',   'Art. 27', 'in_progress', 'Vorlage fuer die Grundrechte-Folgenabschaetzung in Abstimmung.', '{risiko}'),
  ('e3200000-0000-4000-8000-000000000303', 'A.6.2.6', 'Betrieb und Ueberwachung von KI-Systemen',         'iso_42001',   'Art. 26', 'implemented', NULL, '{betrieb}'),
  ('e3200000-0000-4000-8000-000000000304', 'GOVERN 1.1', 'Rechtliche Anforderungen sind bekannt und dokumentiert', 'nist_ai_rmf', 'Art. 9', 'implemented', NULL, '{governance}'),
  ('e3200000-0000-4000-8000-000000000305', 'MEASURE 2.11', 'Fairness und Verzerrungen werden bewertet',   'nist_ai_rmf', 'Art. 10', 'in_progress', 'Quartalspruefung nur fuer das Bewerbermanagement eingerichtet.', '{bias}'),
  ('e3200000-0000-4000-8000-000000000306', 'Art. 14', 'Menschliche Aufsicht',                             'eu_ai_act',   'Art. 14', 'implemented', NULL, '{aufsicht}'),
  ('e3200000-0000-4000-8000-000000000307', 'Art. 12', 'Aufzeichnungspflichten',                           'eu_ai_act',   'Art. 12', 'in_progress', 'Protokolle des Bewertungsmodells werden nur 30 Tage aufbewahrt.', '{protokolle}'),
  ('e3200000-0000-4000-8000-000000000308', 'Art. 5',  'Verbotene Praktiken',                              'eu_ai_act',   'Art. 5',  'not_started', 'Emotionserkennung am Arbeitsplatz ist abzuschalten, Pruefung laeuft.', '{verbot}')
) AS v(id, ref, title, fw, art, status, notes, tags)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;
