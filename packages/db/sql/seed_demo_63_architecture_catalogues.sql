-- =============================================================================
-- ARCTOS demo data seed 63 -- architecture master data and catalogues (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed. Each one was checked to have a page a tester reaches:
--
--   eam_org_unit                 organisational units          (eam/org-units)
--   eam_data_object              business data objects         (eam/data-objects,
--                                                               eam/diagrams/data-objects)
--   eam_data_object_crud         application x data object     (eam/diagrams/data-objects)
--   general_catalog_entry        object catalogue              (catalogs/objects)
--   catalog_lifecycle_phase      lifecycle roadmap             (catalogs/lifecycle,
--                                                               catalogs/objects/[id])
--   architecture_change_request  architecture change requests  (eam/change-requests)
--   architecture_change_vote     board votes on a request      (eam/change-requests/[id])
--   dmn_decision                 decision tables               (dmn, dmn/[id])
--
-- Values follow the application's own validation: data categories and
-- classifications of createDataObjectSchema, object types of
-- createGeneralCatalogEntrySchema, the six phase names the lifecycle pages
-- colour and translate (planned, pilot, active, migration, eol, retired),
-- change types and risk levels of createAcrSchema, the statuses of
-- ACR_STATUS_TRANSITIONS, votes of acrVoteSchema, and status, hit policy and
-- column types of createDmnDecisionSchema.
--
-- Applications are architecture_element rows of seed 16. They are resolved by
-- name and type within the organisation, never by id.
--
-- The DMN tables use only the S-FEEL subset that lib/dmn-evaluate.ts
-- evaluates, and input_schema / output_schema list the columns in the order
-- of the XML, so "Evaluate" on the decision page returns a result.
--
-- Lifecycle dates of systems and all change-request dates are relative to the
-- day of seeding, so the roadmap shows a current, a migrating and a planned
-- system on any installation date. Standards and regulations carry their
-- real dates.
--
-- No worker reads any of these tables; nothing seeded here is picked up by a
-- cron job.
--
-- Depends on: seed_demo_00_platform (org, personas), seed_demo_16_eam
--             (architecture elements).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);

-- ── Organisational units ────────────────────────────────────────────────────
-- A three-level tree. The parent reference is checked at the end of the
-- statement, so parents and children can be inserted together.
INSERT INTO eam_org_unit
  (id, org_id, parent_org_unit_id, name, abbreviation, location, head_user_id, head_count)
SELECT v.id::uuid, o.id, v.parent::uuid, v.name, v.abbr, v.location, v.head::uuid, v.head_count
FROM (VALUES
  ('63000000-0000-4000-8000-000000000001', NULL,
   'Geschäftsführung', 'GF', 'Hauptsitz', NULL, 6),
  ('63000000-0000-4000-8000-000000000002', '63000000-0000-4000-8000-000000000001',
   'Informationssicherheit', 'ISM', 'Hauptsitz', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 9),
  ('63000000-0000-4000-8000-000000000003', '63000000-0000-4000-8000-000000000001',
   'Risikomanagement und Compliance', 'RMC', 'Hauptsitz', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 12),
  ('63000000-0000-4000-8000-000000000004', '63000000-0000-4000-8000-000000000003',
   'Business Continuity Management', 'BCM', 'Hauptsitz', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 4),
  ('63000000-0000-4000-8000-000000000005', '63000000-0000-4000-8000-000000000001',
   'IT-Betrieb', 'ITB', 'Hauptsitz und DR-Standort Frankfurt', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 38),
  ('63000000-0000-4000-8000-000000000006', '63000000-0000-4000-8000-000000000001',
   'Qualitätsmanagement', 'QM', 'Hauptsitz', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', 7),
  ('63000000-0000-4000-8000-000000000007', '63000000-0000-4000-8000-000000000001',
   'Einkauf und Vertragsmanagement', 'EKV', 'Hauptsitz', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 15)
) AS v(id, parent, name, abbr, location, head, head_count)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- ── Data objects ────────────────────────────────────────────────────────────
-- All four data categories and all four classifications occur. The owning
-- application is optional in the schema, so a missing element leaves the
-- object without an owner instead of dropping it.
INSERT INTO eam_data_object
  (id, org_id, parent_id, name, description, data_category, classification,
   owner_application_id, data_format, volume_estimate, quality_score, retention_period,
   created_by)
SELECT v.id::uuid, o.id, v.parent::uuid, v.name, v.description, v.category, v.classification,
       a.id, v.format, v.volume, v.quality, v.retention,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('63000000-0000-4000-8000-000000000011', NULL, 'Kundenstammdaten',
   'Firmierung, Anschriften, Ansprechpartner und Zahlungsbedingungen aller Kunden. Führendes System ist das ERP; das CRM hält eine synchronisierte Kopie.',
   'master_data', 'confidential', 'Varnholt ERP', 'Relational', 'ca. 48.000 Datensätze', 82, '10 Jahre'),
  ('63000000-0000-4000-8000-000000000012', NULL, 'Lieferantenstammdaten',
   'Stammdaten der Lieferanten einschließlich Bankverbindung, Warengruppen und Ergebnis der Lieferantenbewertung.',
   'master_data', 'internal', 'Varnholt ERP', 'Relational', 'ca. 3.200 Datensätze', 88, '10 Jahre'),
  ('63000000-0000-4000-8000-000000000013', NULL, 'Personalstammdaten',
   'Stammdaten der Beschäftigten: Vertragsdaten, Qualifikationen, Organisationszuordnung. Enthält besondere Kategorien personenbezogener Daten.',
   'master_data', 'restricted', 'Quillmoor HR', 'Relational', 'ca. 1.900 Datensätze', 94, '10 Jahre nach Austritt'),
  ('63000000-0000-4000-8000-000000000014', '63000000-0000-4000-8000-000000000013', 'Gehaltsabrechnungen',
   'Monatliche Entgeltabrechnungen mit Steuer- und Sozialversicherungsdaten.',
   'transaction_data', 'restricted', 'Quillmoor HR', 'Relational, PDF', 'ca. 23.000 Belege pro Jahr', 97, '10 Jahre'),
  ('63000000-0000-4000-8000-000000000015', NULL, 'Kundenaufträge',
   'Aufträge mit Positionen, Lieferterminen und Konditionen vom Auftragseingang bis zur Fakturierung.',
   'transaction_data', 'internal', 'Varnholt ERP', 'Relational', 'ca. 310.000 Aufträge pro Jahr', 91, '10 Jahre'),
  ('63000000-0000-4000-8000-000000000016', NULL, 'Eingangsrechnungen',
   'Rechnungen der Lieferanten samt Prüf- und Freigabevermerken; das Belegbild liegt revisionssicher im DMS.',
   'transaction_data', 'confidential', 'Varnholt ERP', 'XRechnung, PDF', 'ca. 64.000 Belege pro Jahr', 86, '10 Jahre'),
  ('63000000-0000-4000-8000-000000000017', NULL, 'Kostenstellenplan',
   'Kostenstellen und Kostenarten als Bezugsgröße für Budgetierung, Leistungsverrechnung und Berichtswesen.',
   'reference_data', 'internal', 'Varnholt ERP', 'Relational', 'ca. 420 Kostenstellen', 96, 'Dauerhaft'),
  ('63000000-0000-4000-8000-000000000018', NULL, 'Vertriebskennzahlen',
   'Verdichtete Umsatz-, Auftragseingangs- und Margenkennzahlen je Kunde, Region und Produktgruppe.',
   'analytical_data', 'internal', 'Brantfield BI', 'Sternschema', 'ca. 12 Mio. Faktzeilen', 74, '5 Jahre')
) AS v(id, parent, name, description, category, classification, owner_app, format, volume,
       quality, retention)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
LEFT JOIN architecture_element a
       ON a.org_id = o.id AND a.type = 'application' AND a.name = v.owner_app
ON CONFLICT (id) DO NOTHING;

-- ── CRUD matrix ─────────────────────────────────────────────────────────────
-- Which application creates, reads, updates and deletes which data object.
INSERT INTO eam_data_object_crud
  (id, data_object_id, application_id, org_id, can_create, can_read, can_update, can_delete, notes)
SELECT v.id::uuid, d.id, a.id, d.org_id, v.c, v.r, v.u, v.d, v.notes
FROM (VALUES
  ('63000000-0000-4000-8000-000000000021', '63000000-0000-4000-8000-000000000011', 'Varnholt ERP',
   true, true, true, true, 'Führendes System für Kundenstammdaten.'),
  ('63000000-0000-4000-8000-000000000022', '63000000-0000-4000-8000-000000000011', 'Umbriel CRM',
   true, true, true, false, 'Legt Interessenten an; Abgleich mit dem ERP über den Stammdaten-Service.'),
  ('63000000-0000-4000-8000-000000000023', '63000000-0000-4000-8000-000000000011', 'Brantfield BI',
   false, true, false, false, 'Nächtlicher Abzug für Auswertungen.'),
  ('63000000-0000-4000-8000-000000000024', '63000000-0000-4000-8000-000000000012', 'Varnholt ERP',
   true, true, true, true, 'Führendes System für Lieferantenstammdaten.'),
  ('63000000-0000-4000-8000-000000000025', '63000000-0000-4000-8000-000000000012', 'Kalliope DMS',
   false, true, false, false, 'Verschlagwortung der Vertrags- und Rechnungsdokumente.'),
  ('63000000-0000-4000-8000-000000000026', '63000000-0000-4000-8000-000000000013', 'Quillmoor HR',
   true, true, true, true, 'Führendes System; Löschung nach Ablauf der Aufbewahrungsfrist.'),
  ('63000000-0000-4000-8000-000000000027', '63000000-0000-4000-8000-000000000013', 'Varnholt ERP',
   false, true, false, false, 'Nur Personalnummer, Name und Kostenstelle für die Kostenrechnung.'),
  ('63000000-0000-4000-8000-000000000028', '63000000-0000-4000-8000-000000000014', 'Quillmoor HR',
   true, true, true, false, 'Abrechnungen werden nach dem Monatsabschluss nicht mehr gelöscht.'),
  ('63000000-0000-4000-8000-000000000029', '63000000-0000-4000-8000-000000000014', 'Kalliope DMS',
   true, true, false, false, 'Revisionssichere Ablage der Entgeltnachweise.'),
  ('63000000-0000-4000-8000-00000000002a', '63000000-0000-4000-8000-000000000015', 'Varnholt ERP',
   true, true, true, true, 'Auftragsabwicklung vom Eingang bis zur Fakturierung.'),
  ('63000000-0000-4000-8000-00000000002b', '63000000-0000-4000-8000-000000000015', 'Umbriel CRM',
   false, true, false, false, 'Auftragshistorie in der Kundenakte.'),
  ('63000000-0000-4000-8000-00000000002c', '63000000-0000-4000-8000-000000000015', 'Brantfield BI',
   false, true, false, false, 'Quelle der Auftragseingangs- und Umsatzberichte.'),
  ('63000000-0000-4000-8000-00000000002d', '63000000-0000-4000-8000-000000000016', 'Varnholt ERP',
   true, true, true, false, 'Erfassung, Prüfung und Freigabe; gebuchte Belege sind unveränderlich.'),
  ('63000000-0000-4000-8000-00000000002e', '63000000-0000-4000-8000-000000000016', 'Kalliope DMS',
   true, true, false, false, 'Revisionssichere Ablage des Belegbilds.'),
  ('63000000-0000-4000-8000-00000000002f', '63000000-0000-4000-8000-000000000017', 'Varnholt ERP',
   true, true, true, true, 'Pflege durch das Controlling.'),
  ('63000000-0000-4000-8000-000000000030', '63000000-0000-4000-8000-000000000017', 'Quillmoor HR',
   false, true, false, false, 'Zuordnung der Beschäftigten zu Kostenstellen.'),
  ('63000000-0000-4000-8000-000000000031', '63000000-0000-4000-8000-000000000018', 'Brantfield BI',
   true, true, true, true, 'Kennzahlen werden bei jedem Ladelauf neu berechnet.')
) AS v(id, data_object_id, app, c, r, u, d, notes)
JOIN eam_data_object d ON d.id = v.data_object_id::uuid
JOIN architecture_element a
  ON a.org_id = d.org_id AND a.type = 'application' AND a.name = v.app
ON CONFLICT DO NOTHING;

-- ── Object catalogue ────────────────────────────────────────────────────────
-- Entries of seven object types. Systems are dated in months relative to the
-- first day of the current month, standards and regulations by their real
-- dates (exactly one of the two is given per row and per bound).
INSERT INTO general_catalog_entry
  (id, org_id, object_type, name, description, status, lifecycle_start, lifecycle_end,
   owner_id, metadata_json, tags, created_by)
SELECT v.id::uuid, o.id, v.object_type::catalog_object_type, v.name, v.description, v.status,
       coalesce(v.start_fixed::date,
                (date_trunc('month', current_date) + make_interval(months => v.start_m))::date),
       coalesce(v.end_fixed::date,
                (date_trunc('month', current_date) + make_interval(months => v.end_m)
                   - interval '1 day')::date),
       v.owner::uuid, v.metadata::jsonb, v.tags::text[],
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('63000000-0000-4000-8000-000000000041', 'application', 'Varnholt ERP',
   'Zentrales ERP-System für Finanzen, Einkauf, Auftragsabwicklung und Lager.',
   'active', -92, NULL, NULL, NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '{"hersteller": "Varnholt Software", "betriebsmodell": "On-Premises", "schutzbedarf": "hoch"}',
   '{ERP,geschäftskritisch,Finanzen}'),
  ('63000000-0000-4000-8000-000000000042', 'application', 'Umbriel CRM',
   'Vertriebs- und Kundenmanagement. Wird abgelöst; die Funktionen wandern in das ERP.',
   'deprecated', -150, 7, NULL, NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '{"hersteller": "Umbriel Systems", "betriebsmodell": "On-Premises", "nachfolger": "Varnholt ERP"}',
   '{CRM,Ablösung,Vertrieb}'),
  ('63000000-0000-4000-8000-000000000043', 'application', 'Larchmont Mailgateway',
   'Geplantes E-Mail-Sicherheitsgateway mit Schadcode- und Phishing-Filter sowie Transportverschlüsselung.',
   'planned', 3, NULL, NULL, NULL, '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
   '{"hersteller": "Larchmont Security", "betriebsmodell": "SaaS (EU)", "schutzbedarf": "hoch"}',
   '{E-Mail,Sicherheit,Einführung}'),
  ('63000000-0000-4000-8000-000000000044', 'it_system', 'Datenbank-Cluster Nord',
   'Hochverfügbarer PostgreSQL-Cluster für ERP, HR und DMS am Hauptsitz.',
   'active', -67, 17, NULL, NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   '{"plattform": "PostgreSQL 14", "knoten": 3, "herstellersupport_bis": "siehe Lebenszyklus"}',
   '{Datenbank,geschäftskritisch,Infrastruktur}'),
  ('63000000-0000-4000-8000-000000000045', 'vendor', 'CloudNova GmbH',
   'Cloud- und Hosting-Dienstleister; betreibt den Objektspeicher und die Notfallumgebung.',
   'active', -47, 13, NULL, NULL, 'f6a7b8c9-d0e1-2345-f012-6789abcdef01',
   '{"leistung": "IaaS, Objektspeicher", "zertifizierung": "ISO/IEC 27001", "avv": true}',
   '{Cloud,Auslagerung,kritischer Dienstleister}'),
  ('63000000-0000-4000-8000-000000000046', 'location', 'DR-Standort Frankfurt',
   'Colocation-Fläche für die Notfallumgebung der geschäftskritischen Systeme.',
   'active', -40, NULL, NULL, NULL, 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0',
   '{"art": "Colocation", "stadt": "Frankfurt am Main", "schutzzone": "Zutritt nur mit Begleitung"}',
   '{Rechenzentrum,Notfallvorsorge}'),
  ('63000000-0000-4000-8000-000000000047', 'role', 'Informationssicherheitsbeauftragte (CISO)',
   'Verantwortet das ISMS, berichtet an die Geschäftsführung und gibt Sicherheitsrichtlinien frei.',
   'active', NULL, NULL, NULL, NULL, '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
   '{"verteidigungslinie": "2nd Line", "bestellung": "schriftlich durch die Geschäftsführung"}',
   '{ISMS,Governance}'),
  ('63000000-0000-4000-8000-000000000048', 'standard', 'ISO/IEC 27001:2022',
   'Anforderungen an ein Informationssicherheits-Managementsystem; Grundlage der Zertifizierung.',
   'active', NULL, NULL, '2022-10-25', NULL, 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   '{"herausgeber": "ISO/IEC", "ersetzt": "ISO/IEC 27001:2013"}',
   '{ISMS,Zertifizierung}'),
  ('63000000-0000-4000-8000-000000000049', 'standard', 'ISO/IEC 27001:2013',
   'Vorgängerfassung der ISO/IEC 27001. Zertifikate nach dieser Fassung waren bis zum Ende der Übergangsfrist gültig.',
   'retired', NULL, NULL, '2013-10-01', '2025-10-31', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   '{"herausgeber": "ISO/IEC", "ersetzt_durch": "ISO/IEC 27001:2022"}',
   '{ISMS,abgelöst}'),
  ('63000000-0000-4000-8000-00000000004a', 'regulation', 'DORA - Verordnung (EU) 2022/2554',
   'Digital Operational Resilience Act: Anforderungen an IKT-Risikomanagement, Vorfallmeldung und das Management von IKT-Drittdienstleistern.',
   'active', NULL, NULL, '2023-01-16', NULL, 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   '{"rechtsakt": "EU-Verordnung", "anwendbar_ab": "2025-01-17"}',
   '{Regulatorik,IKT-Risiko,Finanzsektor}')
) AS v(id, object_type, name, description, status, start_m, end_m, start_fixed, end_fixed,
       owner, metadata, tags)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- ── Lifecycle phases ────────────────────────────────────────────────────────
-- A phase without an end date is drawn as ongoing. Same dating rule as above;
-- end_m names the month in which the next phase begins.
INSERT INTO catalog_lifecycle_phase
  (id, org_id, entity_type, entity_id, phase_name, start_date, end_date, notes)
SELECT v.id::uuid, e.org_id, 'general_catalog_entry', e.id, v.phase,
       coalesce(v.start_fixed::date,
                (date_trunc('month', current_date) + make_interval(months => v.start_m))::date),
       coalesce(v.end_fixed::date,
                (date_trunc('month', current_date) + make_interval(months => v.end_m)
                   - interval '1 day')::date),
       v.notes
FROM (VALUES
  -- Varnholt ERP: introduced, in operation
  ('63000000-0000-4000-8000-000000000051', '63000000-0000-4000-8000-000000000041', 'pilot',
   -98, -92, NULL, NULL, 'Pilotbetrieb in Finanzbuchhaltung und Einkauf.'),
  ('63000000-0000-4000-8000-000000000052', '63000000-0000-4000-8000-000000000041', 'active',
   -92, NULL, NULL, NULL, 'Produktivbetrieb in allen Gesellschaften.'),
  -- Umbriel CRM: being replaced
  ('63000000-0000-4000-8000-000000000053', '63000000-0000-4000-8000-000000000042', 'active',
   -150, -5, NULL, NULL, 'Regelbetrieb bis zum Start des Ablöseprojekts.'),
  ('63000000-0000-4000-8000-000000000054', '63000000-0000-4000-8000-000000000042', 'migration',
   -5, 4, NULL, NULL, 'Migration der Kundenakten und Vertriebsprozesse in das ERP.'),
  ('63000000-0000-4000-8000-000000000055', '63000000-0000-4000-8000-000000000042', 'eol',
   4, 7, NULL, NULL, 'Nur noch lesender Zugriff; Herstellersupport endet.'),
  ('63000000-0000-4000-8000-000000000056', '63000000-0000-4000-8000-000000000042', 'retired',
   7, NULL, NULL, NULL, 'Abschaltung und Archivierung des Datenbestands.'),
  -- Larchmont Mailgateway: being introduced
  ('63000000-0000-4000-8000-000000000057', '63000000-0000-4000-8000-000000000043', 'planned',
   -2, 3, NULL, NULL, 'Ausschreibung, Vertragsprüfung und Datenschutz-Folgenabschätzung.'),
  ('63000000-0000-4000-8000-000000000058', '63000000-0000-4000-8000-000000000043', 'pilot',
   3, 6, NULL, NULL, 'Pilot mit IT-Betrieb und Informationssicherheit.'),
  ('63000000-0000-4000-8000-000000000059', '63000000-0000-4000-8000-000000000043', 'active',
   6, NULL, NULL, NULL, 'Produktivbetrieb für alle Postfächer.'),
  -- Datenbank-Cluster Nord: vendor support ends
  ('63000000-0000-4000-8000-00000000005a', '63000000-0000-4000-8000-000000000044', 'active',
   -67, 11, NULL, NULL, 'Regelbetrieb mit Herstellersupport.'),
  ('63000000-0000-4000-8000-00000000005b', '63000000-0000-4000-8000-000000000044', 'eol',
   11, 17, NULL, NULL, 'Hauptversion ohne Sicherheitsupdates; Upgrade muss abgeschlossen sein.'),
  -- CloudNova GmbH: contract term
  ('63000000-0000-4000-8000-00000000005c', '63000000-0000-4000-8000-000000000045', 'active',
   -47, 13, NULL, NULL, 'Laufzeit des Rahmenvertrags; Kündigungsfrist sechs Monate.'),
  -- ISO/IEC 27001: transition between the two editions
  ('63000000-0000-4000-8000-00000000005d', '63000000-0000-4000-8000-000000000049', 'active',
   NULL, NULL, '2013-10-01', '2022-10-24', 'Gültige Fassung.'),
  ('63000000-0000-4000-8000-00000000005e', '63000000-0000-4000-8000-000000000049', 'migration',
   NULL, NULL, '2022-10-25', '2025-10-31', 'Übergangsfrist zur Fassung 2022.'),
  ('63000000-0000-4000-8000-00000000005f', '63000000-0000-4000-8000-000000000049', 'retired',
   NULL, NULL, '2025-11-01', NULL, 'Zertifikate nach der Fassung 2013 sind ungültig.'),
  ('63000000-0000-4000-8000-000000000060', '63000000-0000-4000-8000-000000000048', 'active',
   NULL, NULL, '2022-10-25', NULL, 'Gültige Fassung; Zertifikat umgestellt.'),
  -- DORA: in force, then applicable
  ('63000000-0000-4000-8000-000000000061', '63000000-0000-4000-8000-00000000004a', 'planned',
   NULL, NULL, '2023-01-16', '2025-01-16', 'In Kraft getreten; Umsetzungsfrist.'),
  ('63000000-0000-4000-8000-000000000062', '63000000-0000-4000-8000-00000000004a', 'active',
   NULL, NULL, '2025-01-17', NULL, 'Anwendbar.')
) AS v(id, entry_id, phase, start_m, end_m, start_fixed, end_fixed, notes)
JOIN general_catalog_entry e ON e.id = v.entry_id::uuid
ON CONFLICT (id) DO NOTHING;

-- ── Architecture change requests ────────────────────────────────────────────
-- One request per reachable state: draft, under review, approved, rejected.
-- A request is only inserted when every element it names exists.
INSERT INTO architecture_change_request
  (id, org_id, title, description, justification, change_type, affected_element_ids,
   risk_assessment, cost_estimate, status, submitted_by, submitted_at, reviewed_by,
   reviewed_at, decision_rationale, conditions, implementation_deadline, impact_summary,
   created_by, created_at, updated_at)
SELECT v.id::uuid, o.id, v.title, v.description, v.justification, v.change_type, el.ids,
       v.risk, v.cost, v.status,
       CASE WHEN v.submitted_days IS NULL THEN NULL ELSE v.author::uuid END,
       now() - make_interval(days => v.submitted_days),
       v.reviewer::uuid,
       now() - make_interval(days => v.reviewed_days),
       v.rationale, v.conditions,
       current_date + v.deadline_days,
       v.impact::jsonb,
       v.author::uuid,
       now() - make_interval(days => v.created_days),
       now() - make_interval(days => coalesce(v.reviewed_days, v.submitted_days, v.created_days))
FROM (VALUES
  ('63000000-0000-4000-8000-000000000071',
   'Einführung des Larchmont Mailgateways',
   'Das bestehende Mail-Relay wird durch ein E-Mail-Sicherheitsgateway mit Schadcode- und Phishing-Filter, Sandbox-Analyse und erzwungener Transportverschlüsselung ersetzt. Der gesamte ein- und ausgehende Mailverkehr läuft künftig über das Gateway.',
   'Phishing ist der häufigste Einstiegsweg der Sicherheitsvorfälle des letzten Jahres. Das heutige Relay prüft Anhänge nur signaturbasiert.',
   'add_element', ARRAY['Larchmont Mailgateway', 'Standortnetz Nord'],
   'medium', 86000.00, 'approved',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 48, 41,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 27,
   'Das Gateway schließt eine im Risikoregister geführte Lücke; Kosten und Betriebsaufwand sind im Budget der Informationssicherheit gedeckt.',
   'Auftragsverarbeitungsvertrag und Datenschutz-Folgenabschätzung müssen vor dem Pilotbetrieb vorliegen. Verarbeitung ausschließlich in der EU.',
   120,
   '{"affectedProcesses": ["E-Mail-Kommunikation", "Sicherheitsvorfallmanagement"], "affectedControls": ["Schutz vor Schadsoftware", "Sicherheit der Informationsübertragung"], "complianceImplications": ["Auftragsverarbeitung nach Art. 28 DSGVO", "Mitbestimmung des Betriebsrats"], "healthScoreDelta": 4}'),
  ('63000000-0000-4000-8000-000000000072',
   'Ablösung des Umbriel CRM durch das Vertriebsmodul des Varnholt ERP',
   'Kundenakten, Kontakthistorie und Vertriebsprozesse werden aus dem Umbriel CRM in das Vertriebsmodul des ERP überführt. Nach einer Phase mit lesendem Zugriff wird das CRM abgeschaltet und der Datenbestand archiviert.',
   'Der Hersteller hat das Ende des Supports angekündigt. Die doppelte Pflege der Kundenstammdaten in CRM und ERP verursacht Abweichungen und Abstimmungsaufwand.',
   'migration', ARRAY['Umbriel CRM', 'Varnholt ERP', 'Kundenstamm', 'Stammdaten-Service'],
   'high', 240000.00, 'submitted',
   'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 19, 12,
   NULL, NULL, NULL, NULL,
   210,
   '{"affectedProcesses": ["Vertrieb und Service", "Auftragsmanagement", "Reklamationsmanagement"], "affectedDataFlows": ["Kundenstammdaten CRM - ERP"], "complianceImplications": ["Löschkonzept für archivierte Kundenakten"], "spofChange": "Das ERP wird einziges führendes System für Kundenstammdaten.", "healthScoreDelta": 6}'),
  ('63000000-0000-4000-8000-000000000073',
   'Upgrade des Datenbank-Clusters Nord auf die aktuelle Hauptversion',
   'Die drei Knoten des Clusters werden im rollierenden Verfahren auf die aktuelle PostgreSQL-Hauptversion gehoben. ERP, HR und DMS sind während des Umschaltens für ein Wartungsfenster nicht erreichbar.',
   'Die eingesetzte Hauptversion erhält ab dem kommenden Jahr keine Sicherheitsupdates mehr.',
   'modify_element', ARRAY['Datenbank-Cluster Nord', 'Anwendungsknoten 01'],
   'medium', 18500.00, 'draft',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 6, NULL,
   NULL, NULL, NULL, NULL,
   270,
   '{}'),
  ('63000000-0000-4000-8000-000000000074',
   'Abschaltung des Brantfield BI zugunsten von Tabellenauswertungen',
   'Das Berichtswesen soll künftig über Exporte aus dem ERP und Tabellenkalkulation erfolgen; die BI-Plattform würde außer Betrieb genommen.',
   'Einsparung der Lizenz- und Betriebskosten der BI-Plattform.',
   'remove_element', ARRAY['Brantfield BI'],
   'high', 0.00, 'rejected',
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 75, 70,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 58,
   'Manuelle Exporte unterlaufen das Berechtigungskonzept und sind nicht nachvollziehbar. Die Einsparung steht in keinem Verhältnis zum Verlust an Datenqualität und Kontrolle.',
   NULL,
   NULL,
   '{"affectedProcesses": ["Unternehmenssteuerung"], "complianceImplications": ["Unkontrollierte Kopien vertraulicher Kennzahlen"], "healthScoreDelta": -5}')
) AS v(id, title, description, justification, change_type, elements, risk, cost, status,
       author, created_days, submitted_days, reviewer, reviewed_days, rationale, conditions,
       deadline_days, impact)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
CROSS JOIN LATERAL (
  SELECT coalesce(array_agg(ae.id ORDER BY ae.name), '{}'::uuid[]) AS ids
  FROM architecture_element ae
  WHERE ae.org_id = o.id AND ae.name = ANY (v.elements)
) AS el
WHERE cardinality(el.ids) = cardinality(v.elements)
ON CONFLICT (id) DO NOTHING;

-- ── Votes of the architecture board ─────────────────────────────────────────
-- The request under review carries a split vote; the decided ones show the
-- votes that led to the decision.
INSERT INTO architecture_change_vote
  (id, change_request_id, org_id, user_id, vote, comment, voted_at)
SELECT v.id::uuid, r.id, r.org_id, v.voter::uuid, v.vote, v.comment,
       now() - make_interval(days => v.days_ago)
FROM (VALUES
  ('63000000-0000-4000-8000-000000000081', '63000000-0000-4000-8000-000000000071',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'approve', 34,
   'Schließt die im Risikoregister geführte Phishing-Lücke.'),
  ('63000000-0000-4000-8000-000000000082', '63000000-0000-4000-8000-000000000071',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'approve', 31,
   'Zustimmung unter der Auflage, dass AVV und DSFA vor dem Pilotbetrieb vorliegen.'),
  ('63000000-0000-4000-8000-000000000083', '63000000-0000-4000-8000-000000000071',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 'approve', 30,
   'Das Gateway muss in den Notfallplan E-Mail aufgenommen werden.'),
  ('63000000-0000-4000-8000-000000000084', '63000000-0000-4000-8000-000000000072',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'approve', 9,
   'Der Support des CRM läuft aus; die Migration ist technisch vorbereitet.'),
  ('63000000-0000-4000-8000-000000000085', '63000000-0000-4000-8000-000000000072',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'defer', 7,
   'Das Löschkonzept für die archivierten Kundenakten fehlt noch.'),
  ('63000000-0000-4000-8000-000000000086', '63000000-0000-4000-8000-000000000072',
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 'abstain', 5,
   NULL),
  ('63000000-0000-4000-8000-000000000087', '63000000-0000-4000-8000-000000000074',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'reject', 64,
   'Exporte in Tabellen unterlaufen das Berechtigungskonzept.'),
  ('63000000-0000-4000-8000-000000000088', '63000000-0000-4000-8000-000000000074',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'reject', 62,
   'Berichte wären nicht mehr nachvollziehbar und nicht prüfbar.')
) AS v(id, request_id, voter, vote, days_ago, comment)
JOIN architecture_change_request r ON r.id = v.request_id::uuid
ON CONFLICT DO NOTHING;

-- ── DMN decision tables ─────────────────────────────────────────────────────
-- DMN 1.3, one decision table each: two inputs, one output, three rules.
-- The ids in input_schema are the keys the evaluate route reads the input
-- values by; their order is the column order of the XML.
INSERT INTO dmn_decision
  (id, org_id, name, description, dmn_xml, version, status, input_schema, output_schema,
   hit_policy, created_by, created_at, updated_at)
SELECT v.id::uuid, o.id, v.name, v.description, v.dmn_xml, v.version, v.status,
       v.input_schema::jsonb, v.output_schema::jsonb, v.hit_policy, v.author::uuid,
       now() - make_interval(days => v.created_days),
       now() - make_interval(days => v.updated_days)
FROM (VALUES
  ('63000000-0000-4000-8000-000000000091',
   'Risikobehandlung nach Eintrittswahrscheinlichkeit und Auswirkung',
   'Leitet aus der Bewertung eines Risikos (Skala 1 bis 5) die Behandlungsstrategie ab. Die Regeln werden von oben nach unten geprüft; die erste zutreffende gilt.',
   $dmn$<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="definitions_risikobehandlung" name="Risikobehandlung" namespace="https://arctos.dev/dmn/demo">
  <decision id="decision_risikobehandlung" name="Risikobehandlung nach Eintrittswahrscheinlichkeit und Auswirkung">
    <decisionTable id="table_risikobehandlung" hitPolicy="FIRST">
      <input id="input_wahrscheinlichkeit" label="Eintrittswahrscheinlichkeit (1-5)">
        <inputExpression id="expr_wahrscheinlichkeit" typeRef="number">
          <text>wahrscheinlichkeit</text>
        </inputExpression>
      </input>
      <input id="input_auswirkung" label="Auswirkung (1-5)">
        <inputExpression id="expr_auswirkung" typeRef="number">
          <text>auswirkung</text>
        </inputExpression>
      </input>
      <output id="output_strategie" label="Behandlungsstrategie" name="strategie" typeRef="string" />
      <rule id="rule_risiko_1">
        <description>Hohes Risiko</description>
        <inputEntry id="rule_risiko_1_in_1"><text>&gt;=4</text></inputEntry>
        <inputEntry id="rule_risiko_1_in_2"><text>&gt;=4</text></inputEntry>
        <outputEntry id="rule_risiko_1_out_1"><text>"Vermeiden oder sofort mindern"</text></outputEntry>
      </rule>
      <rule id="rule_risiko_2">
        <description>Mittleres Risiko</description>
        <inputEntry id="rule_risiko_2_in_1"><text>&gt;=3</text></inputEntry>
        <inputEntry id="rule_risiko_2_in_2"><text>&gt;=3</text></inputEntry>
        <outputEntry id="rule_risiko_2_out_1"><text>"Mindern mit Maßnahmenplan"</text></outputEntry>
      </rule>
      <rule id="rule_risiko_3">
        <description>Alle übrigen Risiken</description>
        <inputEntry id="rule_risiko_3_in_1"><text>-</text></inputEntry>
        <inputEntry id="rule_risiko_3_in_2"><text>-</text></inputEntry>
        <outputEntry id="rule_risiko_3_out_1"><text>"Akzeptieren und beobachten"</text></outputEntry>
      </rule>
    </decisionTable>
  </decision>
</definitions>
$dmn$,
   2, 'active',
   '[{"id": "wahrscheinlichkeit", "name": "Eintrittswahrscheinlichkeit (1-5)", "type": "number", "description": "Bewertung auf der Skala der Risikomethodik"}, {"id": "auswirkung", "name": "Auswirkung (1-5)", "type": "number", "description": "Bewertung auf der Skala der Risikomethodik"}]',
   '[{"id": "strategie", "name": "Behandlungsstrategie", "type": "string"}]',
   'FIRST', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 96, 21),
  ('63000000-0000-4000-8000-000000000092',
   'Meldepflicht bei einer Datenschutzverletzung',
   'Entscheidet nach Art. 33 DSGVO, ob eine Verletzung des Schutzes personenbezogener Daten der Aufsichtsbehörde zu melden ist. Entwurf, Abstimmung mit der Datenschutzbeauftragten läuft.',
   $dmn$<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="definitions_meldepflicht" name="Meldepflicht" namespace="https://arctos.dev/dmn/demo">
  <decision id="decision_meldepflicht" name="Meldepflicht bei einer Datenschutzverletzung">
    <decisionTable id="table_meldepflicht" hitPolicy="UNIQUE">
      <input id="input_personenbezug" label="Personenbezogene Daten betroffen">
        <inputExpression id="expr_personenbezug" typeRef="boolean">
          <text>personenbezug</text>
        </inputExpression>
      </input>
      <input id="input_risiko" label="Risiko für die Betroffenen">
        <inputExpression id="expr_risiko" typeRef="string">
          <text>risiko</text>
        </inputExpression>
        <inputValues id="values_risiko"><text>"gering","mittel","hoch"</text></inputValues>
      </input>
      <output id="output_meldung" label="Meldung" name="meldung" typeRef="string" />
      <rule id="rule_meldung_1">
        <description>Kein Personenbezug</description>
        <inputEntry id="rule_meldung_1_in_1"><text>false</text></inputEntry>
        <inputEntry id="rule_meldung_1_in_2"><text>-</text></inputEntry>
        <outputEntry id="rule_meldung_1_out_1"><text>"Keine Meldung; als Sicherheitsvorfall dokumentieren"</text></outputEntry>
      </rule>
      <rule id="rule_meldung_2">
        <description>Voraussichtlich kein Risiko</description>
        <inputEntry id="rule_meldung_2_in_1"><text>true</text></inputEntry>
        <inputEntry id="rule_meldung_2_in_2"><text>"gering"</text></inputEntry>
        <outputEntry id="rule_meldung_2_out_1"><text>"Keine Meldung; Dokumentation nach Art. 33 Abs. 5 DSGVO"</text></outputEntry>
      </rule>
      <rule id="rule_meldung_3">
        <description>Risiko für die Betroffenen</description>
        <inputEntry id="rule_meldung_3_in_1"><text>true</text></inputEntry>
        <inputEntry id="rule_meldung_3_in_2"><text>"mittel","hoch"</text></inputEntry>
        <outputEntry id="rule_meldung_3_out_1"><text>"Meldung an die Aufsichtsbehörde binnen 72 Stunden"</text></outputEntry>
      </rule>
    </decisionTable>
  </decision>
</definitions>
$dmn$,
   1, 'draft',
   '[{"id": "personenbezug", "name": "Personenbezogene Daten betroffen", "type": "boolean"}, {"id": "risiko", "name": "Risiko für die Betroffenen (gering, mittel, hoch)", "type": "string"}]',
   '[{"id": "meldung", "name": "Meldung", "type": "string"}]',
   'UNIQUE', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', 11, 4)
) AS v(id, name, description, dmn_xml, version, status, input_schema, output_schema,
       hit_policy, author, created_days, updated_days)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;
