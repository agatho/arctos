-- =============================================================================
-- ARCTOS demo data seed 28 -- DORA: ICT risks, incidents, third-party
-- providers, threat-led penetration tests, information sharing and the
-- NIS2 cross-reference (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured all six DORA tables as read by
-- the product and written by no seed; the DORA dashboard and its six list
-- views opened empty, although the tenant already carries a DORA risk
-- (seed_demo_data) and a DORA control (seed_demo_11).
--
-- Values are the ones the API validates against
-- (packages/shared/src/schemas/dora.ts). Reporting deadlines are computed
-- the way POST /dora/ict-incidents computes them: initial report 4 hours,
-- intermediate report 72 hours, final report 30 days after detection.
--
-- Dates are fixed. Against 2026-10-20: one major incident closed with all
-- three reports sent on time, one significant incident contained with its
-- final report due in two days, one minor incident still under
-- investigation; one test completed with findings in remediation, one
-- planned.
--
-- Supervisors are named by their function; test providers and recipients
-- are described, not named.
--
-- Depends on: seed_demo_00 (personas). Provider names match the vendors of
-- seed_demo_04, which DORA keeps as its own register.
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING (the code columns are
-- unique per org as well, hence the bare clause).
-- Deterministic ids: e2800000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- -----------------------------------------------------------------------------
-- ICT third-party providers (register of information, Art. 28).
-- -----------------------------------------------------------------------------
INSERT INTO dora_ict_provider (id, org_id, provider_code, name, legal_entity, jurisdiction,
                               service_description, service_type, criticality, contract_ref,
                               contract_start_date, contract_end_date, data_processed,
                               subcontractors, exit_strategy, risk_assessment, last_audit_date,
                               next_audit_date, compliance_status, owner_id, status)
SELECT v.id::uuid, o.id, v.code, v.name, v.legal, v.juris, v.descr, v.stype, v.crit, v.cref,
       v.cstart::date, v.cend::date, v.data::jsonb, v.subs::jsonb, v.exit_strategy,
       v.ra::jsonb, v.last_audit::date, v.next_audit::date, v.compliance,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf', v.status
FROM (VALUES
  ('e2800000-0000-4000-8000-000000000101', 'ICT-001', 'CloudNova GmbH', 'CloudNova GmbH', 'DE',
   'Betrieb der Cloud-Infrastruktur fuer ERP, CRM und Zahlungsschnittstelle.', 'cloud', 'critical', 'V-2024-017',
   '2024-04-01', '2027-03-31', '["Kundenstammdaten","Zahlungsdaten","Protokolldaten"]',
   '[{"name":"Colocation-Anbieter, Rechenzentrum Frankfurt","country":"DE","service":"Stellplatz und Strom"}]',
   'Zweiter Anbieter fuer Infrastruktur ausgeschrieben; Datenexport monatlich geprobt; Uebergangsfrist zwoelf Monate vertraglich vereinbart.',
   '{"concentrationRisk":"high","substitutability":"difficult","lastAssessed":"2026-05-14"}',
   '2026-05-14', '2027-05-14', 'partially_compliant', 'active'),
  ('e2800000-0000-4000-8000-000000000102', 'ICT-002', 'SalesTech CRM', 'SalesTech CRM', 'DE',
   'CRM-Software als Dienst.', 'software', 'important', 'V-2023-044',
   '2023-01-01', '2026-12-31', '["Kundenstammdaten","Kommunikationshistorie"]',
   '[{"name":"Supportdienstleister des Anbieters","country":"US","service":"Stoerungsbehebung"}]',
   'Export ueber Standardschnittstelle; Wechsel auf ein anderes CRM in sechs Monaten machbar.',
   '{"concentrationRisk":"medium","substitutability":"moderate","lastAssessed":"2026-03-12"}',
   '2025-11-03', '2026-11-03', 'pending', 'under_review'),
  ('e2800000-0000-4000-8000-000000000103', 'ICT-003', 'PayPilot AG', 'PayPilot AG', 'DE',
   'Lohn- und Gehaltsabrechnung einschliesslich Zahlungsdateien.', 'data_processing', 'important', 'V-2023-031',
   '2023-07-01', NULL, '["Beschaeftigtendaten","Bankverbindungen"]',
   '[{"name":"Unterauftragnehmer fuer Fernwartung","country":"IN","service":"Fernwartung"}]',
   'Rueckfall auf manuelle Abrechnung fuer einen Monat dokumentiert.',
   '{"concentrationRisk":"low","substitutability":"moderate","lastAssessed":"2025-10-08"}',
   '2025-10-08', '2026-10-08', 'compliant', 'active'),
  ('e2800000-0000-4000-8000-000000000104', 'ICT-004', 'ITConsult Partners', 'ITConsult Partners', 'DE',
   'Beratung und Forensik auf Abruf.', 'consulting', 'standard', 'V-2025-002',
   '2025-01-01', '2026-12-31', '[]', '[]', NULL,
   '{"concentrationRisk":"low","substitutability":"easy"}',
   NULL, NULL, 'compliant', 'active')
) AS v(id, code, name, legal, juris, descr, stype, crit, cref, cstart, cend, data, subs,
       exit_strategy, ra, last_audit, next_audit, compliance, status)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- ICT risks (Art. 6 to 16).
-- -----------------------------------------------------------------------------
INSERT INTO dora_ict_risk (id, org_id, risk_code, title, description, dora_article_ref,
                           ict_asset_type, threat_category, vulnerability_description,
                           likelihood, impact, risk_level, residual_risk_level,
                           treatment_strategy, treatment_plan, existing_controls,
                           affected_services, owner_id, review_date, status)
SELECT v.id::uuid, o.id, v.code, v.title, v.descr, v.art, v.atype, v.threat, v.vuln,
       v.lik, v.imp, v.lvl, v.resid, v.strat, v.plan, v.ctl::jsonb, v.svc::jsonb,
       v.owner::uuid, v.review::date, v.status
FROM (VALUES
  ('e2800000-0000-4000-8000-000000000201', 'DORA-R-001', 'Ausfall des Cloud-Betreibers fuer kritische Dienste',
   'Zahlungsschnittstelle, ERP und CRM laufen bei einem Anbieter.', 'Art. 28', 'cloud_service', 'third_party_failure',
   'Kein zweiter Anbieter; Wiederanlauf haengt an dessen Rechenzentren.',
   'medium', 'very_high', 'critical', 'high', 'mitigate',
   'Zweiten Anbieter fuer die Zahlungsschnittstelle bis Q2/2027 anbinden.',
   '[{"controlId":"d0000000-0000-0000-0000-000000001107","controlName":"Multi-Cloud Exit-Strategie","effectiveness":"planned"},{"controlId":"d0000000-0000-0000-0000-000000000203","controlName":"Datensicherung und Wiederherstellung","effectiveness":"partial"}]',
   '[{"serviceId":"payments","serviceName":"Zahlungsschnittstelle","criticality":"critical"},{"serviceId":"erp","serviceName":"ERP","criticality":"critical"}]',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-12-15', 'treated'),
  ('e2800000-0000-4000-8000-000000000202', 'DORA-R-002', 'Kompromittierte Konten im Zahlungsverkehr',
   'Freigabe von Zahlungen mit uebernommenen Zugangsdaten.', 'Art. 9', 'software', 'cyber_attack',
   'Zweiter Faktor fuer die Zahlungsfreigabe nur fuer Betraege ueber 50.000 EUR.',
   'high', 'high', 'high', 'medium', 'mitigate',
   'Zweiten Faktor fuer jede Freigabe erzwingen.',
   '[{"controlId":"d0000000-0000-0000-0000-000000001102","controlName":"Privileged Access Management (PAM)","effectiveness":"partial"}]',
   '[{"serviceId":"payments","serviceName":"Zahlungsschnittstelle","criticality":"critical"}]',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-11-30', 'assessed'),
  ('e2800000-0000-4000-8000-000000000203', 'DORA-R-003', 'Unvollstaendiges Register der IKT-Drittdienstleister',
   'Unterauftragnehmer der Anbieter sind nicht durchgehend erfasst.', 'Art. 28', 'third_party', 'human_error', NULL,
   'medium', 'medium', 'medium', 'low', 'mitigate',
   'Jaehrliche Abfrage der Unterauftragnehmer in den Lieferantenfragebogen aufnehmen.',
   '[]', '[]',
   'f6a7b8c9-d0e1-2345-f012-6789abcdef01', '2027-01-31', 'treated'),
  ('e2800000-0000-4000-8000-000000000204', 'DORA-R-004', 'Wiederherstellung des Kernbankensystems nicht geprobt',
   'Die Wiederherstellung aus der Sicherung wurde zuletzt 2024 vollstaendig geprobt.', 'Art. 11', 'data', 'system_failure', NULL,
   'low', 'very_high', 'high', NULL, NULL, NULL, '[]', '[]',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', '2026-11-15', 'identified')
) AS v(id, code, title, descr, art, atype, threat, vuln, lik, imp, lvl, resid, strat, plan,
       ctl, svc, owner, review, status)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- ICT-related incidents (Art. 17 to 19), deadlines as the create route sets
-- them.
-- -----------------------------------------------------------------------------
INSERT INTO dora_ict_incident (id, org_id, incident_code, title, description, incident_type,
                               classification, affected_services, affected_clients,
                               financial_impact, geographic_scope, root_cause, detected_at,
                               resolved_at, initial_report_due, initial_report_sent,
                               intermediate_report_due, intermediate_report_sent,
                               final_report_due, final_report_sent, reporting_authority,
                               remediation_actions, lessons_learned, handler_id, status)
SELECT v.id::uuid, o.id, v.code, v.title, v.descr, v.itype, v.class, v.svc::jsonb, v.clients,
       v.fin, v.geo::text[], v.cause, v.detected::timestamptz, v.resolved::timestamptz,
       v.detected::timestamptz + interval '4 hours', v.sent1::timestamptz,
       v.detected::timestamptz + interval '72 hours', v.sent2::timestamptz,
       v.detected::timestamptz + interval '30 days', v.sent3::timestamptz,
       v.authority, v.actions::jsonb, v.lessons, v.handler::uuid, v.status
FROM (VALUES
  ('e2800000-0000-4000-8000-000000000301', 'DORA-INC-2026-001', 'Ausfall der Zahlungsschnittstelle beim Cloud-Betreiber',
   'Die Zahlungsschnittstelle war acht Stunden nicht erreichbar; eingehende Zahlungsdateien wurden nicht verarbeitet.',
   'third_party_failure', 'major',
   '[{"serviceId":"payments","serviceName":"Zahlungsschnittstelle"}]', 1240, 85000, '{DE,AT}',
   'Fehlerhaftes Update der Lastverteilung beim Anbieter, ohne Rueckfallebene ausgerollt.',
   '2026-03-04 07:12:00+00', '2026-03-04 15:40:00+00',
   '2026-03-04 10:30:00+00', '2026-03-06 16:00:00+00', '2026-03-27 12:00:00+00',
   'Zustaendige Finanzaufsicht',
   '[{"action":"Rueckfallebene fuer Updates vertraglich verlangen","assignee":"Michael Hoffmann","deadline":"2026-06-30","status":"done"},{"action":"Zweiten Anbieter fuer die Zahlungsschnittstelle anbinden","assignee":"Sarah Mueller","deadline":"2027-06-30","status":"in_progress"}]',
   'Die Abhaengigkeit von einem Anbieter war bekannt, ihr Ausmass nicht: drei als unabhaengig gefuehrte Dienste fielen gemeinsam aus.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'closed'),
  ('e2800000-0000-4000-8000-000000000302', 'DORA-INC-2026-002', 'Phishing mit uebernommenem Konto im Zahlungsverkehr',
   'Ueber ein uebernommenes Konto wurde eine Zahlungsfreigabe versucht und vom Vier-Augen-Prinzip gestoppt.',
   'cyber_attack', 'significant',
   '[{"serviceId":"payments","serviceName":"Zahlungsfreigabe"}]', 0, 0, '{DE}',
   NULL,
   '2026-09-22 13:05:00+00', NULL,
   '2026-09-22 16:40:00+00', '2026-09-25 11:00:00+00', NULL,
   'Zustaendige Finanzaufsicht',
   '[{"action":"Zweiten Faktor fuer jede Zahlungsfreigabe erzwingen","assignee":"Markus Bauer","deadline":"2026-11-30","status":"in_progress"}]',
   NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'contained'),
  ('e2800000-0000-4000-8000-000000000303', 'DORA-INC-2026-003', 'Kurzzeitige Stoerung des Kundenportals',
   'Das Kundenportal antwortete 40 Minuten lang nur verzoegert.',
   'system_outage', 'minor',
   '[{"serviceId":"portal","serviceName":"Kundenportal"}]', 0, NULL, '{DE}',
   NULL,
   '2026-10-18 08:20:00+00', NULL,
   NULL, NULL, NULL,
   NULL, '[]', NULL, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'investigating')
) AS v(id, code, title, descr, itype, class, svc, clients, fin, geo, cause, detected, resolved,
       sent1, sent2, sent3, authority, actions, lessons, handler, status)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Threat-led penetration tests (Art. 26, 27).
-- -----------------------------------------------------------------------------
INSERT INTO dora_tlpt_plan (id, org_id, plan_code, title, description, test_type, scope,
                            target_systems, threat_scenarios, test_provider, leader_id,
                            planned_start_date, planned_end_date, actual_start_date,
                            actual_end_date, findings, findings_summary, remediation_deadline,
                            status, regulatory_notified)
SELECT v.id::uuid, o.id, v.code, v.title, v.descr, v.ttype, v.scope, v.targets::jsonb,
       v.scen::jsonb, v.provider, '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
       v.ps::date, v.pe::date, v.as_::date, v.ae::date, v.findings::jsonb, v.summary,
       v.deadline::date, v.status, v.notified
FROM (VALUES
  ('e2800000-0000-4000-8000-000000000401', 'TLPT-2026-01', 'Red-Team-Test Zahlungsverkehr',
   'Angriff auf die Zahlungsfreigabe von aussen und mit einem uebernommenen Konto.', 'red_team',
   'Zahlungsschnittstelle, Freigabe-Workflow, Verzeichnisdienst.',
   '[{"systemId":"payments","systemName":"Zahlungsschnittstelle","criticality":"critical"},{"systemId":"directory","systemName":"Verzeichnisdienst","criticality":"critical"}]',
   '[{"scenario":"Uebernahme eines Freigabekontos","threatActor":"organisierte Kriminalitaet","technique":"Phishing mit Sitzungsuebernahme"},{"scenario":"Seitliche Bewegung zum Zahlungsserver","threatActor":"organisierte Kriminalitaet","technique":"Missbrauch von Dienstkonten"}]',
   'externer Red-Team-Dienstleister nach TIBER-Rahmenwerk', '2026-05-04', '2026-06-12', '2026-05-04', '2026-06-19',
   '[{"severity":"high","description":"Sitzungscookies der Freigabeanwendung ohne Bindung an das Geraet","recommendation":"Sitzungen an das Geraet binden und Freigaben neu authentisieren"},{"severity":"medium","description":"Dienstkonto mit dauerhaften Domaenenrechten","recommendation":"Rechte zeitlich begrenzen"}]',
   'Zwei Befunde; die Freigabe selbst hielt dem Vier-Augen-Prinzip stand.', '2026-12-31', 'remediation', true),
  ('e2800000-0000-4000-8000-000000000402', 'TLPT-2027-01', 'Vollstaendiger TLPT kritische Funktionen',
   'Pflichttest nach Art. 26 fuer alle kritischen oder wichtigen Funktionen.', 'full_tlpt',
   'Alle kritischen Funktionen einschliesslich der beim Cloud-Betreiber betriebenen.',
   '[]', '[]', 'Ausschreibung laeuft', '2027-04-01', '2027-07-31', NULL, NULL,
   '[]', NULL, NULL, 'planned', false)
) AS v(id, code, title, descr, ttype, scope, targets, scen, provider, ps, pe, as_, ae, findings,
       summary, deadline, status, notified)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Information sharing (Art. 45).
-- -----------------------------------------------------------------------------
INSERT INTO dora_information_sharing (id, org_id, title, sharing_type, content, classification,
                                      recipient_groups, source_incident_id, shared_at,
                                      shared_by, anonymized, status)
SELECT v.id::uuid, o.id, v.title, v.stype, v.content, v.class, v.groups::jsonb,
       (SELECT i.id FROM dora_ict_incident i WHERE i.id = v.incident::uuid),
       v.shared_at::timestamptz, v.shared_by::uuid, true, v.status
FROM (VALUES
  ('e2800000-0000-4000-8000-000000000501', 'Ausfall nach Update der Lastverteilung beim Cloud-Betreiber',
   'incident_info',
   'Ein ohne Rueckfallebene ausgerolltes Update der Lastverteilung legte bei einem Cloud-Betreiber mehrere Dienste gleichzeitig still. Empfehlung: Rueckfallebene fuer Updates vertraglich verlangen und als unabhaengig gefuehrte Dienste auf gemeinsame Abhaengigkeiten pruefen.',
   'tlp_amber', '[{"groupName":"Informationsverbund der Finanzbranche","contactEmails":["verbund@sharing.example"]}]',
   'e2800000-0000-4000-8000-000000000301', '2026-04-10 09:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'shared'),
  ('e2800000-0000-4000-8000-000000000502', 'Phishing-Welle gegen Freigabekonten',
   'threat_intelligence',
   'Seit September gezielte Phishing-Mails an Personen mit Zahlungsfreigabe, mit Sitzungsuebernahme statt Passwortdiebstahl.',
   'tlp_green', '[{"groupName":"Informationsverbund der Finanzbranche","contactEmails":["verbund@sharing.example"]}]',
   'e2800000-0000-4000-8000-000000000302', NULL, NULL, 'draft')
) AS v(id, title, stype, content, class, groups, incident, shared_at, shared_by, status)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- DORA / NIS2 cross-reference.
-- -----------------------------------------------------------------------------
INSERT INTO dora_nis2_cross_ref (id, org_id, dora_article, dora_requirement, nis2_article,
                                 nis2_requirement, overlap_type, compliance_status, notes,
                                 assessed_by, assessed_at)
SELECT v.id::uuid, o.id, v.dora, v.dreq, v.nis2, v.nreq, v.overlap, v.status, v.notes,
       CASE WHEN v.status <> 'not_assessed' THEN '8c148f0a-f558-4a9f-8886-a3d7096da6cf'::uuid END,
       CASE WHEN v.status <> 'not_assessed' THEN timestamptz '2026-06-30 10:00:00+00' END
FROM (VALUES
  ('e2800000-0000-4000-8000-000000000601', 'Art. 5', 'Leitungsorgan traegt die Verantwortung fuer das IKT-Risikomanagement.',
   'Art. 20', 'Leitungsorgane billigen und ueberwachen die Risikomanagementmassnahmen.', 'full_overlap', 'compliant', NULL),
  ('e2800000-0000-4000-8000-000000000602', 'Art. 6', 'Solider, umfassender und dokumentierter IKT-Risikomanagementrahmen.',
   'Art. 21', 'Geeignete und verhaeltnismaessige Risikomanagementmassnahmen.', 'partial_overlap', 'partially_compliant',
   'DORA verlangt die jaehrliche Ueberpruefung des Rahmens; offen bis zur Freigabe von DORA IKT-Risikorahmenwerk.'),
  ('e2800000-0000-4000-8000-000000000603', 'Art. 19', 'Meldung schwerwiegender IKT-bezogener Vorfaelle in drei Stufen.',
   'Art. 23', 'Fruehwarnung, Meldung und Abschlussbericht erheblicher Sicherheitsvorfaelle.', 'partial_overlap', 'compliant',
   'Fristen weichen ab; der Vorfallprozess fuehrt beide Fristketten.'),
  ('e2800000-0000-4000-8000-000000000604', 'Art. 28', 'Management des IKT-Drittparteienrisikos mit Informationsregister.',
   'Art. 21 Abs. 2 lit. d', 'Sicherheit der Lieferkette.', 'partial_overlap', 'partially_compliant',
   'Register der Unterauftragnehmer unvollstaendig (DORA-R-003).'),
  ('e2800000-0000-4000-8000-000000000605', 'Art. 26', 'Bedrohungsorientierte Penetrationstests mindestens alle drei Jahre.',
   NULL, NULL, 'dora_only', 'partially_compliant', 'Erster vollstaendiger TLPT fuer 2027 geplant.'),
  ('e2800000-0000-4000-8000-000000000606', 'Art. 45', 'Vereinbarungen ueber den Austausch von Informationen zu Cyberbedrohungen.',
   'Art. 29', 'Freiwilliger Austausch von Cybersicherheitsinformationen.', 'full_overlap', 'not_assessed', NULL)
) AS v(id, dora, dreq, nis2, nreq, overlap, status, notes)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;
