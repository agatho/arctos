-- =============================================================================
-- ARCTOS demo data seed 31 -- Tax compliance management: the seven basic
-- elements, tax risks, ICFR controls, the GoBD archive register, tax audit
-- preparation (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured all five tables as read by the
-- product and written by no seed; the Tax CMS dashboard and its lists
-- opened empty.
--
-- Values are the ones the API validates against
-- (packages/shared/src/schemas/tax-cms.ts). The seven elements follow the
-- seven basic elements of a compliance management system (element numbers
-- 1 to 7, one per element type), the order the schema's elementNumber range
-- encodes.
--
-- The GoBD archive register describes archived documents; it does not hold
-- them. hash_value stays empty: a checksum of a document that does not exist
-- would be a fabricated proof of integrity. The retention end is 31 December
-- of tax year + retention years, the usual reading of the retention rules;
-- the create route stores what it is given and derives nothing.
--
-- Dates are fixed. Against 2026-10-20: an external tax audit in fieldwork
-- with open items and a first finding, a VAT special audit in preparation.
-- Authorities are named by function.
--
-- Depends on: seed_demo_00 (tenant, personas).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING (each code column is unique
-- per org as well, hence the bare clause).
-- Deterministic ids: e3100000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', true);
SELECT set_config('app.current_user_email', 'demo.compliance@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Thomas Schmidt', true);

-- -----------------------------------------------------------------------------
-- The seven basic elements.
-- -----------------------------------------------------------------------------
INSERT INTO tax_cms_element (id, org_id, element_code, element_number, name, description,
                             element_type, requirements, maturity_level, maturity_justification,
                             responsible_id, last_assessed_at, next_assessment_date, status)
SELECT v.id::uuid, o.id, v.code, v.num, v.name, v.descr, v.etype, v.req::jsonb, v.maturity,
       v.why, 'd4e5f6a7-b8c9-0123-def0-456789abcdef', timestamptz '2026-06-15 10:00:00+00',
       date '2027-06-15', v.status
FROM (VALUES
  ('e3100000-0000-4000-8000-000000000101', 'TCMS-01', 1, 'Steuerliche Compliance-Kultur', 'Haltung der Leitung zu steuerlichen Pflichten.', 'culture',
   '[{"requirementId":"K1","description":"Leitbild nennt steuerliche Pflichten","status":"done","evidence":"Verhaltenskodex 2025"}]', 4, 'Leitbild verabschiedet und kommuniziert.', 'effective'),
  ('e3100000-0000-4000-8000-000000000102', 'TCMS-02', 2, 'Steuerliche Compliance-Ziele', 'Messbare Ziele, z. B. fristgerechte Erklaerungen.', 'goals',
   '[{"requirementId":"Z1","description":"Ziele je Steuerart festgelegt","status":"done"}]', 3, NULL, 'implemented'),
  ('e3100000-0000-4000-8000-000000000103', 'TCMS-03', 3, 'Steuerliche Risiken', 'Erfassung und Bewertung steuerlicher Risiken.', 'risks',
   '[{"requirementId":"R1","description":"Risikoinventar je Steuerart","status":"done"},{"requirementId":"R2","description":"Jaehrliche Neubewertung","status":"open"}]', 3, 'Inventar vorhanden, Neubewertung 2026 laeuft.', 'in_progress'),
  ('e3100000-0000-4000-8000-000000000104', 'TCMS-04', 4, 'Steuerliches Compliance-Programm', 'Kontrollen und Arbeitsanweisungen.', 'program',
   '[{"requirementId":"P1","description":"Kontrollen fuer Umsatzsteuer und Lohnsteuer","status":"done"},{"requirementId":"P2","description":"Kontrollen fuer Verrechnungspreise","status":"open"}]', 2, 'Verrechnungspreise noch ohne Kontrolle.', 'needs_improvement'),
  ('e3100000-0000-4000-8000-000000000105', 'TCMS-05', 5, 'Organisation', 'Rollen, Verantwortlichkeiten, Vertretung.', 'org_structure',
   '[{"requirementId":"O1","description":"Steuerfunktion mit Vertretung besetzt","status":"done"}]', 4, NULL, 'effective'),
  ('e3100000-0000-4000-8000-000000000106', 'TCMS-06', 6, 'Kommunikation', 'Informationswege zu steuerlich relevanten Sachverhalten.', 'communication',
   '[{"requirementId":"C1","description":"Meldeweg fuer steuerlich relevante Vorgaenge","status":"open"}]', 1, 'Meldeweg nur fuer Umsatzsteuer eingerichtet.', 'in_progress'),
  ('e3100000-0000-4000-8000-000000000107', 'TCMS-07', 7, 'Ueberwachung und Verbesserung', 'Pruefung der Wirksamkeit, Abstellung von Maengeln.', 'monitoring',
   '[]', 0, NULL, 'not_started')
) AS v(id, code, num, name, descr, etype, req, maturity, why, status)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Tax risks.
-- -----------------------------------------------------------------------------
INSERT INTO tax_risk (id, org_id, risk_code, title, description, tax_type, risk_category,
                      jurisdiction, affected_entities, likelihood, financial_exposure, impact,
                      risk_level, treatment_strategy, treatment_plan, controls, legal_basis,
                      hgb91_reference, owner_id, review_date, status)
SELECT v.id::uuid, o.id, v.code, v.title, v.descr, v.ttype, v.cat, 'DE', '[]'::jsonb,
       v.lik, v.exposure, v.imp, v.lvl, v.strat, v.plan, v.ctl::jsonb, v.basis, v.hgb91,
       'd4e5f6a7-b8c9-0123-def0-456789abcdef', v.review::date, v.status
FROM (VALUES
  ('e3100000-0000-4000-8000-000000000201', 'TAX-R-001', 'Vorsteuerabzug aus fehlerhaften Rechnungen',
   'Eingangsrechnungen ohne alle Pflichtangaben werden gebucht.', 'vat', 'process', 'medium', 120000, 'medium', 'medium',
   'mitigate', 'Pflichtangaben in der Rechnungspruefung automatisch pruefen.',
   '[{"controlId":"TAX-C-001","description":"Pruefung der Pflichtangaben","effectiveness":"partially_effective"}]', '§ 15 UStG, § 14 UStG', false, '2027-01-31', 'treated'),
  ('e3100000-0000-4000-8000-000000000202', 'TAX-R-002', 'Verrechnungspreise ohne aktuelle Dokumentation',
   'Leistungsbeziehungen zwischen den Gesellschaften sind teilweise nicht dokumentiert.', 'transfer_pricing', 'reporting', 'high', 450000, 'high', 'high',
   'mitigate', 'Verrechnungspreisdokumentation fuer 2025 bis Ende Q1/2027 erstellen.', '[]', '§ 90 Abs. 3 AO', true, '2026-12-31', 'assessed'),
  ('e3100000-0000-4000-8000-000000000203', 'TAX-R-003', 'Verspaetete Lohnsteuer-Anmeldungen',
   'Abhaengigkeit von einem externen Abrechnungsdienstleister.', 'payroll_tax', 'compliance', 'low', 15000, 'low', 'low',
   'accept', NULL, '[]', '§ 41a EStG', false, '2027-03-31', 'accepted'),
  ('e3100000-0000-4000-8000-000000000204', 'TAX-R-004', 'Aenderung der Regeln zur E-Rechnung',
   'Pflicht zur elektronischen Rechnung im Inland erfordert Umstellung der Eingangsverarbeitung.', 'vat', 'legal_change', 'very_high', 60000, 'medium', 'high',
   'mitigate', 'Eingangskanal fuer strukturierte Rechnungen einrichten.', '[]', '§ 14 UStG', false, '2026-11-30', 'identified')
) AS v(id, code, title, descr, ttype, cat, lik, exposure, imp, lvl, strat, plan, ctl, basis, hgb91, review, status)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- ICFR controls with a tax link.
-- -----------------------------------------------------------------------------
INSERT INTO tax_icfr_control (id, org_id, control_code, title, description, control_type,
                              process_area, assertion, frequency, automation_level, key_control,
                              idw_ps340_ref, test_procedure, last_test_date, last_test_result,
                              owner_id, status)
SELECT v.id::uuid, o.id, v.code, v.title, v.descr, v.ctype, v.area, v.assertion, v.freq,
       v.auto, v.key_control, v.ref, v.proc, v.tested::date, v.result,
       'd4e5f6a7-b8c9-0123-def0-456789abcdef', v.status
FROM (VALUES
  ('e3100000-0000-4000-8000-000000000301', 'TAX-C-001', 'Pruefung der Pflichtangaben auf Eingangsrechnungen', NULL,
   'preventive', 'procurement', 'existence', 'daily', 'semi_automated', true, NULL,
   'Stichprobe von 25 Rechnungen je Quartal gegen die Pflichtangaben.', '2026-09-30', 'partially_effective', 'active'),
  ('e3100000-0000-4000-8000-000000000302', 'TAX-C-002', 'Abstimmung Umsatzsteuer-Voranmeldung mit dem Hauptbuch', NULL,
   'detective', 'tax_reporting', 'completeness', 'monthly', 'manual', true, NULL,
   'Abstimmung fuer drei Monate nachvollziehen.', '2026-09-15', 'effective', 'active'),
  ('e3100000-0000-4000-8000-000000000303', 'TAX-C-003', 'Freigabe der Lohnsteuer-Anmeldung', NULL,
   'preventive', 'payroll', 'valuation', 'monthly', 'manual', false, NULL,
   NULL, '2026-06-30', 'effective', 'active'),
  ('e3100000-0000-4000-8000-000000000304', 'TAX-C-004', 'Pruefung konzerninterner Leistungsverrechnungen', NULL,
   'detective', 'financial_close', 'valuation', 'quarterly', 'manual', true, NULL,
   NULL, NULL, 'not_tested', 'under_review'),
  ('e3100000-0000-4000-8000-000000000305', 'TAX-C-005', 'Automatische Steuerschluessel-Pruefung im ERP', NULL,
   'preventive', 'revenue', 'presentation', 'daily', 'automated', false, NULL,
   'Konfiguration der Pruefregeln gegen die Steuerschluesseltabelle abgleichen.', '2026-03-31', 'not_effective', 'remediation')
) AS v(id, code, title, descr, ctype, area, assertion, freq, auto, key_control, ref, proc, tested, result, status)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- GoBD archive register.
-- -----------------------------------------------------------------------------
INSERT INTO tax_gobd_archive (id, org_id, archive_code, document_title, document_type,
                              tax_year, retention_years, retention_end_date, storage_location,
                              original_format, file_size, gobd_compliant, compliance_checks,
                              archived_by, archived_at, status)
SELECT v.id::uuid, o.id, v.code, v.title, v.dtype, v.year, v.keep,
       make_date(v.year + v.keep, 12, 31), v.location, v.fmt, v.size, v.compliant,
       v.checks::jsonb, 'd4e5f6a7-b8c9-0123-def0-456789abcdef', v.archived::timestamptz, v.status
FROM (VALUES
  ('e3100000-0000-4000-8000-000000000401', 'GOBD-2025-0001', 'Eingangsrechnungen Dezember 2025', 'invoice', 2025, 8,
   'Revisionssicheres Archiv, Mandant 01', 'PDF/A-3', 48211000, true,
   '{"unveraenderbarkeit":true,"vollstaendigkeit":true,"ordnung":true,"maschinelleAuswertbarkeit":true}', '2026-01-15 08:00:00+00', 'active'),
  ('e3100000-0000-4000-8000-000000000402', 'GOBD-2025-0002', 'Buchungsjournal Geschaeftsjahr 2025', 'booking_record', 2025, 10,
   'Revisionssicheres Archiv, Mandant 01', 'CSV', 210400, true,
   '{"unveraenderbarkeit":true,"vollstaendigkeit":true,"ordnung":true,"maschinelleAuswertbarkeit":true}', '2026-03-02 08:00:00+00', 'active'),
  ('e3100000-0000-4000-8000-000000000403', 'GOBD-2024-0017', 'Koerperschaftsteuererklaerung 2024', 'tax_return', 2024, 10,
   'Revisionssicheres Archiv, Mandant 01', 'PDF/A-1', 1830000, true,
   '{"unveraenderbarkeit":true,"vollstaendigkeit":true}', '2025-07-28 08:00:00+00', 'active'),
  ('e3100000-0000-4000-8000-000000000404', 'GOBD-2023-0042', 'E-Mail-Korrespondenz zur Betriebspruefung', 'correspondence', 2023, 6,
   'Postfach-Archiv', 'EML', 5400000, false,
   '{"unveraenderbarkeit":false,"vollstaendigkeit":true,"hinweis":"Archivierung aus dem Postfach ohne Protokoll"}', '2024-02-12 08:00:00+00', 'under_review'),
  ('e3100000-0000-4000-8000-000000000405', 'GOBD-2015-0003', 'Ausgangsrechnungen 2015', 'invoice', 2015, 10,
   'Revisionssicheres Archiv, Mandant 01', 'PDF', 31200000, true,
   '{"unveraenderbarkeit":true,"vollstaendigkeit":true}', '2016-01-20 08:00:00+00', 'expired')
) AS v(id, code, title, dtype, year, keep, location, fmt, size, compliant, checks, archived, status)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Tax audit preparation.
-- -----------------------------------------------------------------------------
INSERT INTO tax_audit_prep (id, org_id, prep_code, title, audit_type, tax_years, tax_types,
                            audit_authority, auditor_name, expected_start_date,
                            actual_start_date, end_date, document_checklist, open_items,
                            findings, total_exposure, coordinator_id, status)
SELECT v.id::uuid, o.id, v.code, v.title, v.atype, v.years::jsonb, v.types::text[],
       v.authority, NULL, v.expected::date, v.started::date, NULL, v.checklist::jsonb,
       v.items::jsonb, v.findings::jsonb, v.exposure, 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
       v.status
FROM (VALUES
  ('e3100000-0000-4000-8000-000000000501', 'BP-2021-2023', 'Betriebspruefung 2021 bis 2023', 'regular',
   '[2021,2022,2023]', '{corporate_tax,trade_tax,vat}', 'Zustaendige Betriebspruefungsstelle',
   '2026-09-01', '2026-09-08',
   '[{"document":"Jahresabschluesse 2021 bis 2023","required":true,"provided":true},{"document":"Datentraegeruberlassung Hauptbuch","required":true,"provided":true},{"document":"Verrechnungspreisdokumentation","required":true,"provided":false,"notes":"fuer 2023 noch in Arbeit"}]',
   '[{"item":"Verrechnungspreisdokumentation 2023 nachreichen","status":"open","assignee":"Thomas Schmidt","dueDate":"2026-11-15"},{"item":"Rueckfrage zu Reisekosten 2022 beantworten","status":"done","assignee":"Thomas Schmidt","dueDate":"2026-10-10"}]',
   '[{"finding":"Vorsteuer aus Rechnungen ohne Pflichtangaben 2022","taxImpact":18400,"status":"disputed"}]',
   18400, 'fieldwork'),
  ('e3100000-0000-4000-8000-000000000502', 'USt-SP-2025', 'Umsatzsteuer-Sonderpruefung 2025', 'vat_audit',
   '[2025]', '{vat}', 'Zustaendiges Finanzamt',
   '2027-01-18', NULL,
   '[{"document":"Umsatzsteuer-Voranmeldungen 2025","required":true,"provided":false},{"document":"Abstimmung Voranmeldung und Hauptbuch","required":true,"provided":false}]',
   '[]', '[]', NULL, 'preparation')
) AS v(id, code, title, atype, years, types, authority, expected, started, checklist, items, findings, exposure, status)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;
