-- =============================================================================
-- ARCTOS demo data seed 62 -- collaboration and scheduling surfaces (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed. Each one was checked to have a page a tester reaches:
--
--   task_comment               comments section of a task          (tasks/[id])
--   work_item_link             links between work items            (work-items/[id])
--   document_approval_step     review and approval chain           (documents/[id])
--   report_schedule            scheduled reports                   (reports/schedules)
--   export_schedule            scheduled exports                   (settings/export-schedules)
--   import_column_mapping      saved column mappings               (import/mappings)
--   eam_context                architecture contexts               (eam/contexts)
--   regulatory_calendar_event  regulatory deadlines                (regulatory/calendar)
--
-- Both schedule tables are seeded INACTIVE. An active row is picked up by the
-- report-scheduler and scheduled-export workers, which would stamp a run that
-- the demo never asked for and mail the placeholder recipients.
--
-- Regulatory deadlines are dated relative to the day of seeding, so the
-- calendar shows upcoming and overdue entries on any installation date
-- instead of a list that has silently slid into the past.
--
-- Depends on: seed_demo_00_platform (org, personas), seed_demo_data (work
--             items), seed_demo_07 (tasks), seed_demo_02 (documents),
--             seed_demo_29 (report templates).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);

-- ── Task comments ───────────────────────────────────────────────────────────
INSERT INTO task_comment (id, task_id, org_id, content, created_by, created_at, updated_at)
SELECT v.id::uuid, t.id, t.org_id, v.content, v.author::uuid,
       now() - make_interval(days => v.days_ago), now() - make_interval(days => v.days_ago)
FROM (VALUES
  ('62000000-0000-4000-8000-000000000001', 'd0000000-0000-0000-0000-000000000a04',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', 9,
   'Schwellwertanalyse abgeschlossen: Die Verarbeitung erfordert eine vollständige DSFA (Art. 35 Abs. 3 lit. b DSGVO).'),
  ('62000000-0000-4000-8000-000000000002', 'd0000000-0000-0000-0000-000000000a04',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 6,
   'Die TOM-Beschreibung des Anbieters liegt vor. Offen ist noch der Nachweis zur Verschlüsselung der Backups.'),
  ('62000000-0000-4000-8000-000000000003', 'd0000000-0000-0000-0000-000000000a04',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', 2,
   'Nachweis erhalten. Risikobewertung ist im Entwurf, Abstimmung mit dem Betriebsrat folgt.'),
  ('62000000-0000-4000-8000-000000000004', 'd0000000-0000-0000-0000-000000000a05',
   'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 7,
   'Fragebogen an CloudNova versendet, Rücklauf bis Monatsende zugesagt.'),
  ('62000000-0000-4000-8000-000000000005', 'd0000000-0000-0000-0000-000000000a05',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 3,
   'Das ISO-27001-Zertifikat des Lieferanten läuft in vier Monaten aus. Bitte die Rezertifizierung als Auflage aufnehmen.'),
  ('62000000-0000-4000-8000-000000000006', 'd0000000-0000-0000-0000-000000000a06',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 5,
   'RTO und RPO für die Lohnabrechnung sind mit dem Fachbereich abgestimmt. Es fehlt noch die Freigabe der Bereichsleitung.'),
  ('62000000-0000-4000-8000-000000000007', 'd0000000-0000-0000-0000-000000000a03',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 20,
   'Alle betroffenen Systeme gepatcht und per Schwachstellenscan verifiziert. Aufgabe kann geschlossen werden.')
) AS v(id, task_id, author, days_ago, content)
JOIN task t ON t.id = v.task_id::uuid
ON CONFLICT (id) DO NOTHING;

-- ── Work item links ─────────────────────────────────────────────────────────
-- Work items carry generated ids, so the pairs are resolved by type and name.
INSERT INTO work_item_link (id, org_id, source_id, target_id, link_type, link_context, created_by)
SELECT v.id::uuid, s.org_id, s.id, t.id, v.link_type, v.context,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('62000000-0000-4000-8000-000000000011', 'risk', 'Ransomware-Angriff auf kritische Systeme',
   'control', 'Datensicherung und Wiederherstellung', 'mitigated_by',
   'Getestete Offline-Backups begrenzen den Schaden eines Verschlüsselungsangriffs.'),
  ('62000000-0000-4000-8000-000000000012', 'risk', 'Ransomware-Angriff auf kritische Systeme',
   'control', 'Schwachstellenmanagement', 'mitigated_by',
   'Zeitnahes Patchen schließt die häufigsten Einfallstore.'),
  ('62000000-0000-4000-8000-000000000013', 'risk', 'Ransomware-Angriff auf kritische Systeme',
   'control', 'Sicherheitsvorfallmanagement', 'mitigated_by',
   'Eingeübte Reaktion verkürzt die Ausfallzeit.'),
  ('62000000-0000-4000-8000-000000000014', 'risk', 'DSGVO-Verstoss durch Datenpanne',
   'control', 'Zugriffskontrollmanagement', 'mitigated_by',
   'Rezertifizierte Berechtigungen verringern unbefugte Zugriffe.'),
  ('62000000-0000-4000-8000-000000000015', 'risk', 'Ausfall des primären Cloud-Providers',
   'risk', 'Lieferkettenunterbrechung kritischer IT-Dienstleister', 'related',
   'Beide Risiken hängen an derselben Lieferantenabhängigkeit.'),
  ('62000000-0000-4000-8000-000000000016', 'risk', 'Ausfall des primären Cloud-Providers',
   'control', 'Datensicherung und Wiederherstellung', 'mitigated_by',
   'Wiederherstellung in einer zweiten Region ist Teil des Backup-Konzepts.')
) AS v(id, s_type, s_name, t_type, t_name, link_type, context)
JOIN work_item s ON s.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
               AND s.type_key = v.s_type AND s.name LIKE v.s_name || '%' AND s.deleted_at IS NULL
JOIN work_item t ON t.org_id = s.org_id
               AND t.type_key = v.t_type AND t.name LIKE v.t_name || '%' AND t.deleted_at IS NULL
ON CONFLICT DO NOTHING;

-- ── Document approval chains ────────────────────────────────────────────────
-- One document mid-way (review done, approval pending) and one completed.
INSERT INTO document_approval_step
  (id, org_id, document_id, step_order, step_type, assignee_user_id, status, decision,
   comment, decided_at, created_by)
SELECT v.id::uuid, d.org_id, d.id, v.step_order,
       v.step_type::document_approval_step_type, v.assignee::uuid,
       v.status::document_approval_step_status,
       v.decision::document_approval_decision, v.comment,
       CASE WHEN v.days_ago IS NULL THEN NULL ELSE now() - make_interval(days => v.days_ago) END,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('62000000-0000-4000-8000-000000000021', 'd0000000-0000-0000-0000-000000000b08', 1, 'review',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'completed', 'approved',
   'Klassifizierungsstufen decken sich mit dem Verzeichnis der Verarbeitungstätigkeiten.', 4),
  ('62000000-0000-4000-8000-000000000022', 'd0000000-0000-0000-0000-000000000b08', 2, 'approval',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'pending', NULL, NULL, NULL),
  ('62000000-0000-4000-8000-000000000023', 'd0000000-0000-0000-0000-000000000b04', 1, 'review',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'completed', 'approved',
   'Eskalationswege und Meldefristen geprüft.', 40),
  ('62000000-0000-4000-8000-000000000024', 'd0000000-0000-0000-0000-000000000b04', 2, 'approval',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'completed', 'approved',
   'Freigegeben. Nächste Überprüfung nach der Notfallübung.', 38)
) AS v(id, document_id, step_order, step_type, assignee, status, decision, comment, days_ago)
JOIN document d ON d.id = v.document_id::uuid
ON CONFLICT (id) DO NOTHING;

-- ── Report schedules (inactive, see header) ─────────────────────────────────
INSERT INTO report_schedule
  (id, org_id, template_id, name, cron_expression, recipient_emails, output_format,
   is_active, created_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', rt.id, v.name, v.cron,
       v.recipients::jsonb, v.format::report_output_format, false,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('62000000-0000-4000-8000-000000000031', 'e2900000-0000-4000-8000-000000000101',
   'Risikoregister – monatlich an die Geschäftsführung', '0 7 1 * *',
   '["geschaeftsfuehrung@meridian-demo.example"]', 'pdf'),
  ('62000000-0000-4000-8000-000000000032', 'e2900000-0000-4000-8000-000000000102',
   'Kontrollwirksamkeit – quartalsweise an das Audit Committee', '0 7 1 1,4,7,10 *',
   '["audit-committee@meridian-demo.example"]', 'pdf'),
  ('62000000-0000-4000-8000-000000000033', 'e2900000-0000-4000-8000-000000000104',
   'ISMS-Status – wöchentlich an das Sicherheitsteam', '0 6 * * 1',
   '["security@meridian-demo.example"]', 'xlsx')
) AS v(id, template_id, name, cron, recipients, format)
JOIN report_template rt ON rt.id = v.template_id::uuid
ON CONFLICT (id) DO NOTHING;

-- ── Export schedules (inactive, see header) ─────────────────────────────────
-- is_active is a varchar column holding 'true' / 'false'.
INSERT INTO export_schedule
  (id, org_id, name, entity_types, format, cron_expression, recipient_emails, is_active, created_by)
VALUES
  ('62000000-0000-4000-8000-000000000041', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Risiken und Kontrollen – Wochenexport', '["risk", "control"]', 'xlsx', '0 6 * * 1',
   '["risikomanagement@meridian-demo.example"]', 'false',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('62000000-0000-4000-8000-000000000042', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Lieferanten und Verträge – Monatsexport', '["vendor", "contract"]', 'csv', '0 6 1 * *',
   '["einkauf@meridian-demo.example"]', 'false',
   'f6a7b8c9-d0e1-2345-f012-6789abcdef01')
ON CONFLICT (id) DO NOTHING;

-- ── Saved import column mappings ────────────────────────────────────────────
-- Source column of a typical spreadsheet -> import field of the entity
-- registry (apps/web/src/lib/import-export/entity-registry.ts).
INSERT INTO import_column_mapping (id, org_id, entity_type, name, mapping_json, created_by)
VALUES
  ('62000000-0000-4000-8000-000000000051', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'risk',
   'Risikoinventur (Excel der Fachbereiche)',
   '{"Risikobezeichnung": "title", "Kategorie": "risk_category", "Ursache": "risk_source",
     "Beschreibung": "description", "Abteilung": "department",
     "Eintrittswahrscheinlichkeit": "inherent_likelihood", "Auswirkung": "inherent_impact",
     "Verantwortlich (E-Mail)": "owner_email", "Nächste Überprüfung": "review_date"}',
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456'),
  ('62000000-0000-4000-8000-000000000052', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 'control',
   'Kontrollkatalog (Export Altsystem)',
   '{"Kontrolle": "title", "Art": "control_type", "Beschreibung": "description",
     "Turnus": "frequency", "Automatisierung": "automation_level",
     "Abteilung": "department", "Kontrollverantwortlicher": "owner_email"}',
   'a7b8c9d0-e1f2-3456-0123-789abcdef012')
ON CONFLICT (id) DO NOTHING;

-- ── Architecture contexts ───────────────────────────────────────────────────
INSERT INTO eam_context
  (id, org_id, name, description, context_type, valid_from, valid_to, status, is_default,
   predecessor_context_id, created_by)
VALUES
  ('62000000-0000-4000-8000-000000000061', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Ist-Architektur',
   'Heute betriebene Anwendungs- und Infrastrukturlandschaft.',
   'as_is', date_trunc('year', CURRENT_DATE)::date, NULL, 'active', true, NULL,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('62000000-0000-4000-8000-000000000062', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Zielbild Cloud-Migration',
   'Soll-Architektur nach Ablösung des eigenen Rechenzentrums.',
   'to_be', (date_trunc('year', CURRENT_DATE) + interval '1 year')::date, NULL, 'draft', false,
   '62000000-0000-4000-8000-000000000061',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('62000000-0000-4000-8000-000000000063', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'Szenario: Ausfall des primären Cloud-Providers',
   'Was-wäre-wenn-Betrachtung für die Notfallplanung.',
   'scenario', NULL, NULL, 'draft', false,
   '62000000-0000-4000-8000-000000000061',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0')
ON CONFLICT (id) DO NOTHING;

-- ── Regulatory calendar ─────────────────────────────────────────────────────
INSERT INTO regulatory_calendar_event
  (id, org_id, title, description, event_type, event_date, jurisdiction, framework,
   priority, reminder_days, is_completed, assignee_id)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.title, v.description,
       v.event_type, CURRENT_DATE + v.in_days, v.jurisdiction, v.framework,
       v.priority, v.reminder_days, v.done, v.assignee::uuid
FROM (VALUES
  ('62000000-0000-4000-8000-000000000071',
   'NIS2: Registrierung beim BSI aktualisieren',
   'Jährliche Bestätigung der Registrierungsdaten als wichtige Einrichtung.',
   'compliance_deadline', 21, 'DE', 'NIS2', 'high', 14, false,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('62000000-0000-4000-8000-000000000072',
   'DORA: Informationsregister an die Aufsicht übermitteln',
   'Register der IKT-Drittdienstleister in der aktuellen Fassung einreichen.',
   'reporting_deadline', 45, 'EU', 'DORA', 'critical', 30, false,
   'd4e5f6a7-b8c9-0123-def0-456789abcdef'),
  ('62000000-0000-4000-8000-000000000073',
   'EU AI Act: Pflichten für Hochrisiko-Systeme werden anwendbar',
   'Konformitätsbewertung und Registrierung der eingestuften Systeme abschließen.',
   'enforcement_date', 120, 'EU', 'EU AI Act', 'high', 60, false,
   'd4e5f6a7-b8c9-0123-def0-456789abcdef'),
  ('62000000-0000-4000-8000-000000000074',
   'CSRD: Nachhaltigkeitsbericht mit dem Lagebericht offenlegen',
   'ESRS-Berichterstattung für das abgelaufene Geschäftsjahr.',
   'reporting_deadline', 75, 'EU', 'CSRD', 'medium', 30, false, NULL),
  ('62000000-0000-4000-8000-000000000075',
   'Konsultation zu technischen Regulierungsstandards endet',
   'Stellungnahme über den Branchenverband abstimmen.',
   'consultation_end', 10, 'EU', 'DORA', 'low', 7, false, NULL),
  ('62000000-0000-4000-8000-000000000076',
   'DSGVO: Tätigkeitsbericht des Datenschutzbeauftragten vorlegen',
   'Jahresbericht an die Geschäftsführung.',
   'reporting_deadline', -6, 'DE', 'DSGVO', 'medium', 14, false,
   'd0e1f2a3-b4c5-6789-3456-abcdef012345'),
  ('62000000-0000-4000-8000-000000000077',
   'ISO 27001: Überwachungsaudit der Zertifizierungsstelle',
   'Erstes Überwachungsaudit im laufenden Zertifikatszyklus.',
   'compliance_deadline', -30, 'DE', 'ISO 27001', 'high', 30, true,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf')
) AS v(id, title, description, event_type, in_days, jurisdiction, framework, priority,
       reminder_days, done, assignee)
ON CONFLICT (id) DO NOTHING;
