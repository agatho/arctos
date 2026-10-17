-- =============================================================================
-- ARCTOS demo data seed 16 -- Enterprise Architecture Management (OP-317)
--
-- Fills the three EAM tables that `scripts/audit-demo-coverage.mjs` measured
-- as read by the product and written by no seed:
--
--   architecture_element       named in 32 files, read by 28 API routes
--   application_portfolio      named in 15 files, read by 10 API routes
--   architecture_relationship  named in  9 files, read by  7 API routes
--
-- Before this file, the whole "Processes & Architecture" EAM surface --
-- landscape, portfolio matrix, lifecycle timeline, approaching end-of-life,
-- dependency and context diagrams, governance queue -- opened empty for a
-- tester.
--
-- Every value below is taken from the value set the API validates against
-- (packages/shared/src/schemas/eam.ts, eam-dashboards.ts and
-- packages/shared/src/types/eam-governance.ts), so nothing renders as an
-- unknown token. The data is shaped to give each surface something to say:
-- one application past its planned end of life, one inside the six-month
-- window that approaching-eol uses by default, one still being introduced, a spread over the 6R and TIME
-- classifications, and governance states from draft to approved.
--
-- Vendor names are invented, like every other organisation in the demo data.
--
-- Depends on: seed_demo_00_platform.sql (demo tenant and personas).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING on every insert.
-- Deterministic ids: e1600000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- -----------------------------------------------------------------------------
-- Architecture elements: three layers, sixteen elements
-- -----------------------------------------------------------------------------
-- Personas: Sarah Mueller (CISO)        8c148f0a-f558-4a9f-8886-a3d7096da6cf
--           Thomas Schmidt (compliance) d4e5f6a7-b8c9-0123-def0-456789abcdef
--           Markus Bauer (security)     b8c9d0e1-f2a3-4567-1234-89abcdef0123
--           Andrea Fischer (QM)         a7b8c9d0-e1f2-3456-0123-789abcdef012
--           Peter Zimmermann (risk)     e1f2a3b4-c5d6-7890-4567-bcdef0123456

INSERT INTO architecture_element
  (id, org_id, name, description, layer, type, owner, department, status,
   criticality, tags, governance_status, keywords, examiner_id, responsible_id,
   created_by)
VALUES
  -- Business layer
  ('e1600000-0000-4000-8000-000000001001', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Vertragsmanagement', 'Erfassung, Freigabe und Fristenueberwachung aller Kunden- und Lieferantenvertraege.',
   'business', 'business_capability', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'Recht & Compliance', 'active',
   'important', ARRAY['vertraege','fristen'], 'approved', ARRAY['contract','legal'],
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000001002', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Lieferantenbewertung', 'Jaehrliche Bewertung der Schluessellieferanten nach Qualitaet, Termintreue und Risiko.',
   'business', 'business_service', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 'Einkauf', 'active',
   'normal', ARRAY['lieferanten'], 'approved', ARRAY['vendor','procurement'],
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000001003', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Rechnungspruefung', 'Sachliche und rechnerische Pruefung eingehender Rechnungen vor der Zahlungsfreigabe.',
   'business', 'business_function', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', 'Finanzen', 'active',
   'important', ARRAY['finanzen','vier-augen'], 'pending_review', ARRAY['invoice','finance'],
   NULL, 'a7b8c9d0-e1f2-3456-0123-789abcdef012',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),

  -- Application layer: six applications, each with a portfolio row below
  ('e1600000-0000-4000-8000-000000002001', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Varnholt ERP', 'Zentrales ERP-System fuer Finanzbuchhaltung, Einkauf und Lager.',
   'application', 'application', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'IT', 'active',
   'critical', ARRAY['erp','kernsystem'], 'approved', ARRAY['erp','finance'],
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000002002', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Quillmoor HR', 'Personalverwaltung, Zeiterfassung und Lohnvorbereitung.',
   'application', 'application', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', 'Personal', 'active',
   'important', ARRAY['hr','personenbezogen'], 'approved', ARRAY['hr','payroll'],
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'a7b8c9d0-e1f2-3456-0123-789abcdef012',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000002003', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Kalliope DMS', 'Dokumentenmanagement mit Versionierung und Aufbewahrungsfristen.',
   'application', 'application', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'Recht & Compliance', 'active',
   'important', ARRAY['dms','archiv'], 'approved', ARRAY['documents','retention'],
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000002004', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Brantfield BI', 'Berichtswesen und Kennzahlen fuer Geschaeftsfuehrung und Controlling.',
   'application', 'application', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 'Controlling', 'active',
   'normal', ARRAY['bi','reporting'], 'draft', ARRAY['analytics'],
   NULL, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000002005', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Umbriel CRM', 'Kundenbeziehungsmanagement fuer Vertrieb und Service. Abloesung geplant.',
   'application', 'application', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 'Vertrieb', 'deprecated',
   'important', ARRAY['crm','abloesung'], 'approved', ARRAY['crm','sales'],
   'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000002006', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Larchmont Mailgateway', 'E-Mail-Gateway mit Spam- und Schadcodefilterung. Einfuehrung laeuft.',
   'application', 'application', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'IT-Sicherheit', 'planned',
   'critical', ARRAY['mail','sicherheit'], 'pending_review', ARRAY['email','security'],
   NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),

  -- Application layer: service, interface, data object
  ('e1600000-0000-4000-8000-000000002007', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Stammdaten-Service', 'Bereitstellung von Kunden- und Lieferantenstammdaten fuer alle Fachanwendungen.',
   'application', 'app_service', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'IT', 'active',
   'important', ARRAY['stammdaten'], 'approved', ARRAY['master-data'],
   NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000002008', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Rechnungs-Schnittstelle', 'Uebergabe freigegebener Rechnungen vom DMS an das ERP.',
   'application', 'app_interface', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'IT', 'active',
   'normal', ARRAY['schnittstelle'], 'draft', ARRAY['interface'],
   NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000002009', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Kundenstamm', 'Kundendaten einschliesslich Ansprechpartner und Vertragsbezug.',
   'application', 'data_object', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'Vertrieb', 'active',
   'important', ARRAY['personenbezogen'], 'approved', ARRAY['customer-data','gdpr'],
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'd0e1f2a3-b4c5-6789-3456-abcdef012345',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),

  -- Technology layer
  ('e1600000-0000-4000-8000-000000003001', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Datenbank-Cluster Nord', 'Hochverfuegbarer Datenbank-Cluster im Rechenzentrum Nord.',
   'technology', 'database', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'IT-Betrieb', 'active',
   'critical', ARRAY['datenbank','hochverfuegbar'], 'approved', ARRAY['database'],
   NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000003002', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Anwendungsknoten 01', 'Virtualisierter Anwendungsserver fuer ERP und HR.',
   'technology', 'server', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'IT-Betrieb', 'active',
   'important', ARRAY['server'], 'approved', ARRAY['server','virtualisation'],
   NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000003003', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Objektspeicher EU-West', 'Objektspeicher fuer Dokumente und Sicherungen, Standort innerhalb der EU.',
   'technology', 'cloud_service', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'IT-Betrieb', 'active',
   'important', ARRAY['cloud','eu'], 'approved', ARRAY['storage','backup'],
   NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000003004', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Standortnetz Nord', 'Lokales Netz und Standortanbindung des Hauptsitzes.',
   'technology', 'network', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'IT-Betrieb', 'active',
   'important', ARRAY['netzwerk'], 'approved', ARRAY['network'],
   NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Application portfolio: one row per application element
-- -----------------------------------------------------------------------------
-- Dates are fixed, not relative to now(): a seed that drifts with the clock
-- gives a different picture on every run and cannot be reasoned about. The
-- spread is chosen against the state of the data set in October 2026:
--   Umbriel CRM            planned_eol 2026-06-30  -> already past end of life
--   Kalliope DMS           planned_eol 2027-03-31  -> inside the default 6-month window
--   Larchmont Mailgateway  go_live     2026-12-01  -> still being introduced
-- The ids are the element ids; ap_element_idx makes element_id unique.

INSERT INTO application_portfolio
  (id, element_id, org_id, vendor_name, version, license_type,
   planned_introduction, go_live_date, planned_eol, lifecycle_status,
   time_classification, business_value, technical_condition, annual_cost,
   user_count, cost_center, has_api, auth_method, data_classification,
   six_r_strategy, functional_fit, technical_fit, business_criticality,
   last_assessed_at, assessed_by, processes_personal_data, personal_data_detail)
VALUES
  ('e1600000-0000-4000-8000-000000004001', 'e1600000-0000-4000-8000-000000002001',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'Varnholt Nordics', '12.4', 'on_premise',
   '2019-01-15', '2019-07-01', '2030-12-31', 'active',
   'invest', 5, 4, 184000.00,
   420, 'KST-1100', true, 'saml', 'confidential',
   'retain', 'perfect', 'appropriate', 'mission_critical',
   '2026-09-12 10:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true,
   'Lieferanten- und Kundenansprechpartner, Bankverbindungen.'),
  ('e1600000-0000-4000-8000-000000004002', 'e1600000-0000-4000-8000-000000002002',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'Quillmoor Systeme', '2026.2', 'saas',
   '2022-02-01', '2022-09-01', '2029-08-31', 'active',
   'tolerate', 4, 3, 62000.00,
   650, 'KST-2100', true, 'oidc', 'restricted',
   'retain', 'appropriate', 'appropriate', 'business_critical',
   '2026-08-20 09:30:00+00', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', true,
   'Beschaeftigtendaten einschliesslich Gesundheits- und Lohndaten (Art. 9 DSGVO).'),
  ('e1600000-0000-4000-8000-000000004003', 'e1600000-0000-4000-8000-000000002003',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'Kalliope Software', '8.1', 'on_premise',
   '2016-03-01', '2016-10-01', '2027-03-31', 'phase_out',
   'migrate', 4, 2, 41000.00,
   380, 'KST-1300', false, 'ldap', 'confidential',
   'replatform', 'appropriate', 'insufficient', 'business_critical',
   '2026-07-02 14:00:00+00', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', true,
   'Vertraege und Schriftverkehr mit personenbezogenen Daten.'),
  ('e1600000-0000-4000-8000-000000004004', 'e1600000-0000-4000-8000-000000002004',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'Brantfield Data', '5.0', 'hybrid',
   '2023-05-01', '2023-11-15', '2031-06-30', 'active',
   'invest', 3, 4, 28500.00,
   85, 'KST-1500', true, 'oidc', 'internal',
   'refactor', 'appropriate', 'perfect', 'business_operational',
   '2026-09-30 11:00:00+00', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', false,
   NULL),
  ('e1600000-0000-4000-8000-000000004005', 'e1600000-0000-4000-8000-000000002005',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'Umbriel Technik', '3.7', 'on_premise',
   '2014-04-01', '2014-11-01', '2026-06-30', 'end_of_life',
   'eliminate', 2, 1, 37000.00,
   140, 'KST-3100', false, 'local', 'confidential',
   'replace', 'insufficient', 'insufficient', 'business_critical',
   '2026-05-18 08:45:00+00', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', true,
   'Kundendaten und Kommunikationshistorie.'),
  ('e1600000-0000-4000-8000-000000004006', 'e1600000-0000-4000-8000-000000002006',
   'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'Larchmont Cloud', '1.2', 'saas',
   '2026-09-01', '2026-12-01', '2032-12-31', 'planned',
   'invest', 4, 5, 19800.00,
   700, 'KST-1200', true, 'saml', 'confidential',
   'rearchitect', 'perfect', 'perfect', 'mission_critical',
   NULL, NULL, true,
   'Inhalte und Metadaten ein- und ausgehender E-Mails.')
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Relationships: business served by applications, applications on technology
-- -----------------------------------------------------------------------------
-- archrel_unique_idx is (source_id, target_id, relationship_type), so the
-- conflict target below is that triple as well as the id.

INSERT INTO architecture_relationship
  (id, org_id, source_id, target_id, relationship_type, criticality,
   data_flow_direction, description, created_by)
VALUES
  -- applications serve business capabilities and functions
  ('e1600000-0000-4000-8000-000000005001', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002003', 'e1600000-0000-4000-8000-000000001001',
   'serves', 'critical', NULL, 'Das DMS haelt alle Vertraege samt Fristen.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005002', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002001', 'e1600000-0000-4000-8000-000000001002',
   'serves', 'important', NULL, 'Bewertungsdaten kommen aus dem Einkaufsmodul des ERP.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005003', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002001', 'e1600000-0000-4000-8000-000000001003',
   'serves', 'critical', NULL, 'Zahlungsfreigabe im ERP nach erfolgter Pruefung.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005004', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002003', 'e1600000-0000-4000-8000-000000001003',
   'serves', 'important', NULL, 'Eingangsrechnungen werden im DMS erfasst und geprueft.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005005', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002004', 'e1600000-0000-4000-8000-000000001002',
   'serves', 'normal', NULL, 'Kennzahlen zur Lieferantenleistung.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),

  -- the invoice interface and the master-data service
  ('e1600000-0000-4000-8000-000000005006', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002003', 'e1600000-0000-4000-8000-000000002001',
   'flows_to', 'critical', 'outbound', 'Freigegebene Rechnungen ueber die Rechnungs-Schnittstelle.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005007', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002008', 'e1600000-0000-4000-8000-000000002001',
   'realizes', 'important', NULL, 'Die Schnittstelle realisiert die Uebergabe an das ERP.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005008', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002007', 'e1600000-0000-4000-8000-000000002009',
   'accesses', 'important', 'bidirectional', 'Pflege und Auslieferung des Kundenstamms.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005009', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002005', 'e1600000-0000-4000-8000-000000002007',
   'depends_on', 'critical', NULL, 'Das CRM liest Kundenstammdaten; bei der Abloesung zu beachten.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005010', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002004', 'e1600000-0000-4000-8000-000000002001',
   'uses', 'normal', 'inbound', 'Taeglicher Abzug der Buchungsdaten fuer das Berichtswesen.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),

  -- applications run on technology
  ('e1600000-0000-4000-8000-000000005011', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002001', 'e1600000-0000-4000-8000-000000003002',
   'runs_on', 'critical', NULL, NULL,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005012', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002002', 'e1600000-0000-4000-8000-000000003002',
   'runs_on', 'important', NULL, NULL,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005013', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002001', 'e1600000-0000-4000-8000-000000003001',
   'accesses', 'critical', 'bidirectional', NULL,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005014', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000002003', 'e1600000-0000-4000-8000-000000003003',
   'deployed_on', 'important', NULL, 'Dokumentenablage und Sicherungen im EU-Objektspeicher.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e1600000-0000-4000-8000-000000005015', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1600000-0000-4000-8000-000000003002', 'e1600000-0000-4000-8000-000000003004',
   'depends_on', 'critical', NULL, NULL,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
ON CONFLICT DO NOTHING;
