-- =============================================================================
-- ARCTOS demo data seed 64 -- incident timelines, NIS2 reporting, materiality
-- IROs, programme step links and calendar completions (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed. Each one was checked to have a page a tester reaches:
--
--   incident_timeline_entry             timeline tab          (isms/incidents/[id])
--   nis2_incident_report                Art. 23 tracker       (isms/nis2/reporting)
--   materiality_iro                     IRO panel             (esg/materiality/[year])
--   materiality_stakeholder_engagement  engagement panel      (esg/materiality/[year])
--   programme_step_link                 links of a step       (programmes/[id]/steps/[stepId])
--   compliance_calendar_completion      occurrences done      (calendar)
--
-- A second security incident is added, because the demo tenant had exactly
-- one (the ransomware attack of March 2026, seed 02) and the NIS2 tracker
-- needs an incident whose reporting chain is still running. Its detection
-- time is relative to the day of seeding; the three NIS2 reports hang off it:
-- early warning (24 h) acknowledged, incident notification (72 h) submitted,
-- final report (one month, counted from detection) still a draft and not yet
-- due. created_at lies in the past, so the playbook-suggestion worker, which
-- looks at incidents created in the last 15 minutes, does not pick it up.
--
-- Timeline entries carry the action types of createIncidentTimelineEntrySchema
-- (detection, triage, containment, ...). The database accepts them since
-- migration 0547; before it the CHECK of migration 0125 allowed a different
-- vocabulary and only 'other' passed both.
--
-- NOT seeded: playbook_activation. A database migrated from zero has no
-- playbook_template (migration 0028 seeds them for "the first organization"
-- and finds none), and an active activation is escalated by the
-- playbook-phase-escalation worker.
--
-- IROs are rows as POST /esg/materiality/[year]/iro writes them: enum values
-- of createIroSchema, both scores 0-100, is_material left to the
-- compute_materiality_score() trigger (threshold 50 on either axis).
--
-- Programme step links name their target by id and take the label from the
-- target itself; the 'link.created' journey event of the POST route is
-- written with them. Without the journey steps of seed 17 both statements
-- select nothing.
--
-- Calendar completions call compliance_calendar_occurrence() with the same
-- arguments as the completion route, so occurrence_at is the date the
-- calendar itself computes. One occurrence per recurring series stays open.
--
-- Depends on: seed_demo_00_platform (org, personas), seed_demo_01 (assets,
--             controls), seed_demo_02 (incident), seed_demo_08 (documents),
--             seed_demo_data / seed_demo_11 (risks), seed_demo_17 (journey
--             steps), seed_demo_19 + seed_demo_43 (materiality assessment),
--             seed_demo_48 (calendar events).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING; journey events are guarded
--             by "no event for this link yet".
-- Deterministic ids: 64000000-0000-4000-8000-0000000000NN, completions
--             64000000-0000-4000-8000-7EEENNNNNNNN (event, occurrence index).
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- ── Second security incident: DDoS on the customer portal ───────────────────
-- Detected twelve days before seeding, recovered four days later.
INSERT INTO security_incident
  (id, org_id, element_id, title, description, severity, status, incident_type,
   detected_at, reported_by, assigned_to, affected_asset_ids, is_data_breach,
   root_cause, remediation_actions, created_at, updated_at, created_by, updated_by)
SELECT '64000000-0000-4000-8000-000000000001', o.id, 'INC00000043',
       'DDoS-Angriff auf Kundenportal und Auftragsschnittstelle',
       'Volumetrischer Angriff mit anschließender Überlastung der Anwendungsschicht. '
       || 'Kundenportal und Auftragsschnittstelle (EDI) waren rund drei Stunden nicht und '
       || 'weitere 26 Stunden nur eingeschränkt erreichbar. Kein Abfluss und keine Veränderung von Daten.',
       'high', 'recovered', 'ddos', d.detected_at,
       'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
       ARRAY(SELECT a.id FROM asset a
              WHERE a.org_id = o.id
                AND a.id IN ('d0000000-0000-0000-0000-000000000405',
                             'd0000000-0000-0000-0000-000000000407')
              ORDER BY a.id),
       false,
       'Botnetz-Angriff (UDP-Flood, danach HTTP-Flood) auf die öffentlich erreichbaren '
       || 'Portaladressen. Der DDoS-Schutz des Providers war gebucht, aber nicht dauerhaft vorgeschaltet.',
       'Scrubbing-Dienst des Providers aktiviert, Ratenbegrenzung und Geo-Filter am Perimeter, '
       || 'Auftragsschnittstelle auf Ausweichadresse umgezogen, Schutz dauerhaft vorgeschaltet.',
       d.detected_at + interval '20 minutes', d.detected_at + interval '4 days',
       'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM organization o
CROSS JOIN (SELECT date_trunc('day', now()) - interval '12 days'
                   + interval '6 hours 40 minutes' AS detected_at) d
WHERE o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- ── Incident timelines ──────────────────────────────────────────────────────
-- Offsets in minutes from the incident's own detection time. The ransomware
-- incident of seed 02 stands at 'contained'; its timeline ends there.
INSERT INTO incident_timeline_entry
  (id, incident_id, org_id, action_type, description, occurred_at, added_by, created_at)
SELECT v.id::uuid, si.id, si.org_id, v.action_type, v.description,
       si.detected_at + make_interval(mins => v.offset_min), v.added_by::uuid,
       si.detected_at + make_interval(mins => v.offset_min)
FROM (VALUES
  -- Ransomware attack on the file server (seed 02)
  ('64000000-0000-4000-8000-000000000011', 'd0000000-0000-0000-0000-000000000570', 0,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'detection', 'EDR meldet massenhafte Dateiumbenennungen auf FS-PROD-01, erste Lösegeldforderung im Verzeichnis der Personalabteilung.'),
  ('64000000-0000-4000-8000-000000000012', 'd0000000-0000-0000-0000-000000000570', 20,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'triage', 'Befall bestätigt, Vorfall als kritisch eingestuft und an die CISO gemeldet.'),
  ('64000000-0000-4000-8000-000000000013', 'd0000000-0000-0000-0000-000000000570', 50,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
   'escalation', 'Krisenstab einberufen, Geschäftsführung informiert, Incident-Response-Plan in Kraft gesetzt.'),
  ('64000000-0000-4000-8000-000000000014', 'd0000000-0000-0000-0000-000000000570', 90,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'containment', 'FS-PROD-01 isoliert, betroffenes Netzwerksegment getrennt, Admin-Konten gesperrt.'),
  ('64000000-0000-4000-8000-000000000015', 'd0000000-0000-0000-0000-000000000570', 300,
   'd0e1f2a3-b4c5-6789-3456-abcdef012345',
   'communication', 'Datenschutzbeauftragte eingebunden. Personalakten und Kundendaten sind betroffen, die 72-Stunden-Frist nach Art. 33 DSGVO läuft.'),
  ('64000000-0000-4000-8000-000000000016', 'd0000000-0000-0000-0000-000000000570', 1620,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'other', 'Forensik: Einfallstor identifiziert – Phishing-E-Mail mit manipuliertem PDF-Anhang, nachgeladener Cobalt-Strike-Beacon.'),
  ('64000000-0000-4000-8000-000000000017', 'd0000000-0000-0000-0000-000000000570', 3360,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
   'other', 'Lagebild: Ausbreitung auf ein Segment begrenzt. Wiederherstellung aus dem Offline-Backup vorbereitet, Zurücksetzen aller Admin-Zugangsdaten läuft.'),
  -- DDoS attack on the customer portal (this file)
  ('64000000-0000-4000-8000-000000000021', '64000000-0000-4000-8000-000000000001', 0,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'detection', 'Monitoring meldet Antwortzeiten über 30 Sekunden, das Kundenportal ist von außen nicht mehr erreichbar.'),
  ('64000000-0000-4000-8000-000000000022', '64000000-0000-4000-8000-000000000001', 25,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'triage', 'Volumetrischer Angriff bestätigt (UDP-Flood, Spitze 38 Gbit/s). Auch die Auftragsschnittstelle ist betroffen.'),
  ('64000000-0000-4000-8000-000000000023', '64000000-0000-4000-8000-000000000001', 45,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
   'escalation', 'Einstufung als erheblicher Sicherheitsvorfall nach NIS2, Meldekette gestartet, Geschäftsführung informiert.'),
  ('64000000-0000-4000-8000-000000000024', '64000000-0000-4000-8000-000000000001', 185,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'containment', 'Scrubbing-Dienst des Providers und Ratenbegrenzung am Perimeter greifen, das Portal ist eingeschränkt wieder erreichbar. Auftragsschnittstelle auf Ausweichadresse umgezogen.'),
  ('64000000-0000-4000-8000-000000000025', '64000000-0000-4000-8000-000000000001', 540,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
   'communication', 'Frühwarnung an das BSI übermittelt, Großkunden über die Störung und die Ausweichadresse informiert.'),
  ('64000000-0000-4000-8000-000000000026', '64000000-0000-4000-8000-000000000001', 1740,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'eradication', 'Angriffsverkehr abgeklungen, Filterregeln nachgeschärft, kein Hinweis auf Datenabfluss in den Protokollen.'),
  ('64000000-0000-4000-8000-000000000027', '64000000-0000-4000-8000-000000000001', 3600,
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
   'communication', 'Meldung des Sicherheitsvorfalls (72 Stunden) mit Erstbewertung an das BSI übermittelt.'),
  ('64000000-0000-4000-8000-000000000028', '64000000-0000-4000-8000-000000000001', 5760,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'recovery', 'Normalbetrieb erreicht, Geo-Filter aufgehoben, DDoS-Schutz bleibt dauerhaft vorgeschaltet.')
) AS v(id, incident_id, offset_min, added_by, action_type, description)
JOIN security_incident si ON si.id = v.incident_id::uuid
                         AND si.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- ── NIS2 Art. 23 reports for the DDoS incident ──────────────────────────────
-- Deadlines from the incident's detection time: 24 h, 72 h, one month.
INSERT INTO nis2_incident_report
  (id, org_id, incident_id, report_type, status, deadline_at, submitted_at, bsi_reference,
   report_content, contact_person, contact_email, contact_phone,
   affected_services_description, cross_border_impact, estimated_impact_count,
   created_at, updated_at, created_by)
SELECT v.id::uuid, si.org_id, si.id, v.report_type::nis2_report_type,
       v.status::nis2_report_status,
       si.detected_at + v.deadline_after::interval,
       si.detected_at + v.submitted_after::interval,
       CASE WHEN v.with_reference
            THEN 'BSI-NIS2-' || to_char(si.detected_at, 'YYYY') || '-004711' END,
       v.content, 'Sarah Mueller (CISO)', 'ciso@meridian-demo.example', '+49 211 5550 142',
       'Kundenportal (Auftragsstatus, Dokumentenabruf) und Auftragsschnittstelle (EDI) für Geschäftskunden.',
       v.cross_border, v.impact_count,
       si.detected_at + v.created_after::interval,
       si.detected_at + coalesce(v.submitted_after, v.created_after)::interval,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('64000000-0000-4000-8000-000000000031', 'early_warning', 'acknowledged',
   '24 hours', '9 hours', '6 hours', true,
   'Frühwarnung: Verdacht auf böswillige Handlung (DDoS). Kundenportal und Auftragsschnittstelle zeitweise nicht erreichbar. Grenzüberschreitende Auswirkungen sind möglich.',
   'Möglich: Geschäftskunden in Österreich und den Niederlanden nutzen die Auftragsschnittstelle.',
   NULL::int),
  ('64000000-0000-4000-8000-000000000032', 'full_notification', 'submitted',
   '72 hours', '60 hours', '30 hours', true,
   'Erstbewertung: Volumetrischer Angriff (UDP-Flood, Spitze 38 Gbit/s) mit anschließendem HTTP-Flood. Schweregrad hoch. Ausfall rund drei Stunden, eingeschränkter Betrieb weitere 26 Stunden. Kein Datenabfluss. Kompromittierungsindikatoren: Quelladressen eines bekannten Botnetzes, Liste liegt bei.',
   'Bestätigt: 14 Geschäftskunden in Österreich und den Niederlanden konnten vorübergehend keine Aufträge übermitteln.',
   212),
  ('64000000-0000-4000-8000-000000000033', 'final_report', 'draft',
   '1 month', NULL, '5 days', true,
   'Entwurf des Abschlussberichts. Ursache: Der gebuchte DDoS-Schutz war nicht dauerhaft vorgeschaltet. Abhilfe: Schutz dauerhaft aktiv, Ausweichadresse für die Auftragsschnittstelle eingerichtet. Offen: Auswertung der Provider-Protokolle und Abstimmung der Schadenshöhe mit dem Controlling.',
   'Bestätigt: 14 Geschäftskunden in Österreich und den Niederlanden, keine Folgeschäden gemeldet.',
   212)
) AS v(id, report_type, status, deadline_after, submitted_after, created_after, with_reference,
       content, cross_border, impact_count)
JOIN security_incident si ON si.id = '64000000-0000-4000-8000-000000000001'
ON CONFLICT (id) DO NOTHING;

-- ── Materiality: impacts, risks and opportunities ───────────────────────────
-- Scores are 0-100; the assessment's thresholds (50 / 50) decide is_material.
INSERT INTO materiality_iro
  (id, assessment_id, org_id, esrs_topic, iro_type, title, description,
   affected_stakeholders, value_chain_stage, time_horizon, financial_magnitude,
   financial_likelihood, impact_scale, impact_scope, impact_irremediable,
   is_positive_impact, financial_materiality_score, impact_materiality_score,
   created_by, created_at, updated_at)
SELECT v.id::uuid, ma.id, ma.org_id, v.topic, v.iro_type, v.title, v.description,
       v.stakeholders::text[], v.stage, v.horizon, v.fin_magnitude, v.fin_likelihood,
       v.scale, v.scope, v.irremediable, v.positive, v.fin_score, v.impact_score,
       'd4e5f6a7-b8c9-0123-def0-456789abcdef', v.created::timestamptz, v.created::timestamptz
FROM (VALUES
  ('64000000-0000-4000-8000-000000000041', 'E1', 'impact',
   'Treibhausgasemissionen aus der energieintensiven Fertigung',
   'Scope-1- und Scope-2-Emissionen aus Prozesswärme und Strombezug der Fertigung.',
   '{communities,customers,investors}', 'own_operations', 'short_term', NULL, NULL,
   'significant', 'deep', 'partially_reversible', false, 40, 78, '2026-09-08 09:00:00+00'),
  ('64000000-0000-4000-8000-000000000042', 'E1', 'risk',
   'Steigende CO2-Bepreisung verteuert Energie und Transport',
   'Übergangsrisiko: Der nationale Emissionshandel und der EU-ETS 2 erhöhen die Kosten für Erdgas und Diesel.',
   '{investors,customers}', 'own_operations', 'medium_term', 'high', 'likely',
   NULL, NULL, NULL, false, 72, 35, '2026-09-08 09:20:00+00'),
  ('64000000-0000-4000-8000-000000000043', 'E1', 'opportunity',
   'Eigenstrom aus Photovoltaik senkt die Energiekosten',
   'Dachflächen des Logistikzentrums erlauben rund 1,2 MWp; ein Teil des Strombezugs entfällt.',
   '{investors}', 'own_operations', 'medium_term', 'medium', 'likely',
   NULL, NULL, NULL, false, 55, 45, '2026-09-08 09:40:00+00'),
  ('64000000-0000-4000-8000-000000000044', 'E2', 'impact',
   'Lösemittelemissionen aus der Oberflächenbehandlung',
   'Flüchtige organische Verbindungen aus der Lackierung; Grenzwerte werden eingehalten, Anwohner melden Geruchsbelastung.',
   '{communities,regulators}', 'own_operations', 'short_term', NULL, NULL,
   'moderate', 'moderate', 'reversible', false, 20, 58, '2026-09-09 10:00:00+00'),
  ('64000000-0000-4000-8000-000000000045', 'E5', 'risk',
   'Preisschwankungen bei Metallrohstoffen',
   'Stahl- und Aluminiumpreise schlagen ohne Preisgleitklauseln direkt auf die Marge durch.',
   '{suppliers,investors}', 'upstream', 'short_term', 'high', 'very_likely',
   NULL, NULL, NULL, false, 68, 25, '2026-09-09 10:20:00+00'),
  ('64000000-0000-4000-8000-000000000046', 'E5', 'opportunity',
   'Rücknahme und Wiederverwertung von Metallabfällen',
   'Sortenreine Rückführung von Spänen und Stanzresten an die Lieferanten gegen Gutschrift.',
   '{suppliers,customers}', 'downstream', 'medium_term', 'low', 'possible',
   NULL, NULL, NULL, false, 42, 48, '2026-09-09 10:40:00+00'),
  ('64000000-0000-4000-8000-000000000047', 'S1', 'impact',
   'Arbeitsunfälle in der Fertigung',
   'Unfallhäufigkeit an Pressen und im innerbetrieblichen Transport liegt über dem Branchendurchschnitt.',
   '{employees}', 'own_operations', 'short_term', NULL, NULL,
   'significant', 'moderate', 'partially_reversible', false, 38, 66, '2026-09-10 08:30:00+00'),
  ('64000000-0000-4000-8000-000000000048', 'S1', 'risk',
   'Fachkräftemangel in technischen Berufen',
   'Unbesetzte Stellen in Instandhaltung und Automatisierung verzögern Aufträge und erhöhen die Personalkosten.',
   '{employees,customers}', 'own_operations', 'medium_term', 'medium', 'likely',
   NULL, NULL, NULL, false, 57, 30, '2026-09-10 08:50:00+00'),
  ('64000000-0000-4000-8000-000000000049', 'S2', 'impact',
   'Arbeitsbedingungen bei Zulieferern von Gussteilen',
   'Gießereien in Ländern mit erhöhtem Risiko für Verstöße gegen Arbeitszeit- und Arbeitsschutzstandards.',
   '{suppliers,ngos}', 'upstream', 'medium_term', NULL, NULL,
   'significant', 'limited', 'partially_reversible', false, 33, 52, '2026-09-10 09:10:00+00'),
  ('64000000-0000-4000-8000-000000000050', 'G1', 'risk',
   'Korruptionsrisiko in der Beschaffung',
   'Vergabe an Dienstleister ohne Ausschreibung; Vier-Augen-Freigabe und Hinweisgebersystem sind eingeführt.',
   '{suppliers,regulators}', 'own_operations', 'long_term', 'medium', 'remote',
   NULL, NULL, NULL, false, 34, 28, '2026-09-10 09:30:00+00')
) AS v(id, topic, iro_type, title, description, stakeholders, stage, horizon, fin_magnitude,
       fin_likelihood, scale, scope, irremediable, positive, fin_score, impact_score, created)
JOIN materiality_assessment ma ON ma.id = 'e4300000-0000-4000-8000-000000000201'
                              AND ma.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- ── Materiality: stakeholder engagements ────────────────────────────────────
-- linked_iro_ids keeps only the IROs that exist in the same assessment.
INSERT INTO materiality_stakeholder_engagement
  (id, assessment_id, org_id, stakeholder_group, engagement_method, key_concerns,
   participant_count, engagement_date, linked_iro_ids, created_at)
SELECT v.id::uuid, ma.id, ma.org_id, v.stakeholder_group, v.method, v.concerns,
       v.participants, v.held_on::date,
       ARRAY(SELECT i.id FROM materiality_iro i
              WHERE i.assessment_id = ma.id AND i.id = ANY (v.iro_ids::uuid[])
              ORDER BY i.id),
       v.held_on::date + time '16:00'
FROM (VALUES
  ('64000000-0000-4000-8000-000000000051', 'employees', 'survey',
   'Arbeitssicherheit an den Pressen, Schichtmodelle und Weiterbildung. 61 % wünschen sich mehr Unterweisungen am Arbeitsplatz.',
   412, '2026-09-22',
   '{64000000-0000-4000-8000-000000000047,64000000-0000-4000-8000-000000000048}'),
  ('64000000-0000-4000-8000-000000000052', 'customers', 'interview',
   'Großkunden verlangen Emissionsdaten je Produkt und einen Reduktionspfad bis 2030; zwei machen ihn zur Vergabebedingung.',
   9, '2026-10-07',
   '{64000000-0000-4000-8000-000000000041,64000000-0000-4000-8000-000000000042,64000000-0000-4000-8000-000000000043}'),
  ('64000000-0000-4000-8000-000000000053', 'suppliers', 'written_consultation',
   'Preisgleitklauseln, Rücknahme von Metallabfällen und der Aufwand für Nachweise zu Arbeitsbedingungen.',
   37, '2026-10-20',
   '{64000000-0000-4000-8000-000000000045,64000000-0000-4000-8000-000000000046,64000000-0000-4000-8000-000000000049,64000000-0000-4000-8000-000000000050}'),
  ('64000000-0000-4000-8000-000000000054', 'communities', 'workshop',
   'Anwohner des Fertigungsstandorts: Geruchsbelastung durch die Lackierung, Lieferverkehr am frühen Morgen.',
   24, '2026-10-28',
   '{64000000-0000-4000-8000-000000000041,64000000-0000-4000-8000-000000000044}'),
  ('64000000-0000-4000-8000-000000000055', 'investors', 'panel',
   'Hausbanken und Gesellschafter: Energiekosten, Rohstoffpreise und Personalverfügbarkeit als Ergebnisrisiken.',
   6, '2026-11-05',
   '{64000000-0000-4000-8000-000000000042,64000000-0000-4000-8000-000000000045,64000000-0000-4000-8000-000000000048}')
) AS v(id, stakeholder_group, method, concerns, participants, held_on, iro_ids)
JOIN materiality_assessment ma ON ma.id = 'e4300000-0000-4000-8000-000000000201'
                              AND ma.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- ── Programme step links (ISO 27001 journey) ────────────────────────────────
-- Journey steps carry generated ids and are found by journey and step code;
-- the label is the target's own title.
INSERT INTO programme_step_link
  (id, org_id, journey_step_id, target_kind, target_id, target_label, link_type, notes,
   created_by, created_at)
SELECT v.id::uuid, st.org_id, st.id, v.kind::programme_link_kind, v.target::uuid, e.label,
       v.link_type::programme_link_type, v.notes, st.owner_id,
       coalesce(st.started_at + interval '3 days', now())
FROM (VALUES
  ('64000000-0000-4000-8000-000000000061', 'Y1-M1-05', 'risk',
   'd0000000-0000-0000-0000-000000001003', 'related',
   'Ergebnis der Betroffenheitsprüfung: Die Meldepflichten gelten, das Risiko ist im Register geführt.'),
  ('64000000-0000-4000-8000-000000000062', 'Y1-M1-05', 'document',
   'd0000000-0000-0000-0000-000000000b04', 'reference',
   'Meldewege und Fristen sind im Incident-Response-Plan beschrieben.'),
  ('64000000-0000-4000-8000-000000000063', 'Y1-M2-01', 'document',
   'd0000000-0000-0000-0000-000000000b01', 'deliverable',
   'Von der Geschäftsführung freigegebene Fassung der Leitlinie.'),
  ('64000000-0000-4000-8000-000000000064', 'Y1-M2-01', 'control',
   'd0000000-0000-0000-0000-000000000201', 'related',
   'Kontrolle zur jährlichen Überprüfung und Bekanntgabe der Leitlinie.'),
  ('64000000-0000-4000-8000-000000000065', 'Y1-M3-01', 'asset',
   'd0000000-0000-0000-0000-000000000402', 'related',
   'Als kritisches Asset der ersten Inventurwelle erfasst.'),
  ('64000000-0000-4000-8000-000000000066', 'Y1-M3-01', 'asset',
   'd0000000-0000-0000-0000-000000000406', 'related',
   'Als kritisches Asset der ersten Inventurwelle erfasst.'),
  ('64000000-0000-4000-8000-000000000067', 'Y1-M3-02', 'risk',
   'd0000000-0000-0000-0000-000000000101', 'related',
   'Im Workshop mit IT-Betrieb und Fachbereichen identifiziert.'),
  ('64000000-0000-4000-8000-000000000068', 'Y1-M3-02', 'risk',
   'd0000000-0000-0000-0000-000000000105', 'related',
   'Im Workshop mit IT-Betrieb und Fachbereichen identifiziert.'),
  ('64000000-0000-4000-8000-000000000069', 'Y1-M3-03', 'control',
   'd0000000-0000-0000-0000-000000000203', 'mitigates',
   'Getestete Offline-Backups senken die Auswirkung des Ransomware-Risikos in der Bewertung.'),
  ('64000000-0000-4000-8000-000000000070', 'Y1-M3-03', 'document',
   'd0000000-0000-0000-0000-000000000b03', 'evidences',
   'Belegt die Wiederherstellungsziele, die in die Risikobewertung eingehen.')
) AS v(id, step_code, kind, target, link_type, notes)
JOIN programme_journey_step st ON st.journey_id = '7a000000-0000-0000-0000-000000000001'
                              AND st.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
                              AND st.code = v.step_code
JOIN LATERAL (
  SELECT d.title::text AS label FROM document d
   WHERE v.kind = 'document' AND d.id = v.target::uuid AND d.org_id = st.org_id
  UNION ALL
  SELECT c.title::text FROM control c
   WHERE v.kind = 'control' AND c.id = v.target::uuid AND c.org_id = st.org_id
  UNION ALL
  SELECT r.title::text FROM risk r
   WHERE v.kind = 'risk' AND r.id = v.target::uuid AND r.org_id = st.org_id
  UNION ALL
  SELECT a.name::text FROM asset a
   WHERE v.kind = 'asset' AND a.id = v.target::uuid AND a.org_id = st.org_id
) e ON true
ON CONFLICT (id) DO NOTHING;

-- The journey event the POST route writes next to each link.
INSERT INTO programme_journey_event
  (org_id, journey_id, step_id, event_type, actor_id, payload, occurred_at)
SELECT l.org_id, st.journey_id, st.id, 'link.created', l.created_by,
       jsonb_build_object('linkId', l.id, 'targetKind', l.target_kind,
                          'targetLabel', l.target_label),
       l.created_at
FROM programme_step_link l
JOIN programme_journey_step st ON st.id = l.journey_step_id
WHERE l.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
  AND l.id::text LIKE '64000000-0000-4000-8000-0000000000__'
  AND NOT EXISTS (
    SELECT 1 FROM programme_journey_event e
    WHERE e.event_type = 'link.created' AND e.payload->>'linkId' = l.id::text);

-- ── Compliance calendar: occurrences marked as done ─────────────────────────
-- Occurrence 0..last_done of each event, dated by the calendar's own
-- function and under the conditions of the completion route (no occurrence
-- past recurrence_end_at, none of a deleted event), and never one that still
-- lies ahead. The Risikokomitee of November and the awareness training of
-- December stay open.
INSERT INTO compliance_calendar_completion
  (id, org_id, event_id, occurrence_index, occurrence_at, completed_at, completed_by,
   created_at, updated_at)
SELECT ('64000000-0000-4000-8000-7' || right(e.id::text, 3) || lpad(g.n::text, 8, '0'))::uuid,
       e.org_id, e.id, g.n, o.occ,
       o.occ + v.done_after::interval, v.done_by::uuid,
       o.occ + v.done_after::interval, o.occ + v.done_after::interval
FROM (VALUES
  -- ISMS-Lenkungskreis, quarterly: January to October
  ('e4800000-0000-4000-8000-000000000101', 3, '2 hours',  '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  -- Risikokomitee, monthly: January to October
  ('e4800000-0000-4000-8000-000000000102', 9, '90 minutes', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456'),
  -- Managementbewertung ISMS, annually: this year's review
  ('e4800000-0000-4000-8000-000000000103', 0, '3 hours',  '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  -- Security-Awareness-Pflichtschulung, quarterly, all day: March, June, September
  ('e4800000-0000-4000-8000-000000000104', 2, '16 hours', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  -- Datenschutz-Jour-fixe, monthly: February to December
  ('e4800000-0000-4000-8000-000000000105', 10, '1 hour',  'd0e1f2a3-b4c5-6789-3456-abcdef012345'),
  -- Notfallübung Rechenzentrum, one-off
  ('e4800000-0000-4000-8000-000000000107', 0, '8 hours',  'e5f6a7b8-c9d0-1234-ef01-56789abcdef0')
) AS v(event_id, last_done, done_after, done_by)
JOIN compliance_calendar_event e ON e.id = v.event_id::uuid
                                AND e.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
                                AND e.deleted_at IS NULL
CROSS JOIN LATERAL generate_series(0, v.last_done) AS g(n)
CROSS JOIN LATERAL (
  SELECT compliance_calendar_occurrence(e.start_at, e.recurrence::text, e.recurrence_day, g.n) AS occ
) o
WHERE (e.recurrence <> 'none' OR g.n = 0)
  AND o.occ IS NOT NULL
  AND (e.recurrence_end_at IS NULL OR o.occ <= e.recurrence_end_at)
  AND o.occ + v.done_after::interval <= now()
ON CONFLICT DO NOTHING;
