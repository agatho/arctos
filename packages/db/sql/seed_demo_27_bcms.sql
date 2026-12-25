-- =============================================================================
-- ARCTOS demo data seed 27 -- business continuity: exercise findings, crisis
-- log and team, plan resources, supplier dependencies, essential processes
-- (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   bc_exercise_finding       exercise detail, exercise gate check
--   crisis_log                crisis cockpit timeline
--   bcp_resource              plan detail
--   crisis_team_member        crisis cockpit, call list
--   bia_supplier_dependency   BIA process impact detail
--   essential_process         BCMS dashboard
--
-- seed_demo_05 already creates a completed tabletop exercise, an activated
-- and a standby crisis, an approved IT contingency plan and two BIAs with
-- process impacts. Everything that hangs off them was missing: the
-- activated crisis showed no timeline and no team.
--
-- Values are the ones the API validates against
-- (packages/shared/src/schemas/bcms.ts). Essential processes are derived
-- the way POST /bcms/bia/[id]/finalize derives them: one per impact of the
-- approved BIA marked essential, carrying that impact's priority, MTPD and
-- RTO. Justification and emergency officer are what the BCM manager adds
-- afterwards.
--
-- The crisis log is the one place that is not on fixed dates. seed_demo_05
-- activates the crisis at now() - 30 hours, so the timeline is anchored on
-- that activation time, not on the clock -- a log that started before its
-- crisis would be nonsense. Phone numbers are internal extensions, not
-- dialable numbers.
--
-- Depends on: seed_demo_00 (personas), seed_demo_01 (assets), seed_demo_04
-- (vendors), seed_demo_05 (exercise, crises, plan, BIAs).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e2700000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', true);
SELECT set_config('app.current_user_email', 'demo.bcm@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Lisa Wagner', true);

-- -----------------------------------------------------------------------------
-- Findings of the ransomware tabletop exercise.
-- -----------------------------------------------------------------------------
INSERT INTO bc_exercise_finding (id, exercise_id, org_id, title, description, severity,
                                 recommendation, created_by)
SELECT v.id::uuid, e.id, e.org_id, v.title, v.descr, v.severity, v.rec,
       'e5f6a7b8-c9d0-1234-ef01-56789abcdef0'
FROM (VALUES
  ('e2700000-0000-4000-8000-000000000101', 'Meldekette nach NIS2 nicht eingeuebt',
   'Wer die Fruehwarnung innerhalb von 24 Stunden abgibt und mit welchem Inhalt, musste waehrend der Uebung erst geklaert werden.',
   'major', 'Meldeweg mit Vorlage und Vertretung im Notfallhandbuch festlegen und in der naechsten Uebung pruefen.'),
  ('e2700000-0000-4000-8000-000000000102', 'Kontaktliste des Krisenstabs veraltet',
   'Zwei Durchwahlen waren nicht mehr vergeben, eine Vertretung hatte das Unternehmen verlassen.',
   'minor', 'Kontaktliste quartalsweise gegen das Personalverzeichnis abgleichen.'),
  ('e2700000-0000-4000-8000-000000000103', 'Entscheidungen nicht durchgehend protokolliert',
   'In der ersten Stunde wurden drei Entscheidungen muendlich getroffen und erst spaeter nachgetragen.',
   'observation', 'Protokollfuehrung als feste Rolle im Krisenstab benennen.')
) AS v(id, title, descr, severity, rec)
JOIN bc_exercise e ON e.id = 'd0000000-0000-0000-0000-000000000860'
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Crisis teams. Roles from addCrisisTeamMemberSchema.
-- -----------------------------------------------------------------------------
INSERT INTO crisis_team_member (id, crisis_scenario_id, org_id, user_id, role, is_primary,
                                deputy_user_id, phone_number)
SELECT v.id::uuid, c.id, c.org_id, v.member::uuid, v.role, v.primary_member,
       v.deputy::uuid, v.phone
FROM (VALUES
  -- ransomware crisis (activated)
  ('e2700000-0000-4000-8000-000000000201', 'd0000000-0000-0000-0000-000000000850', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'crisis_lead',   true,  'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 'Durchwahl 4101'),
  ('e2700000-0000-4000-8000-000000000202', 'd0000000-0000-0000-0000-000000000850', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'technical',     true,  NULL,                                   'Durchwahl 4102'),
  ('e2700000-0000-4000-8000-000000000203', 'd0000000-0000-0000-0000-000000000850', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'communication', true,  NULL,                                   'Durchwahl 4103'),
  ('e2700000-0000-4000-8000-000000000204', 'd0000000-0000-0000-0000-000000000850', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', 'legal',         true,  NULL,                                   'Durchwahl 4104'),
  ('e2700000-0000-4000-8000-000000000205', 'd0000000-0000-0000-0000-000000000850', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 'logistics',     false, NULL,                                   'Durchwahl 4105'),
  -- data centre outage (standby)
  ('e2700000-0000-4000-8000-000000000206', 'd0000000-0000-0000-0000-000000000851', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 'crisis_lead',   true,  '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'Durchwahl 4105'),
  ('e2700000-0000-4000-8000-000000000207', 'd0000000-0000-0000-0000-000000000851', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'technical',     true,  NULL,                                   'Durchwahl 4102')
) AS v(id, crisis, member, role, primary_member, deputy, phone)
JOIN crisis_scenario c ON c.id = v.crisis::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Timeline of the activated crisis, anchored on its activation time.
-- Entry types from addCrisisLogEntrySchema.
-- -----------------------------------------------------------------------------
INSERT INTO crisis_log (id, crisis_scenario_id, org_id, "timestamp", entry_type, title,
                        description, created_by)
SELECT v.id::uuid, c.id, c.org_id, c.activated_at + v.after::interval, v.etype, v.title,
       v.descr, v.author::uuid
FROM (VALUES
  ('e2700000-0000-4000-8000-000000000301', '0 minutes',  'status_change', 'Krise ausgerufen (Stufe 3)',
   'Verschluesselte Dateien auf zwei Dateiservern gemeldet; Krisenstab einberufen.', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e2700000-0000-4000-8000-000000000302', '20 minutes', 'decision', 'Betroffene Netzsegmente getrennt',
   'Verwaltungsnetz und Dateiserver vom Produktionsnetz getrennt; Produktion laeuft weiter.', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e2700000-0000-4000-8000-000000000303', '45 minutes', 'communication', 'Geschaeftsfuehrung informiert',
   'Lagebild und naechste Schritte telefonisch, Bestaetigung per E-Mail.', 'd4e5f6a7-b8c9-0123-def0-456789abcdef'),
  ('e2700000-0000-4000-8000-000000000304', '2 hours',    'observation', 'Ausmass eingegrenzt',
   'Keine Verschluesselung ausserhalb der beiden Dateiserver; Sicherungen unberuehrt.', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('e2700000-0000-4000-8000-000000000305', '3 hours',    'action', 'Wiederherstellung aus der Sicherung gestartet',
   'Ruecksicherung des ersten Dateiservers aus der Sicherung der Vornacht.', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('e2700000-0000-4000-8000-000000000306', '5 hours',    'decision', 'Pruefung auf Datenabfluss beauftragt',
   'Externe Forensik beauftragt; Entscheidung ueber eine Meldung nach Art. 33 DSGVO folgt deren Ergebnis.', 'd0e1f2a3-b4c5-6789-3456-abcdef012345'),
  ('e2700000-0000-4000-8000-000000000307', '18 hours',   'communication', 'Fruehwarnung an die zustaendige Behoerde',
   'Fruehwarnung nach NIS2 innerhalb der 24-Stunden-Frist abgegeben.', 'd4e5f6a7-b8c9-0123-def0-456789abcdef')
) AS v(id, after, etype, title, descr, author)
JOIN crisis_scenario c ON c.id = 'd0000000-0000-0000-0000-000000000850' AND c.activated_at IS NOT NULL
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Resources of the IT contingency plan. Types and priorities from the API.
-- -----------------------------------------------------------------------------
INSERT INTO bcp_resource (id, bcp_id, org_id, resource_type, name, description, quantity,
                          asset_id, is_available_offsite, alternative_resource, priority)
SELECT v.id::uuid, b.id, b.org_id, v.rtype::resource_type, v.name, v.descr, v.qty,
       (SELECT a.id FROM asset a WHERE a.id = v.asset::uuid), v.offsite, v.alt, v.prio
FROM (VALUES
  ('e2700000-0000-4000-8000-000000000401', 'people',    'IT-Bereitschaft', 'Rufbereitschaft rund um die Uhr, zwei Personen je Schicht.', 6, NULL, true, 'Dienstleister fuer IT-Notfallunterstuetzung', 'required'),
  ('e2700000-0000-4000-8000-000000000402', 'it_system', 'ERP-System', NULL, 1, 'd0000000-0000-0000-0000-000000000402', false, 'Notbetrieb mit Papierbelegen fuer 48 Stunden', 'required'),
  ('e2700000-0000-4000-8000-000000000403', 'it_system', 'Backup-System', 'Unveraenderliche Sicherungen, getrennt vom Verwaltungsnetz.', 1, 'd0000000-0000-0000-0000-00000000040a', true, NULL, 'required'),
  ('e2700000-0000-4000-8000-000000000404', 'facility',  'Ausweichrechenzentrum', 'Zweiter Standort mit vorbereiteter Infrastruktur.', 1, NULL, true, NULL, 'required'),
  ('e2700000-0000-4000-8000-000000000405', 'supplier',  'Cloud-Betreiber', 'Bereitstellung der Ersatzumgebung nach Vertrag.', 1, NULL, true, NULL, 'required'),
  ('e2700000-0000-4000-8000-000000000406', 'data',      'Sicherungskopien der Dateiserver', 'Taeglich, 30 Tage aufbewahrt.', 1, NULL, true, NULL, 'required'),
  ('e2700000-0000-4000-8000-000000000407', 'equipment', 'Ersatz-Notebooks', 'Vorkonfiguriert, im Lager versiegelt.', 20, NULL, false, 'Beschaffung ueber den Rahmenvertrag binnen drei Tagen', 'nice_to_have')
) AS v(id, rtype, name, descr, qty, asset, offsite, alt, prio)
JOIN bcp b ON b.id = 'd0000000-0000-0000-0000-000000000820'
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Supplier dependencies of the BIA process impacts.
-- -----------------------------------------------------------------------------
INSERT INTO bia_supplier_dependency (id, bia_process_impact_id, org_id, supplier_name,
                                     vendor_id, service, is_critical, alternative_available,
                                     switchover_time_hours, notes)
SELECT v.id::uuid, i.id, i.org_id, ven.name, ven.id, v.service, v.critical, v.alt,
       v.switchover, v.notes
FROM (VALUES
  ('e2700000-0000-4000-8000-000000000501', 'd0000000-0000-0000-0000-000000000810', 'd0000000-0000-0000-0000-000000000701', 'Hosting der Protokollierung und des Ticketsystems', true,  false, NULL, 'Kein zweiter Anbieter; Exit-Strategie in Arbeit.'),
  ('e2700000-0000-4000-8000-000000000502', 'd0000000-0000-0000-0000-000000000810', 'd0000000-0000-0000-0000-000000000705', 'Forensik-Unterstuetzung auf Abruf',               false, true,  24,   NULL),
  ('e2700000-0000-4000-8000-000000000503', 'd0000000-0000-0000-0000-000000000811', 'd0000000-0000-0000-0000-000000000705', 'Betrieb der Testumgebung',                        false, true,  48,   NULL),
  ('e2700000-0000-4000-8000-000000000504', 'd0000000-0000-0000-0000-000000000812', 'd0000000-0000-0000-0000-000000000702', 'Lieferantenstamm im CRM',                          true,  false, NULL, NULL),
  ('e2700000-0000-4000-8000-000000000505', 'd0000000-0000-0000-0000-000000000813', 'd0000000-0000-0000-0000-000000000701', 'Hosting der Protokollierung',                      true,  false, NULL, NULL)
) AS v(id, impact, vendor, service, critical, alt, switchover, notes)
JOIN bia_process_impact i ON i.id = v.impact::uuid
JOIN vendor ven ON ven.id = v.vendor::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Essential processes, derived from the approved BIA like /finalize does.
-- UNIQUE (org_id, process_id): the bare ON CONFLICT also covers a process a
-- user already marked by finalising a BIA.
-- -----------------------------------------------------------------------------
INSERT INTO essential_process (id, org_id, process_id, bia_assessment_id, priority_ranking,
                               mtpd_hours, rto_hours, justification, emergency_officer_id)
SELECT ('e2700000-0000-4000-8000-0000000006' || lpad(row_number() OVER (ORDER BY i.priority_ranking)::text, 2, '0'))::uuid,
       i.org_id, i.process_id, i.bia_assessment_id, coalesce(i.priority_ranking, 99),
       i.mtpd_hours, i.rto_hours,
       CASE i.process_id
         WHEN 'd0000000-0000-0000-0000-000000000c01' THEN 'Ohne Vorfallbehandlung laufen die Meldefristen nach NIS2 und DSGVO ungeprueft ab.'
         WHEN 'd0000000-0000-0000-0000-000000000c02' THEN 'Notfall-Changes sind Voraussetzung fuer jede Wiederherstellung.'
       END,
       'e5f6a7b8-c9d0-1234-ef01-56789abcdef0'
FROM bia_process_impact i
JOIN bia_assessment b ON b.id = i.bia_assessment_id
WHERE b.id = 'd0000000-0000-0000-0000-000000000801'
  AND i.is_essential
  AND i.mtpd_hours IS NOT NULL AND i.rto_hours IS NOT NULL
ON CONFLICT DO NOTHING;
