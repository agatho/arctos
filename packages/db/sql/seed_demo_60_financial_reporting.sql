-- =============================================================================
-- ARCTOS demo data seed 59 -- financial reporting, report content and policy
-- attestation (OP-474)
--
-- The pages under /financial-reporting, /reports/narrative-builder,
-- /reports/placeholders and /policies/attestation got their API routes with
-- OP-474. These tables are read by those routes and written by no other seed
-- (scripts/audit-demo-coverage.mjs):
--
--   xbrl_taxonomy, xbrl_tag    an ESEF taxonomy excerpt (IFRS core elements)
--   xbrl_tagging_instance      five facts of the demo tenant, one per state
--   esef_filing                FY 2024 filed, FY 2025 draft with an inline
--                              XBRL document that passes the structural checks
--   consolidation_group/entry  the primary organisation and its subsidiaries
--   board_report               an annual report presented, a quarter in review
--   content_placeholder        tokens over master data, live counts and dates
--   narrative_template/instance  a published template with one approved text
--   attestation_campaign/response  an active, a completed and a draft campaign
--
-- The LEI 984500ARCTOSDEMO0104 is invented; its check digits are valid
-- (ISO 7064 MOD 97-10), so validation passes on the identifier.
--
-- Depends on: seed_demo_00 (organisations, personas), seed_demo_08
-- (policy documents B02, B03).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING throughout.
-- Deterministic ids: e5900000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- -----------------------------------------------------------------------------
-- XBRL reference data (no org_id; shared by every tenant)
-- -----------------------------------------------------------------------------
INSERT INTO xbrl_taxonomy (id, name, version, taxonomy_type, namespace_uri,
  entry_point_url, is_active)
VALUES ('e5900000-0000-4000-8000-000000000001', 'ESEF Taxonomy', '2024', 'esef',
  'https://xbrl.ifrs.org/taxonomy/2024-03-27/ifrs-full',
  'https://www.esma.europa.eu/taxonomy/2024-03-27/esef_all.xsd', true)
ON CONFLICT DO NOTHING;

INSERT INTO xbrl_tag (id, taxonomy_id, element_name, label_en, label_de,
  data_type, period_type, balance_type, is_abstract, sort_order)
SELECT v.id::uuid, t.id, v.element, v.label_en, v.label_de, v.data_type,
       v.period_type, v.balance_type, v.is_abstract, v.sort_order
FROM xbrl_taxonomy t
CROSS JOIN (VALUES
  ('e5900000-0000-4000-8000-000000000101', 'ifrs-full:StatementOfFinancialPositionAbstract', 'Statement of financial position', 'Bilanz', NULL, NULL, NULL, true, 10),
  ('e5900000-0000-4000-8000-000000000102', 'ifrs-full:Assets', 'Assets', 'Vermögenswerte', 'monetary', 'instant', 'debit', false, 20),
  ('e5900000-0000-4000-8000-000000000103', 'ifrs-full:Liabilities', 'Liabilities', 'Schulden', 'monetary', 'instant', 'credit', false, 30),
  ('e5900000-0000-4000-8000-000000000104', 'ifrs-full:Equity', 'Equity', 'Eigenkapital', 'monetary', 'instant', 'credit', false, 40),
  ('e5900000-0000-4000-8000-000000000105', 'ifrs-full:CashAndCashEquivalents', 'Cash and cash equivalents', 'Zahlungsmittel und Zahlungsmitteläquivalente', 'monetary', 'instant', 'debit', false, 50),
  ('e5900000-0000-4000-8000-000000000106', 'ifrs-full:IncomeStatementAbstract', 'Income statement', 'Gewinn- und Verlustrechnung', NULL, NULL, NULL, true, 60),
  ('e5900000-0000-4000-8000-000000000107', 'ifrs-full:Revenue', 'Revenue', 'Umsatzerlöse', 'monetary', 'duration', 'credit', false, 70),
  ('e5900000-0000-4000-8000-000000000108', 'ifrs-full:ProfitLoss', 'Profit (loss)', 'Gewinn (Verlust)', 'monetary', 'duration', 'credit', false, 80),
  ('e5900000-0000-4000-8000-000000000109', 'ifrs-full:BasicEarningsLossPerShare', 'Basic earnings (loss) per share', 'Unverwässertes Ergebnis je Aktie', 'perShare', 'duration', NULL, false, 90),
  ('e5900000-0000-4000-8000-00000000010a', 'ifrs-full:NameOfReportingEntityOrOtherMeansOfIdentification', 'Name of reporting entity', 'Name des berichtenden Unternehmens', 'string', 'duration', NULL, false, 100),
  ('e5900000-0000-4000-8000-00000000010b', 'ifrs-full:DomicileOfEntity', 'Domicile of entity', 'Sitz des Unternehmens', 'string', 'duration', NULL, false, 110),
  ('e5900000-0000-4000-8000-00000000010c', 'ifrs-full:LegalFormOfEntity', 'Legal form of entity', 'Rechtsform des Unternehmens', 'string', 'duration', NULL, false, 120),
  ('e5900000-0000-4000-8000-00000000010d', 'ifrs-full:DateOfEndOfReportingPeriod2013', 'Date of end of reporting period', 'Ende des Berichtszeitraums', 'date', 'duration', NULL, false, 130)
) AS v(id, element, label_en, label_de, data_type, period_type, balance_type, is_abstract, sort_order)
WHERE t.name = 'ESEF Taxonomy' AND t.version = '2024'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- ESEF filings of the demo tenant
-- -----------------------------------------------------------------------------
INSERT INTO esef_filing (id, org_id, fiscal_year, lei_code, filing_type,
  taxonomy_version, xhtml_content, validation_status, validation_errors,
  filed_at, filed_to, status, created_by)
VALUES
  ('e5900000-0000-4000-8000-000000000201', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   2024, '984500ARCTOSDEMO0104', 'annual', 'ESEF 2023',
   '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:ix="http://www.xbrl.org/2013/inlineXBRL" xmlns:ifrs-full="https://xbrl.ifrs.org/taxonomy/2023-03-23/ifrs-full"><head><title>Jahresfinanzbericht 2024</title></head><body><div style="display:none"><ix:header><ix:resources/></ix:header></div><p>Umsatzerlöse: <ix:nonFraction name="ifrs-full:Revenue" contextRef="FY2024" unitRef="EUR" decimals="0">45120000</ix:nonFraction></p></body></html>',
   'validated', '[]', '2025-04-28 10:00:00+00', 'Unternehmensregister', 'filed',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000202', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   2025, '984500ARCTOSDEMO0104', 'annual', 'ESEF 2024',
   '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:ix="http://www.xbrl.org/2013/inlineXBRL" xmlns:ifrs-full="https://xbrl.ifrs.org/taxonomy/2024-03-27/ifrs-full"><head><title>Jahresfinanzbericht 2025</title></head><body><div style="display:none"><ix:header><ix:resources/></ix:header></div><p>Umsatzerlöse: <ix:nonFraction name="ifrs-full:Revenue" contextRef="FY2025" unitRef="EUR" decimals="0">48250000</ix:nonFraction></p><p>Bilanzsumme: <ix:nonFraction name="ifrs-full:Assets" contextRef="I2025" unitRef="EUR" decimals="0">61400000</ix:nonFraction></p></body></html>',
   'not_validated', '[]', NULL, NULL, 'draft',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT DO NOTHING;

-- Facts of the demo tenant: validated, final, draft and rejected.
INSERT INTO xbrl_tagging_instance (id, org_id, report_id, taxonomy_id, tag_id,
  tagged_value, context_period, context_entity, unit, decimals, tagged_by,
  status)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       'e5900000-0000-4000-8000-000000000202'::uuid, tag.taxonomy_id,
       tag.id, v.value, v.period, '984500ARCTOSDEMO0104', v.unit, v.decimals,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf', v.status
FROM (VALUES
  ('e5900000-0000-4000-8000-000000000301', 'e5900000-0000-4000-8000-000000000107', '48250000', '2025-01-01/2025-12-31', 'EUR', 0, 'validated'),
  ('e5900000-0000-4000-8000-000000000302', 'e5900000-0000-4000-8000-000000000102', '61400000', '2025-12-31', 'EUR', 0, 'validated'),
  ('e5900000-0000-4000-8000-000000000303', 'e5900000-0000-4000-8000-00000000010a', 'Meridian Holdings GmbH (Demo Tenant)', '2025-01-01/2025-12-31', NULL, NULL, 'final'),
  ('e5900000-0000-4000-8000-000000000304', 'e5900000-0000-4000-8000-000000000104', '23900000', '2025-12-31', 'EUR', 0, 'draft'),
  ('e5900000-0000-4000-8000-000000000305', 'e5900000-0000-4000-8000-000000000108', 'tbd', '2025-01-01/2025-12-31', 'EUR', 0, 'rejected')
) AS v(id, tag_id, value, period, unit, decimals, status)
JOIN xbrl_tag tag ON tag.id = v.tag_id::uuid
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Board reports
-- -----------------------------------------------------------------------------
INSERT INTO board_report (id, org_id, title, report_type, reporting_period,
  sections, status, presented_at, presented_to, approved_by, approved_at,
  created_by)
VALUES
  ('e5900000-0000-4000-8000-000000000401', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'GRC-Jahresbericht 2025', 'annual', '2025',
   '[{"title": "Risikolage", "content": "Die Risikolage blieb 2025 stabil; zwei Risiken wurden in die Kategorie hoch hochgestuft."},
     {"title": "Kontrollumfeld", "content": "Der Anteil wirksamer Kontrollen stieg im Jahresverlauf deutlich."},
     {"title": "Ausblick", "content": "Schwerpunkte 2026 sind NIS2 und die Lieferantenbewertung."}]',
   'presented', '2026-03-12', 'Aufsichtsrat', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   '2026-03-02 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000402', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Quartalsbericht Q3 2026', 'quarterly', '2026-Q3',
   '[{"title": "Wesentliche Risiken", "content": "Drei Risiken liegen über dem Risikoappetit."},
     {"title": "Vorfälle", "content": "Ein meldepflichtiger Sicherheitsvorfall im Berichtszeitraum."}]',
   'in_review', NULL, NULL, NULL, NULL, '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Placeholders and narrative templates
-- -----------------------------------------------------------------------------
INSERT INTO content_placeholder (id, org_id, token, label, description,
  source_type, source_field, static_value, format_pattern, category, is_active,
  created_by)
VALUES
  ('e5900000-0000-4000-8000-000000000501', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'ORG_NAME', 'Name der Organisation', NULL, 'organization_field', 'name', NULL, NULL, 'organization', true, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000502', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'REPORT_DATE', 'Berichtsdatum', NULL, 'current_date', NULL, NULL, 'dd.MM.yyyy', 'date', true, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000503', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'REPORTING_QUARTER', 'Berichtsquartal', NULL, 'current_date', NULL, NULL, 'quarter', 'date', true, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000504', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'RISKS_OPEN', 'Offene Risiken', 'Risiken, die weder geschlossen noch akzeptiert sind', 'entity_count', 'risks_open', NULL, NULL, 'risk', true, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000505', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'CONTROLS_EFFECTIVE', 'Wirksame Kontrollen', NULL, 'entity_count', 'controls_effective', NULL, NULL, 'control', true, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000506', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'FINDINGS_OPEN', 'Offene Feststellungen', NULL, 'entity_count', 'findings_open', NULL, NULL, 'audit', true, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000507', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'INCIDENTS_OPEN', 'Offene Sicherheitsvorfälle', NULL, 'entity_count', 'incidents_open', NULL, NULL, 'kpi', true, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000508', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'RISK_APPETITE_STATEMENT', 'Aussage zum Risikoappetit', NULL, 'static', NULL, 'Die Organisation geht Risiken nur im Rahmen des vom Vorstand beschlossenen Risikoappetits ein.', NULL, 'general', true, '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT DO NOTHING;

INSERT INTO narrative_template (id, org_id, name, description, category,
  content_blocks, placeholders, language, version, status, created_by)
VALUES
  ('e5900000-0000-4000-8000-000000000601', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Management Summary Risikolage', 'Einleitung des Quartalsberichts',
   'executive_summary',
   '[{"kind": "text", "value": "Zum "},
     {"kind": "placeholder", "value": "REPORT_DATE"},
     {"kind": "text", "value": " führt die "},
     {"kind": "placeholder", "value": "ORG_NAME"},
     {"kind": "text", "value": " "},
     {"kind": "placeholder", "value": "RISKS_OPEN"},
     {"kind": "text", "value": " offene Risiken. "},
     {"kind": "placeholder", "value": "CONTROLS_EFFECTIVE"},
     {"kind": "text", "value": " Kontrollen sind als wirksam bewertet, "},
     {"kind": "placeholder", "value": "FINDINGS_OPEN"},
     {"kind": "text", "value": " Feststellungen sind in Bearbeitung. "},
     {"kind": "placeholder", "value": "RISK_APPETITE_STATEMENT"}]',
   ARRAY['REPORT_DATE', 'ORG_NAME', 'RISKS_OPEN', 'CONTROLS_EFFECTIVE',
         'FINDINGS_OPEN', 'RISK_APPETITE_STATEMENT'],
   'de', 1, 'published', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000602', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Sicherheitslage', 'Abschnitt für den ISMS-Bericht', 'risk_section',
   '[{"kind": "text", "value": "Im "},
     {"kind": "placeholder", "value": "REPORTING_QUARTER"},
     {"kind": "text", "value": " sind "},
     {"kind": "placeholder", "value": "INCIDENTS_OPEN"},
     {"kind": "text", "value": " Sicherheitsvorfälle offen."}]',
   ARRAY['REPORTING_QUARTER', 'INCIDENTS_OPEN'],
   'de', 1, 'draft', '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT DO NOTHING;

INSERT INTO narrative_instance (id, template_id, org_id, report_id,
  rendered_content, data_snapshot, status, created_by)
VALUES ('e5900000-0000-4000-8000-000000000701',
  'e5900000-0000-4000-8000-000000000601', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
  'e5900000-0000-4000-8000-000000000402',
  'Zum 30.09.2026 führt die Meridian Holdings GmbH (Demo Tenant) 14 offene Risiken. 9 Kontrollen sind als wirksam bewertet, 6 Feststellungen sind in Bearbeitung. Die Organisation geht Risiken nur im Rahmen des vom Vorstand beschlossenen Risikoappetits ein.',
  '{"templateVersion": 1, "language": "de", "renderedAt": "2026-09-30T08:00:00.000Z", "values": {"REPORT_DATE": "30.09.2026", "ORG_NAME": "Meridian Holdings GmbH (Demo Tenant)", "RISKS_OPEN": "14", "CONTROLS_EFFECTIVE": "9", "FINDINGS_OPEN": "6", "RISK_APPETITE_STATEMENT": "Die Organisation geht Risiken nur im Rahmen des vom Vorstand beschlossenen Risikoappetits ein."}}',
  'approved', '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Attestation campaigns (OP-487: policies are acknowledged through the
-- policy distributions of seed_demo_21; campaigns attest access reviews,
-- recertifications and training, naming the controls they concern)
-- -----------------------------------------------------------------------------
INSERT INTO attestation_campaign (id, org_id, name, description, campaign_type,
  target_role, target_users, control_ids, due_date, status, started_at,
  completed_at, created_by)
VALUES
  ('e5900000-0000-4000-8000-000000000801', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Jährliche Rezertifizierung der Zugriffsrechte 2026',
   'Ich habe die Zugriffsrechte meines Verantwortungsbereichs geprüft; nicht mehr benötigte Rechte sind entzogen.',
   'access_review', 'risk_manager', '{}',
   ARRAY['d0000000-0000-0000-0000-000000000202']::uuid[],
   '2026-12-15', 'active', '2026-10-01 08:00:00+00', NULL,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000802', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Rezertifizierung Prüferzugänge 2026',
   'Ich bestätige, dass meine Prüferzugänge nur die für die laufenden Prüfungen nötigen Rechte umfassen.',
   'rights_recertification', 'auditor', '{}',
   ARRAY['d0000000-0000-0000-0000-000000000202']::uuid[],
   '2026-06-30', 'completed', '2026-06-01 08:00:00+00',
   '2026-06-12 15:30:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000000803', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Datenschutz-Schulungsnachweis 2027',
   'Ich habe die jährliche Datenschutzschulung abgeschlossen.',
   'training', 'dpo', '{}', '{}',
   '2027-02-28', 'draft', NULL, NULL, '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT DO NOTHING;

-- Active campaign: the five risk managers, one answer each.
INSERT INTO attestation_response (id, campaign_id, user_id, response,
  comment, attested_at)
VALUES
  ('e5900000-0000-4000-8000-000000000901', 'e5900000-0000-4000-8000-000000000801', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'acknowledged', NULL, '2026-10-02 09:12:00+00'),
  ('e5900000-0000-4000-8000-000000000903', 'e5900000-0000-4000-8000-000000000801', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'declined', 'Zwei Dienstkonten im Zahlungsverkehr sind noch keinem Verantwortlichen zugeordnet.', '2026-10-05 14:03:00+00'),
  ('e5900000-0000-4000-8000-000000000905', 'e5900000-0000-4000-8000-000000000801', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 'pending', NULL, NULL),
  ('e5900000-0000-4000-8000-000000000907', 'e5900000-0000-4000-8000-000000000801', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'pending', NULL, NULL),
  ('e5900000-0000-4000-8000-000000000909', 'e5900000-0000-4000-8000-000000000801', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 'pending', NULL, NULL),
  -- Completed campaign: the auditor attested.
  ('e5900000-0000-4000-8000-00000000090b', 'e5900000-0000-4000-8000-000000000802', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'acknowledged', NULL, '2026-06-12 15:30:00+00')
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Group consolidation of the primary organisation and its subsidiaries
-- -----------------------------------------------------------------------------
SELECT set_config('app.current_org_id', 'c2446a5c-64f1-40a7-862a-8ab084f66f41', true);

INSERT INTO consolidation_group (id, org_id, name, description, parent_entity_id,
  consolidation_method, ownership_pct, currency, fiscal_year_end, is_active,
  created_by)
VALUES
  ('e5900000-0000-4000-8000-000000001001', 'c2446a5c-64f1-40a7-862a-8ab084f66f41',
   'Konzernabschluss Meridian', 'Vollkonsolidierung aller Tochtergesellschaften',
   'c2446a5c-64f1-40a7-862a-8ab084f66f41', 'full', 100, 'EUR', '12-31', true,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000001002', 'c2446a5c-64f1-40a7-862a-8ab084f66f41',
   'Gemeinschaftsunternehmen Arctis', 'Quotenkonsolidierung der Arctis-Gruppe',
   '97ca2910-e9a6-45d3-8ba7-150e9a1ed0d0', 'proportional', 50, 'EUR', '12-31',
   true, '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT DO NOTHING;

-- Revenue reported by the entities, the NOK subsidiary converted, an
-- intercompany elimination, and one entry still in draft.
INSERT INTO consolidation_entry (id, group_id, org_id, entity_id,
  reporting_period, entry_type, account_code, account_name, amount, currency,
  fx_rate, amount_eur, elimination_type, notes, status, created_by)
VALUES
  ('e5900000-0000-4000-8000-000000001101', 'e5900000-0000-4000-8000-000000001001', 'c2446a5c-64f1-40a7-862a-8ab084f66f41', 'c2446a5c-64f1-40a7-862a-8ab084f66f41', '2025', 'reported', '4000', 'Umsatzerlöse', 12500000, 'EUR', 1, 12500000, NULL, NULL, 'posted', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000001102', 'e5900000-0000-4000-8000-000000001001', 'c2446a5c-64f1-40a7-862a-8ab084f66f41', '97ca2910-e9a6-45d3-8ba7-150e9a1ed0d0', '2025', 'reported', '4000', 'Umsatzerlöse', 21300000, 'EUR', 1, 21300000, NULL, NULL, 'posted', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000001103', 'e5900000-0000-4000-8000-000000001001', 'c2446a5c-64f1-40a7-862a-8ab084f66f41', 'b2c3d4e5-f6a7-8901-bcde-f12345678901', '2025', 'reported', '4000', 'Umsatzerlöse', 8700000, 'EUR', 1, 8700000, NULL, NULL, 'posted', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000001104', 'e5900000-0000-4000-8000-000000001001', 'c2446a5c-64f1-40a7-862a-8ab084f66f41', 'c3d4e5f6-a7b8-9012-cdef-123456789012', '2025', 'reported', '4000', 'Umsatzerlöse', 64000000, 'NOK', 0.085, 5440000, NULL, 'Stichtagskurs 31.12.2025', 'posted', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000001105', 'e5900000-0000-4000-8000-000000001001', 'c2446a5c-64f1-40a7-862a-8ab084f66f41', '97ca2910-e9a6-45d3-8ba7-150e9a1ed0d0', '2025', 'eliminated', '4000', 'Umsatzerlöse konzernintern', 1850000, 'EUR', 1, 1850000, 'intercompany', 'Lieferungen an die Holding', 'posted', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e5900000-0000-4000-8000-000000001106', 'e5900000-0000-4000-8000-000000001001', 'c2446a5c-64f1-40a7-862a-8ab084f66f41', '7cf7aa82-af08-48f5-80d0-eb46b6e37319', '2025', 'reported', '4000', 'Umsatzerlöse', 3900000, 'EUR', 1, 3900000, NULL, 'Abschluss noch nicht testiert', 'draft', '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT DO NOTHING;
