-- =============================================================================
-- ARCTOS demo data seed 57 -- SOX / ICFR for fiscal year 2026 (OP-407)
--
-- The SOX page concludes ICFR from controls that carry a financial
-- statement assertion. No demo control carried one, so the page showed
-- "no relevant controls". This seed adds five controls of the financial
-- close with their assertions and the evidence of the year:
--
--   control              five finance controls with assertions
--   control_test         design and operating tests 2026
--   sox_walkthrough      two walkthroughs 2026
--   control_deficiency   one significant deficiency (open)
--   sox_scoping          scope 2026 (draft)
--
-- Result on the page: one control untested, one deficient with a classified
-- significant deficiency, three effective -> "conclusion not yet possible".
--
-- Depends on: seed_demo_00_platform (organisation, user).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);

INSERT INTO control (id, org_id, title, description, control_type, frequency,
  automation_level, status, owner_id, department, assertions, created_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.title, v.descr,
       v.ctype::control_type, v.freq::control_freq, v.auto::automation_level,
       v.status::control_status, '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
       'Finanzen', v.assertions::text[], '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('d0000000-0000-0000-0000-000000040701', 'Vier-Augen-Freigabe von Zahlungen',
   'Zahlungen ab 10.000 EUR werden im Zahlungsverkehrssystem von einer zweiten berechtigten Person freigegeben.',
   'preventive', 'event_driven', 'semi_automated', 'effective',
   '{existence,accuracy,fraud_prevention}'),
  ('d0000000-0000-0000-0000-000000040702', 'Monatliche Bankabstimmung',
   'Alle Bankkonten werden monatlich mit dem Hauptbuch abgestimmt; Differenzen werden geklärt und dokumentiert.',
   'detective', 'monthly', 'manual', 'effective',
   '{completeness,existence}'),
  ('d0000000-0000-0000-0000-000000040703', 'Abgrenzung von Umsatzerlösen zum Monatsende',
   'Lieferungen der letzten fünf Arbeitstage werden auf Periodenzuordnung geprüft.',
   'detective', 'monthly', 'manual', 'implemented',
   '{completeness,presentation}'),
  ('d0000000-0000-0000-0000-000000040704', 'Wertberichtigung auf Forderungen',
   'Die Einzel- und Pauschalwertberichtigung wird quartalsweise anhand der Altersstruktur berechnet und vom Leiter Rechnungswesen freigegeben.',
   'detective', 'quarterly', 'manual', 'effective',
   '{valuation}'),
  ('d0000000-0000-0000-0000-000000040705', 'Berechtigungen im Hauptbuch',
   'Buchungsberechtigungen im ERP-Hauptbuch werden quartalsweise rezertifiziert; Funktionstrennung zwischen Erfassen und Freigeben.',
   'preventive', 'quarterly', 'semi_automated', 'effective',
   '{obligations_and_rights,safeguarding_of_assets}')
) AS v(id, title, descr, ctype, freq, auto, status, assertions)
ON CONFLICT (id) DO NOTHING;

INSERT INTO control_test (id, org_id, control_id, test_type, status, tod_result,
  toe_result, tester_id, test_date, sample_size, sample_description,
  conclusion, created_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.control_id::uuid,
       v.ttype::test_type, 'completed'::test_status, v.tod::test_result, v.toe::test_result,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf', v.tdate::date, v.n, v.sample,
       v.conclusion, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('d0000000-0000-0000-0000-000000040711', 'd0000000-0000-0000-0000-000000040701',
   'operating_effectiveness', NULL, 'effective', '2026-05-12', 25,
   '25 Zahlungen über 10.000 EUR aus Q1 2026, Zufallsauswahl',
   'Alle 25 Zahlungen wurden von einer zweiten berechtigten Person freigegeben.'),
  ('d0000000-0000-0000-0000-000000040712', 'd0000000-0000-0000-0000-000000040702',
   'design_effectiveness', 'effective', NULL, '2026-02-20', 1,
   'Abstimmungsprozess und Vorlage',
   'Vorlage und Ablauf decken alle Konten ab; Differenzen werden nachverfolgt.'),
  ('d0000000-0000-0000-0000-000000040713', 'd0000000-0000-0000-0000-000000040702',
   'operating_effectiveness', NULL, 'effective', '2026-06-18', 6,
   'Abstimmungen Januar bis Juni 2026',
   'Alle sechs Abstimmungen fristgerecht erstellt und freigegeben.'),
  ('d0000000-0000-0000-0000-000000040714', 'd0000000-0000-0000-0000-000000040704',
   'operating_effectiveness', NULL, 'partially_effective', '2026-07-08', 2,
   'Wertberichtigungen Q1 und Q2 2026',
   'Q2-Berechnung ohne dokumentierte Freigabe; Altersstruktur nicht mit der Debitorenliste abgestimmt.'),
  ('d0000000-0000-0000-0000-000000040715', 'd0000000-0000-0000-0000-000000040705',
   'design_effectiveness', 'effective', NULL, '2026-03-04', 1,
   'Rollenkonzept Hauptbuch',
   'Das Rollenkonzept trennt Erfassen und Freigeben.'),
  ('d0000000-0000-0000-0000-000000040716', 'd0000000-0000-0000-0000-000000040705',
   'operating_effectiveness', NULL, 'effective', '2026-07-15', 1,
   'Rezertifizierung Juni 2026',
   'Rezertifizierung vollständig; zwei entzogene Berechtigungen nachvollziehbar.')
) AS v(id, control_id, ttype, tod, toe, tdate, n, sample, conclusion)
WHERE EXISTS (SELECT 1 FROM control c WHERE c.id = v.control_id::uuid)
ON CONFLICT (id) DO NOTHING;

INSERT INTO sox_walkthrough (id, org_id, control_id, fiscal_year, narrative,
  procedures, evidence_description, control_design_effective, performed_by,
  performed_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.control_id::uuid,
       2026, v.narrative, v.procedures, v.evidence, true,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf', v.at::timestamptz
FROM (VALUES
  ('d0000000-0000-0000-0000-000000040721', 'd0000000-0000-0000-0000-000000040701',
   'Eine Zahlung über 48.000 EUR von der Anforderung bis zur Ausführung verfolgt.',
   'Befragung Zahlungsverkehr, Einsicht in den Freigabe-Workflow, Nachvollzug der Berechtigungen.',
   'Screenshot Freigabeprotokoll, Berechtigungsliste Zahlungsverkehr',
   '2026-02-10 10:00+01'),
  ('d0000000-0000-0000-0000-000000040722', 'd0000000-0000-0000-0000-000000040704',
   'Berechnung der Wertberichtigung zum 31.03.2026 nachvollzogen.',
   'Befragung Rechnungswesen, Nachrechnung der Pauschalwertberichtigung.',
   'Berechnungsdatei Q1, Altersstrukturliste',
   '2026-04-14 14:00+02')
) AS v(id, control_id, narrative, procedures, evidence, at)
WHERE EXISTS (SELECT 1 FROM control c WHERE c.id = v.control_id::uuid)
ON CONFLICT (id) DO NOTHING;

INSERT INTO control_deficiency (id, org_id, control_id, title, description,
  classification, root_cause_method, root_cause, remediation_plan,
  remediation_responsible, remediation_deadline, remediation_status, created_by)
SELECT 'd0000000-0000-0000-0000-000000040731'::uuid,
       'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       'd0000000-0000-0000-0000-000000040704'::uuid,
       'Wertberichtigung Q2 ohne Freigabe',
       'Die Berechnung zum 30.06.2026 wurde ohne dokumentierte Freigabe gebucht; die Altersstruktur war nicht mit der Debitorenliste abgestimmt.',
       'significant_deficiency', 'five_why',
       'Vertretungsregelung für die Freigabe fehlte während der Urlaubszeit.',
       'Vertretung festlegen, Freigabe im Buchungsworkflow erzwingen, Abstimmung der Altersstruktur in die Checkliste aufnehmen.',
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'::uuid, DATE '2026-11-30', 'in_progress',
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
WHERE EXISTS (SELECT 1 FROM control c
               WHERE c.id = 'd0000000-0000-0000-0000-000000040704')
ON CONFLICT (id) DO NOTHING;

INSERT INTO sox_scoping (id, org_id, fiscal_year, currency, status,
  scoped_locations, scoped_accounts, scoped_assertions, materiality_threshold,
  created_by)
VALUES ('d0000000-0000-0000-0000-000000040741',
        'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 2026, 'EUR', 'draft',
        '["Hauptsitz"]',
        '["Umsatzerlöse", "Forderungen aus Lieferungen und Leistungen", "Bankguthaben", "Verbindlichkeiten aus Lieferungen und Leistungen"]',
        '["completeness", "existence", "accuracy", "valuation", "presentation"]',
        500000, '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT DO NOTHING;
