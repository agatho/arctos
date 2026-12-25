-- 0501_op397_exercise_scenario_templates.sql
--
-- Migration: 0501_op397_exercise_scenario_templates
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feat/placeholders-16
--
-- [OP-397] Scenario templates for BCMS exercises. bc_exercise_scenario is a
-- platform-wide library (no org_id); it was empty and no route read it, so
-- an exercise could not be run against a scenario with timed injects.
-- Three generic templates, bilingual; fixed ids so that the migration can be
-- applied again without duplicates.

INSERT INTO bc_exercise_scenario (id, name, description, crisis_type, duration_hours, difficulty, injects, is_template)
VALUES
(
  'b0e5c1a0-0397-4000-8000-000000000001',
  '{"de": "Ransomware-Angriff auf zentrale Systeme", "en": "Ransomware attack on core systems"}',
  '{"de": "Verschlüsselung von Fileservern und ERP; Lösegeldforderung; Meldepflichten prüfen.", "en": "File servers and ERP encrypted; ransom demand; reporting duties to check."}',
  'cyber_attack', 4, 'advanced',
  '[
    {"offsetMinutes": 0, "title": {"de": "Helpdesk meldet verschlüsselte Dateien", "en": "Service desk reports encrypted files"}, "description": {"de": "Mehrere Abteilungen können Dateien nicht mehr öffnen; eine Lösegeldnotiz liegt auf den Laufwerken.", "en": "Several departments can no longer open files; a ransom note sits on the shares."}, "expectedActions": {"de": "Krisenstab einberufen, betroffene Systeme isolieren.", "en": "Convene the crisis team, isolate affected systems."}},
    {"offsetMinutes": 45, "title": {"de": "ERP fällt aus", "en": "ERP goes down"}, "description": {"de": "Auftragsannahme und Fakturierung stehen still.", "en": "Order intake and invoicing stop."}, "expectedActions": {"de": "Notfallplan für die Auftragsabwicklung aktivieren.", "en": "Activate the continuity plan for order processing."}},
    {"offsetMinutes": 90, "title": {"de": "Anfrage der Presse", "en": "Press enquiry"}, "description": {"de": "Ein Journalist fragt nach einem Cyberangriff.", "en": "A journalist asks about a cyber attack."}, "expectedActions": {"de": "Abgestimmte Sprachregelung freigeben.", "en": "Approve an agreed holding statement."}},
    {"offsetMinutes": 150, "title": {"de": "Hinweis auf Datenabfluss", "en": "Sign of data exfiltration"}, "description": {"de": "Die Forensik findet Hinweise auf abgeflossene Personaldaten.", "en": "Forensics find signs that personnel data was exfiltrated."}, "expectedActions": {"de": "Meldepflicht nach DSGVO Art. 33 und NIS2 prüfen.", "en": "Check reporting duties under GDPR Art. 33 and NIS2."}}
  ]',
  true
),
(
  'b0e5c1a0-0397-4000-8000-000000000002',
  '{"de": "Stromausfall im Rechenzentrum", "en": "Data centre power outage"}',
  '{"de": "Ausfall der Stromversorgung, Notstrom läuft nur begrenzt.", "en": "Mains power lost, emergency power runs for a limited time."}',
  'infrastructure_failure', 3, 'intermediate',
  '[
    {"offsetMinutes": 0, "title": {"de": "Netzausfall am Standort", "en": "Mains failure at the site"}, "description": {"de": "Die USV übernimmt, der Generator startet.", "en": "The UPS takes over, the generator starts."}, "expectedActions": {"de": "Lage feststellen, Betreiber informieren.", "en": "Assess the situation, inform the operator."}},
    {"offsetMinutes": 30, "title": {"de": "Generator meldet Störung", "en": "Generator reports a fault"}, "description": {"de": "Die USV reicht noch 40 Minuten.", "en": "The UPS lasts another 40 minutes."}, "expectedActions": {"de": "Kontrolliertes Herunterfahren nach Priorität einleiten.", "en": "Start a controlled shutdown by priority."}},
    {"offsetMinutes": 75, "title": {"de": "Umschalten auf Ausweichstandort", "en": "Switch to the alternate site"}, "description": {"de": "Kritische Anwendungen sollen am Ausweichstandort laufen.", "en": "Critical applications are to run at the alternate site."}, "expectedActions": {"de": "Wiederanlaufplan ausführen, RTO prüfen.", "en": "Run the recovery plan, check the RTO."}}
  ]',
  true
),
(
  'b0e5c1a0-0397-4000-8000-000000000003',
  '{"de": "Ausfall eines Schlüssellieferanten", "en": "Failure of a key supplier"}',
  '{"de": "Ein Lieferant kritischer Teile meldet Insolvenz an.", "en": "A supplier of critical parts files for insolvency."}',
  'supply_chain_disruption', 2, 'basic',
  '[
    {"offsetMinutes": 0, "title": {"de": "Insolvenzmeldung", "en": "Insolvency notice"}, "description": {"de": "Der Lieferant stellt die Lieferungen ab sofort ein.", "en": "The supplier stops deliveries with immediate effect."}, "expectedActions": {"de": "Bestände und Reichweite ermitteln.", "en": "Determine stock and coverage."}},
    {"offsetMinutes": 40, "title": {"de": "Kunde fragt nach Lieferterminen", "en": "Customer asks about delivery dates"}, "description": {"de": "Ein Großkunde verlangt eine verbindliche Aussage.", "en": "A major customer demands a binding answer."}, "expectedActions": {"de": "Kommunikation abstimmen, Alternativlieferanten anfragen.", "en": "Agree the communication, ask alternative suppliers."}}
  ]',
  true
)
ON CONFLICT (id) DO NOTHING;
