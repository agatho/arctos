-- =============================================================================
-- ARCTOS demo data seed 67 -- regulatory changes, impact assessments,
-- regulatory simulations and queued sensitivity analyses (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   regulatory_change             detected changes      (regulatory, regulatory/changes)
--   regulatory_impact_assessment  impact assessments    (regulatory: open assessments tile)
--   regulation_simulation         saved simulations     (compliance/simulator/history)
--   risk_sensitivity_analysis     sensitivity analyses  (risk-quantification/sensitivity)
--
-- Regulatory changes carry the vocabulary of regulatoryChangeQuerySchema and
-- updateRegulatoryChangeSchema (change type, classification, status). They
-- name public EU and German legal acts with their publication dates. No
-- application code inserts into this table, so there is no writer to copy:
-- source_id stays NULL (the demo tenant has no regulatory_source), and the
-- columns reserved for an AI agent (relevance_score, ai_summary,
-- nlp_classification) stay empty rather than carrying invented model output.
-- A change that left the status "new" has a reviewer, as the PATCH route
-- stamps one.
--
-- Impact assessments are rows as POST /regulatory-changes/changes/[id]/impact
-- writes them (createImpactAssessmentSchema): level, areas, actions, effort
-- and deadline. affected_controls and affected_processes keep their default,
-- and ai_reasoning / confidence_score stay NULL: the assessments are written
-- by a person.
--
-- Regulatory simulations are computed here, by the rules of
-- POST /compliance/simulator/simulations, from the framework catalogue and
-- the controls of the demo tenant as they are at seeding time:
--
--   before  requirements of the framework with a live control / all
--   after   add_requirement, add_reporting: covered / (all + new)
--           shorten_deadline: unchanged
--   gaps    the new requirements, or the uncovered ones of the framework
--   cost    effort days (S 2, M 5, L 15, XL 30) x the day rate
--
-- so the stored scores are the ones the route would return for the same
-- input, not chosen figures. A framework that is missing or has no
-- requirements yields no row (the route answers 404 / 422 there).
--
-- Sensitivity analyses are queued, exactly as POST
-- /risk-quantification/sensitivity leaves them: status "pending", no result.
-- THIS IS PICKED UP BY A WORKER, on purpose: sensitivity-analysis-runner
-- computes baseline, tornado and waterfall from the FAIR parameters of seed
-- 65. It sends nothing anywhere and is seeded by the id of the analysis, so
-- the result is reproducible. Without a running worker the page shows the
-- analyses as queued. They are only inserted when the FAIR parameters exist.
--
-- NOT seeded: regulatory_feed_item. The table is global (no org_id), filled
-- by the regulatory-feed-fetcher worker from public RSS feeds, and reaches a
-- page only through regulatory_relevance_score, which is model output per
-- organisation. Feed rows alone show up on no page, and fresh ones would be
-- sent to the AI provider of every organisation by the relevance scorer.
--
-- Depends on: seed_demo_00_platform (org, personas), catalogue seeds
--             (frameworks), seed_demo_data (risks, controls), seed_demo_65
--             (FAIR parameters).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', true);

-- ── Regulatory changes ──────────────────────────────────────────────────────
-- Ordered by publication date on both pages. Two are still "new", two are
-- classified critical. affected_modules are module keys of the platform.
INSERT INTO regulatory_change
  (id, org_id, external_id, title, summary, change_type, classification, jurisdiction,
   affected_frameworks, affected_modules, effective_date, published_at, source_url,
   status, reviewed_by, reviewed_at, is_notified, created_at, updated_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.external_id, v.title, v.summary,
       v.change_type, v.classification, v.jurisdiction, v.frameworks, v.modules,
       v.effective_date::date, v.published_at::timestamptz, v.source_url,
       v.status, v.reviewed_by::uuid, v.reviewed_at::timestamptz, false,
       v.created_at::timestamptz, coalesce(v.reviewed_at, v.created_at)::timestamptz
FROM (VALUES
  -- German act transposing the NIS2 directive
  ('67000000-0000-4000-8000-000000000001', 'DE-NIS2UMSUCG-2025',
   'NIS-2-Umsetzungsgesetz in Kraft: neue Pflichten für wichtige und besonders wichtige Einrichtungen',
   'Das Gesetz zur Umsetzung der NIS-2-Richtlinie ist am 6. Dezember 2025 in Kraft getreten und fasst das BSI-Gesetz neu. Betroffene Einrichtungen müssen sich beim BSI registrieren, Risikomanagementmaßnahmen nach § 30 BSIG umsetzen und erhebliche Sicherheitsvorfälle in drei Stufen melden (24 Stunden, 72 Stunden, ein Monat). Die Geschäftsleitung muss die Maßnahmen billigen, ihre Umsetzung überwachen und sich schulen lassen. Eine Übergangsfrist gibt es nicht.',
   'new_regulation', 'critical', 'DE', ARRAY['NIS2', 'BSI-Grundschutz', 'ISO-27001'],
   ARRAY['isms', 'bcms', 'tprm'], '2025-12-06', '2025-12-05 09:00:00+01', NULL,
   'assessed', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-01-14 10:30:00+01',
   '2025-12-08 07:15:00+01'),
  -- Cyber Resilience Act, reporting obligations of manufacturers
  ('67000000-0000-4000-8000-000000000002', '32024R2847',
   'Cyber Resilience Act: Meldepflichten für Hersteller gelten seit 11. September 2026',
   'Nach der Verordnung (EU) 2024/2847 müssen Hersteller von Produkten mit digitalen Elementen aktiv ausgenutzte Schwachstellen und schwerwiegende Sicherheitsvorfälle über die einheitliche Meldeplattform melden: Frühwarnung binnen 24 Stunden, Meldung binnen 72 Stunden, Abschlussbericht. Die Pflicht gilt auch für Produkte, die bereits im Markt sind. Die übrigen Anforderungen (Konformitätsbewertung, CE-Kennzeichnung, Schwachstellenbehandlung über den Supportzeitraum) werden am 11. Dezember 2027 anwendbar.',
   'new_regulation', 'critical', 'EU', ARRAY['CRA', 'IEC-62443'],
   ARRAY['isms', 'tprm', 'ics'], '2026-09-11', '2024-11-20 09:00:00+01',
   'https://eur-lex.europa.eu/eli/reg/2024/2847/oj',
   'under_review', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-10-06 14:00:00+02',
   '2026-09-14 07:15:00+02'),
  -- Machinery Regulation, applicable from January 2027
  ('67000000-0000-4000-8000-000000000003', '32023R1230',
   'Maschinenverordnung (EU) 2023/1230 löst die Maschinenrichtlinie ab – Geltung ab 20. Januar 2027',
   'Die Verordnung ersetzt die Richtlinie 2006/42/EG und gilt unmittelbar. Neu sind Anforderungen an den Schutz gegen Korrumpierung: Steuerungen und sicherheitsrelevante Software müssen gegen unbeabsichtigte und vorsätzliche Manipulation geschützt sein, Eingriffe sind zu protokollieren. Betriebsanleitungen dürfen digital bereitgestellt werden. Für Maschinen, die ab dem Stichtag in Verkehr gebracht werden, ist die Konformität nach neuem Recht zu erklären.',
   'new_regulation', 'major', 'EU', ARRAY['Maschinenverordnung', 'IEC-62443'],
   ARRAY['isms', 'ics', 'bpm'], '2027-01-20', '2023-06-29 09:00:00+02',
   'https://eur-lex.europa.eu/eli/reg/2023/1230/oj',
   'under_review', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-11-18 11:00:00+01',
   '2026-11-02 07:15:00+01'),
  -- Data Act, design obligation for connected products
  ('67000000-0000-4000-8000-000000000004', '32023R2854',
   'Data Act: Zugang zu Produktdaten muss bei neuen vernetzten Produkten konstruktiv vorgesehen sein',
   'Seit dem 12. September 2026 gilt Artikel 3 der Verordnung (EU) 2023/2854: Vernetzte Produkte und verbundene Dienste, die neu in Verkehr gebracht werden, müssen so gestaltet sein, dass Nutzer einfach, sicher und unentgeltlich auf die erzeugten Daten zugreifen können. Vor Vertragsschluss ist über Art, Umfang und Zugriffswege der Daten zu informieren. Betroffen sind die vernetzten Anlagen und der Fernwartungsdienst.',
   'new_regulation', 'major', 'EU', ARRAY['Data Act', 'DSGVO'],
   ARRAY['dpms', 'contract', 'eam'], '2026-09-12', '2023-12-22 09:00:00+01',
   'https://eur-lex.europa.eu/eli/reg/2023/2854/oj',
   'assessed', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', '2026-10-22 09:45:00+02',
   '2026-09-14 07:20:00+02'),
  -- CSRD, postponed application dates
  ('67000000-0000-4000-8000-000000000005', '32025L0794',
   'CSRD: Richtlinie (EU) 2025/794 verschiebt die Berichtspflicht für die zweite und dritte Welle um zwei Jahre',
   'Mit der „Stop-the-clock“-Richtlinie beginnt die Nachhaltigkeitsberichterstattung für große Unternehmen, die bisher nicht berichtspflichtig waren, erst für Geschäftsjahre ab 2027 statt 2025. Die inhaltlichen Änderungen an Schwellenwerten und ESRS werden gesondert verhandelt. Die laufende Wesentlichkeitsanalyse bleibt nutzbar; der Zeitplan für die prüfungssichere Datenerhebung kann gestreckt werden.',
   'amendment', 'major', 'EU', ARRAY['CSRD', 'ESRS'],
   ARRAY['esg', 'reporting'], '2025-04-17', '2025-04-16 09:00:00+02',
   'https://eur-lex.europa.eu/eli/dir/2025/794/oj',
   'assessed', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2025-05-20 15:00:00+02',
   '2025-04-22 07:15:00+02'),
  -- AI Act, proposed postponement of the high-risk obligations
  ('67000000-0000-4000-8000-000000000006', 'COM-2025-836',
   'EU AI Act: Kommission schlägt im Digital-Omnibus vor, die Pflichten für Hochrisiko-Systeme zu verschieben',
   'Der Vorschlag vom 19. November 2025 knüpft die Anwendung der Hochrisiko-Anforderungen an die Verfügbarkeit harmonisierter Normen und Leitlinien und sieht spätere Stichtage vor. Bis zur Verabschiedung gilt der Zeitplan der Verordnung (EU) 2024/1689 fort. Für das KI-Inventar und die Einstufung der eingesetzten Systeme ändert sich nichts.',
   'amendment', 'minor', 'EU', ARRAY['EU AI Act', 'ISO-42001'],
   ARRAY['isms', 'dpms'], NULL, '2025-11-19 12:00:00+01', NULL,
   'new', NULL, NULL, '2026-12-14 07:15:00+01'),
  -- German supply chain act, government draft
  ('67000000-0000-4000-8000-000000000007', 'DE-LKSG-AENDG-2025',
   'LkSG: Regierungsentwurf sieht den Wegfall der Berichtspflicht vor',
   'Die Bundesregierung hat am 3. September 2025 einen Gesetzentwurf zur Änderung des Lieferkettensorgfaltspflichtengesetzes beschlossen. Die Pflicht zum jährlichen Bericht an das BAFA soll rückwirkend entfallen, Bußgelder sollen auf schwere Verstöße beschränkt werden. Die Sorgfaltspflichten selbst – Risikoanalyse, Präventions- und Abhilfemaßnahmen, Beschwerdeverfahren – bleiben bestehen.',
   'amendment', 'minor', 'DE', ARRAY['LkSG'],
   ARRAY['tprm', 'esg', 'whistleblowing'], NULL, '2025-09-03 12:00:00+02', NULL,
   'new', NULL, NULL, '2026-12-16 07:15:00+01'),
  -- DORA, regulatory technical standards on subcontracting
  ('67000000-0000-4000-8000-000000000008', '32025R0532',
   'DORA: Technische Regulierungsstandards zur Unterauftragsvergabe von IKT-Dienstleistungen veröffentlicht',
   'Die Delegierte Verordnung (EU) 2025/532 legt fest, was Finanzunternehmen bei der Unterauftragsvergabe von IKT-Dienstleistungen für kritische oder wichtige Funktionen prüfen und vertraglich regeln müssen. Die Unternehmensgruppe ist nicht selbst Finanzunternehmen, erbringt aber IT-Leistungen für die konzerneigene Finanzierungsgesellschaft und erhält die Anforderungen über deren Verträge.',
   'guidance', 'minor', 'EU', ARRAY['DORA'],
   ARRAY['tprm', 'contract'], '2025-07-22', '2025-07-02 09:00:00+02',
   'https://eur-lex.europa.eu/eli/reg_del/2025/532/oj',
   'acknowledged', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2025-08-12 10:00:00+02',
   '2025-07-04 07:15:00+02'),
  -- BSI technical guideline on cryptographic mechanisms, yearly revision
  ('67000000-0000-4000-8000-000000000009', 'BSI-TR-02102-1-2026',
   'BSI TR-02102-1: Fortschreibung 2026 der Empfehlungen zu kryptographischen Verfahren und Schlüssellängen',
   'Die jährliche Fortschreibung der Technischen Richtlinie bekräftigt die Empfehlung, bei der Schlüsseleinigung hybride Verfahren mit Post-Quanten-Kryptographie einzusetzen, und schreibt die Mindestschlüssellängen für die klassischen Verfahren fort. Die Verschlüsselungsrichtlinie verweist auf die TR und ist gegen die neue Fassung abzugleichen.',
   'guidance', 'informational', 'DE', ARRAY['BSI-Grundschutz', 'ISO-27001'],
   ARRAY['isms'], NULL, '2026-01-30 10:00:00+01', NULL,
   'acknowledged', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-02-09 13:20:00+01',
   '2026-02-02 07:15:00+01'),
  -- NIS2 implementing regulation for digital infrastructure and ICT services
  ('67000000-0000-4000-8000-00000000000a', '32024R2690',
   'NIS2: Durchführungsverordnung (EU) 2024/2690 mit technischen Anforderungen für digitale Dienste',
   'Die Durchführungsverordnung konkretisiert die Risikomanagementmaßnahmen und die Erheblichkeitsschwellen für Sicherheitsvorfälle – allerdings nur für DNS-Diensteanbieter, Cloud- und Rechenzentrumsdienste, Managed Service Provider, Online-Marktplätze und vergleichbare digitale Dienste. Die Unternehmensgruppe erbringt keine dieser Dienste für Dritte.',
   'guidance', 'informational', 'EU', ARRAY['NIS2'],
   ARRAY['isms'], '2024-11-07', '2024-10-18 09:00:00+02',
   'https://eur-lex.europa.eu/eli/reg_impl/2024/2690/oj',
   'not_applicable', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-01-14 10:45:00+01',
   '2025-12-08 07:20:00+01'),
  -- Coordinated enforcement action of the data protection authorities
  ('67000000-0000-4000-8000-00000000000b', 'EDPB-CEF-2026',
   'Datenschutzaufsicht: Koordinierte Prüfaktion 2026 zu Transparenz- und Informationspflichten',
   'Der Europäische Datenschutzausschuss hat für seine koordinierte Durchsetzungsmaßnahme 2026 die Transparenz- und Informationspflichten nach Art. 12 bis 14 DSGVO gewählt. Teilnehmende Aufsichtsbehörden versenden Fragebögen und können förmliche Prüfungen einleiten. Die Datenschutzhinweise für Beschäftigte, Bewerber und Kunden sollten auf Vollständigkeit und Aktualität geprüft werden.',
   'enforcement', 'minor', 'EU', ARRAY['DSGVO'],
   ARRAY['dpms'], NULL, '2025-10-15 12:00:00+02', NULL,
   'under_review', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', '2026-11-25 16:10:00+01',
   '2026-11-23 07:15:00+01')
) AS v(id, external_id, title, summary, change_type, classification, jurisdiction, frameworks,
       modules, effective_date, published_at, source_url, status, reviewed_by, reviewed_at,
       created_at)
ON CONFLICT (id) DO NOTHING;

-- ── Impact assessments ──────────────────────────────────────────────────────
-- Two drafts (the "pending assessments" tile counts drafts), one in review,
-- three approved. Severity and priority values are those of
-- createImpactAssessmentSchema; deadlines are ISO dates.
INSERT INTO regulatory_impact_assessment
  (id, change_id, org_id, impact_level, impact_areas, required_actions, estimated_effort,
   compliance_deadline, status, approved_by, approved_at, created_at, updated_at)
SELECT v.id::uuid, c.id, c.org_id, v.impact_level, v.areas::jsonb, v.actions::jsonb, v.effort,
       v.deadline::date, v.status, v.approved_by::uuid, v.approved_at::timestamptz,
       v.created_at::timestamptz, coalesce(v.approved_at, v.created_at)::timestamptz
FROM (VALUES
  -- NIS2 transposition act: approved
  ('67000000-0000-4000-8000-000000000011', '67000000-0000-4000-8000-000000000001', 'high',
   '[{"module": "isms", "area": "Meldewesen für Sicherheitsvorfälle", "description": "Der Meldeprozess kennt bisher nur die Meldung an die Datenschutzaufsicht. Die dreistufige Meldung an das BSI mit der 24-Stunden-Frühwarnung fehlt, ebenso die Rufbereitschaft außerhalb der Geschäftszeit.", "severity": "high"},
     {"module": "isms", "area": "Verantwortung der Geschäftsleitung", "description": "Billigung und Überwachung der Risikomanagementmaßnahmen sind nicht dokumentiert; die Schulung der Geschäftsleitung ist noch nicht terminiert.", "severity": "high"},
     {"module": "tprm", "area": "Sicherheit der Lieferkette", "description": "Sicherheitsanforderungen sind nur in neuen Verträgen enthalten. Für die unmittelbaren Zulieferer mit Netzzugang fehlt der Nachweis.", "severity": "medium"},
     {"module": "bcms", "area": "Aufrechterhaltung des Betriebs", "description": "Backup-Management und Krisenmanagement sind vorhanden; die Wiederanlaufpläne der Produktionsstandorte sind seit zwei Jahren nicht geübt.", "severity": "medium"}]',
   '[{"action": "Registrierung im BSI-Portal vornehmen und Kontaktstelle benennen", "priority": "critical", "deadline": "2026-03-06"},
     {"action": "Meldeprozess um die Stufen 24 Stunden, 72 Stunden und Abschlussmeldung erweitern und üben", "priority": "high", "deadline": "2026-04-30"},
     {"action": "Schulung der Geschäftsleitung zum Cyberrisikomanagement durchführen und nachweisen", "priority": "high", "deadline": "2026-06-30"},
     {"action": "Sicherheitsanhang für Bestandsverträge mit Zulieferern mit Netzzugang nachverhandeln", "priority": "medium", "deadline": "2026-12-31"}]',
   '60 Personentage', '2026-12-31', 'approved', '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
   '2026-01-21 09:00:00+01', '2026-01-14 10:30:00+01'),
  -- Cyber Resilience Act reporting: in review
  ('67000000-0000-4000-8000-000000000012', '67000000-0000-4000-8000-000000000002', 'critical',
   '[{"module": "isms", "area": "Schwachstellenmanagement für Produkte", "description": "Es gibt kein Verfahren, das aktiv ausgenutzte Schwachstellen in ausgelieferten Steuerungen erkennt und innerhalb von 24 Stunden meldet. Eine Stückliste der Softwarekomponenten liegt nur für zwei der sieben Produktlinien vor.", "severity": "critical"},
     {"module": "tprm", "area": "Zugelieferte Komponenten", "description": "Lieferanten von Firmware und Kommunikationsmodulen sind vertraglich nicht verpflichtet, Schwachstellen unverzüglich mitzuteilen.", "severity": "high"},
     {"module": "ics", "area": "Produktfreigabe", "description": "Die Freigabe prüft die funktionale Sicherheit, aber nicht die Anforderungen an die Cybersicherheit nach Anhang I.", "severity": "medium"}]',
   '[{"action": "Meldestelle für Produktschwachstellen einrichten und an die einheitliche Meldeplattform anbinden", "priority": "critical", "deadline": "2026-12-31"},
     {"action": "Software-Stückliste für alle Produktlinien erstellen und pflegen", "priority": "high", "deadline": "2027-03-31"},
     {"action": "Mitteilungspflicht für Schwachstellen in die Lieferantenverträge aufnehmen", "priority": "high", "deadline": "2027-06-30"},
     {"action": "Konformitätsbewertung je Produktlinie planen", "priority": "medium", "deadline": "2027-09-30"}]',
   '140 Personentage', '2027-12-11', 'in_review', NULL, NULL, '2026-10-06 14:00:00+02'),
  -- Machinery Regulation: draft
  ('67000000-0000-4000-8000-000000000013', '67000000-0000-4000-8000-000000000003', 'high',
   '[{"module": "isms", "area": "Schutz der Steuerungssoftware", "description": "Die Anforderung, Eingriffe in sicherheitsrelevante Software zu erkennen und zu protokollieren, ist bei den älteren Steuerungsgenerationen nicht erfüllt.", "severity": "high"},
     {"module": "bpm", "area": "Konformitätsbewertung", "description": "Der Prozess zur Konformitätserklärung verweist auf die Maschinenrichtlinie; Vorlagen und Prüfschritte sind auf die Verordnung umzustellen.", "severity": "medium"}]',
   '[{"action": "Abgleich der grundlegenden Sicherheits- und Gesundheitsschutzanforderungen alt gegen neu je Maschinentyp", "priority": "high", "deadline": "2026-12-18"},
     {"action": "Vorlagen der Konformitätserklärung und der Betriebsanleitung umstellen", "priority": "high", "deadline": "2027-01-15"},
     {"action": "Protokollierung von Softwareeingriffen für die Steuerungsgeneration 3 nachrüsten", "priority": "medium", "deadline": "2027-06-30"}]',
   '45 Personentage', '2027-01-20', 'draft', NULL, NULL, '2026-11-18 11:00:00+01'),
  -- Data Act: approved
  ('67000000-0000-4000-8000-000000000014', '67000000-0000-4000-8000-000000000004', 'medium',
   '[{"module": "dpms", "area": "Datenzugang für Nutzer", "description": "Maschinendaten sind über das Kundenportal abrufbar, aber nicht vollständig: Diagnosedaten der Antriebe fehlen im Export.", "severity": "medium"},
     {"module": "contract", "area": "Vorvertragliche Information", "description": "Die Vertragsunterlagen nennen weder Art und Umfang der erzeugten Daten noch die Zugriffswege.", "severity": "medium"}]',
   '[{"action": "Datenexport im Kundenportal um die Diagnosedaten erweitern", "priority": "medium", "deadline": "2027-02-28"},
     {"action": "Informationsblatt zu Produktdaten in die Angebots- und Vertragsunterlagen aufnehmen", "priority": "medium", "deadline": "2026-12-15"}]',
   '20 Personentage', '2027-02-28', 'approved', 'd0e1f2a3-b4c5-6789-3456-abcdef012345',
   '2026-10-29 11:30:00+01', '2026-10-22 09:45:00+02'),
  -- CSRD postponement: approved
  ('67000000-0000-4000-8000-000000000015', '67000000-0000-4000-8000-000000000005', 'low',
   '[{"module": "esg", "area": "Zeitplan der Berichterstattung", "description": "Die erste Berichtspflicht verschiebt sich um zwei Geschäftsjahre. Die Wesentlichkeitsanalyse und die Datenerhebung laufen weiter, die Prüfungsreife muss später erreicht sein.", "severity": "low"}]',
   '[{"action": "Projektplan der Nachhaltigkeitsberichterstattung an die neuen Stichtage anpassen", "priority": "low", "deadline": "2025-06-30"},
     {"action": "Entwicklung der Schwellenwerte im Omnibus-Verfahren beobachten und halbjährlich neu bewerten", "priority": "low"}]',
   '5 Personentage', NULL, 'approved', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   '2025-05-27 10:00:00+02', '2025-05-20 15:00:00+02'),
  -- Coordinated enforcement action on transparency: draft
  ('67000000-0000-4000-8000-000000000016', '67000000-0000-4000-8000-00000000000b', 'low',
   '[{"module": "dpms", "area": "Datenschutzhinweise", "description": "Die Hinweise für Bewerber nennen die Speicherdauer nicht; die Hinweise für Beschäftigte sind zuletzt vor der Einführung des neuen Zeiterfassungssystems aktualisiert worden.", "severity": "low"}]',
   '[{"action": "Datenschutzhinweise für Beschäftigte, Bewerber und Kunden gegen das Verarbeitungsverzeichnis abgleichen", "priority": "medium", "deadline": "2027-01-31"},
     {"action": "Antwortentwurf für einen Fragebogen der Aufsichtsbehörde vorbereiten", "priority": "low", "deadline": "2027-02-28"}]',
   '8 Personentage', '2027-02-28', 'draft', NULL, NULL, '2026-11-25 16:10:00+01')
) AS v(id, change_id, impact_level, areas, actions, effort, deadline, status, approved_by,
       approved_at, created_at)
JOIN regulatory_change c ON c.id = v.change_id::uuid
                        AND c.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- ── Regulatory simulations ──────────────────────────────────────────────────
-- Computed by the rules of POST /compliance/simulator/simulations (see the
-- header). The framework is found by its source and version, which are
-- unique. Milestones are worded as the route words them, dated from the
-- creation time of the simulation: without a deadline one per gap, staggered
-- by two weeks after the lead time of its effort; with a deadline spread
-- evenly up to it, and "at_risk" where the lead time does not fit.
WITH sim(id, regulation_name, scenario_type, source, version, day_rate, effort_per_gap,
         deadline_months, requirements, author, created_at) AS (
  VALUES
    ('67000000-0000-4000-8000-000000000021',
     'NIS-2-Umsetzungsgesetz: zusätzliche Pflichten nach dem neuen BSIG',
     'add_requirement', 'eu_nis2', '2022/2555', 1100, 'M', NULL::int,
     '[{"title": "Registrierung beim BSI und jährliche Bestätigung der Angaben", "effort": "S"},
       {"title": "Schulung der Geschäftsleitung zum Cyberrisikomanagement", "effort": "S"},
       {"title": "Billigung und Überwachung der Risikomanagementmaßnahmen durch die Geschäftsleitung"},
       {"title": "Dreistufiges Meldeverfahren für erhebliche Sicherheitsvorfälle (24 Stunden, 72 Stunden, ein Monat)"},
       {"title": "Nachweis der Sicherheit in der Lieferkette für unmittelbare Zulieferer", "effort": "L"}]',
     '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-11-04 10:12:00+01'),
    ('67000000-0000-4000-8000-000000000022',
     'Cyber Resilience Act: Meldepflichten für Hersteller',
     'add_reporting', 'eu_cra_2024', '2024/2847', 1100, 'M', NULL::int,
     '[{"title": "Frühwarnung zu aktiv ausgenutzten Schwachstellen binnen 24 Stunden über die einheitliche Meldeplattform"},
       {"title": "Schwachstellenmeldung mit Bewertung und Abhilfemaßnahmen binnen 72 Stunden"},
       {"title": "Abschlussbericht 14 Tage nach Verfügbarkeit einer Korrekturmaßnahme", "effort": "S"},
       {"title": "Unterrichtung der betroffenen Nutzer über Vorfall und Abhilfemaßnahmen"}]',
     'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2026-11-19 15:40:00+01'),
    ('67000000-0000-4000-8000-000000000023',
     'Maschinenverordnung: Cybersicherheit der Steuerungen bis zum Geltungsbeginn',
     'shorten_deadline', 'iec_62443', '2018+', 1100, 'M', 6,
     NULL,
     'd4e5f6a7-b8c9-0123-def0-456789abcdef', '2026-12-09 09:05:00+01')
),
fw AS (
  SELECT s.*, c.id AS catalog_id, c.name AS framework_name, t.total, t.covered
  FROM sim s
  JOIN catalog c ON c.source = s.source AND c.version = s.version
  CROSS JOIN LATERAL (
    SELECT count(*) AS total,
           count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM control k
              WHERE k.catalog_entry_id = ce.id
                AND k.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
                AND k.deleted_at IS NULL)) AS covered
    FROM catalog_entry ce
    WHERE ce.catalog_id = c.id
  ) t
  WHERE t.total > 0
),
gap AS (
  -- New requirements: uncovered by definition, in the order given.
  SELECT f.id, (r.ord - 1)::int AS i, r.item ->> 'title' AS requirement,
         coalesce(r.item ->> 'effort', f.effort_per_gap) AS effort
  FROM fw f
  CROSS JOIN LATERAL jsonb_array_elements(f.requirements::jsonb) WITH ORDINALITY AS r(item, ord)
  WHERE f.scenario_type IN ('add_requirement', 'add_reporting')
  UNION ALL
  -- Shortened deadline: the requirements of the framework without a control.
  SELECT f.id, (row_number() OVER (PARTITION BY f.id ORDER BY ce.sort_order, ce.code) - 1)::int,
         ce.code || ' ' || ce.name, f.effort_per_gap
  FROM fw f
  JOIN catalog_entry ce ON ce.catalog_id = f.catalog_id
  WHERE f.scenario_type = 'shorten_deadline'
    AND NOT EXISTS (
      SELECT 1 FROM control k
       WHERE k.catalog_entry_id = ce.id
         AND k.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
         AND k.deleted_at IS NULL)
),
priced AS (
  SELECT g.id, g.i, g.requirement, g.effort, f.deadline_months, f.created_at::timestamptz AS created_at,
         CASE g.effort WHEN 'S' THEN 2 WHEN 'M' THEN 5 WHEN 'L' THEN 15 ELSE 30 END * f.day_rate AS cost,
         CASE g.effort WHEN 'S' THEN 14 WHEN 'M' THEN 30 WHEN 'L' THEN 60 ELSE 90 END AS lead,
         count(*) OVER (PARTITION BY g.id) AS n
  FROM gap g
  JOIN fw f ON f.id = g.id
),
timed AS (
  SELECT p.*,
         CASE WHEN p.deadline_months IS NULL THEN p.lead + p.i * 14
              ELSE round((p.i + 1)::numeric / p.n * round(p.deadline_months * 30.44))::int
         END AS days
  FROM priced p
),
agg AS (
  SELECT t.id, count(*)::int AS gap_count, sum(t.cost) AS total_cost,
         jsonb_agg(jsonb_build_object(
                     'requirement', t.requirement,
                     'missingControl', 'no_control',
                     'effort', t.effort,
                     'estimatedCost', t.cost)
                   ORDER BY t.i) FILTER (WHERE t.i < 200) AS gaps,
         jsonb_agg(jsonb_build_object(
                     'milestone', 'Implement: ' || t.requirement,
                     'deadline', to_char((t.created_at + make_interval(days => t.days)) AT TIME ZONE 'UTC',
                                         'YYYY-MM-DD'),
                     'status', CASE WHEN t.deadline_months IS NOT NULL AND t.lead > t.days
                                    THEN 'at_risk' ELSE 'pending' END)
                   ORDER BY t.i) FILTER (WHERE t.i < 200) AS timeline
  FROM timed t
  GROUP BY t.id
)
INSERT INTO regulation_simulation
  (id, org_id, regulation_name, scenario_type, parameters_json, before_score, after_score,
   gap_count, gaps_json, estimated_total_cost, timeline_json, created_by, created_at)
SELECT f.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', f.regulation_name, f.scenario_type,
       jsonb_strip_nulls(jsonb_build_object(
         'catalogId', f.catalog_id,
         'dayRate', f.day_rate,
         'effortPerGap', f.effort_per_gap,
         'requirements', f.requirements::jsonb,
         'deadlineMonths', f.deadline_months,
         'frameworkName', f.framework_name)),
       round(f.covered::numeric / f.total * 100, 2),
       CASE WHEN f.scenario_type = 'shorten_deadline'
            THEN round(f.covered::numeric / f.total * 100, 2)
            ELSE round(f.covered::numeric
                       / (f.total + jsonb_array_length(f.requirements::jsonb)) * 100, 2)
       END,
       coalesce(a.gap_count, 0), coalesce(a.gaps, '[]'::jsonb), coalesce(a.total_cost, 0),
       coalesce(a.timeline, '[]'::jsonb), f.author::uuid, f.created_at::timestamptz
FROM fw f
LEFT JOIN agg a ON a.id = f.id
ON CONFLICT (id) DO NOTHING;

-- ── Sensitivity analyses (queued) ───────────────────────────────────────────
-- scenarios_json follows createSensitivityAnalysisSchema: the parameter is
-- one of lef, lm, lef_range, lm_range and the low and high values are factors
-- on that FAIR input (1 = unchanged). Without a riskId a factor applies to
-- every risk with FAIR parameters; without a VaR calculation the runner takes
-- all of them. See the header for why these rows are left to the worker.
--
-- The first analysis needs any FAIR parameters in the organisation.
INSERT INTO risk_sensitivity_analysis
  (id, org_id, name, description, scenarios_json, status, created_by, created_at)
SELECT '67000000-0000-4000-8000-000000000031', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       'Gesamtportfolio: Häufigkeit gegen Schadenshöhe',
       'Welcher Hebel wirkt stärker auf den Value at Risk des Portfolios – die Eintrittshäufigkeit (Prävention) oder die Schadenshöhe je Ereignis (Begrenzung)? Zusätzlich wird geprüft, wie stark die Unsicherheit der Schätzungen das Ergebnis treibt.',
       '[{"parameter": "lef", "label": "Eintrittshäufigkeit aller Risiken (halbiert bis verdoppelt)", "lowValue": 0.5, "highValue": 2},
         {"parameter": "lm", "label": "Schadenshöhe aller Risiken (halbiert bis verdoppelt)", "lowValue": 0.5, "highValue": 2},
         {"parameter": "lef_range", "label": "Unsicherheit der Häufigkeitsschätzung", "lowValue": 0.5, "highValue": 1.5},
         {"parameter": "lm_range", "label": "Unsicherheit der Schadensschätzung", "lowValue": 0.5, "highValue": 1.5}]'::jsonb,
       'pending', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-12-15 10:20:00+01'
WHERE EXISTS (SELECT 1 FROM fair_parameters f
               JOIN risk r ON r.id = f.risk_id AND r.deleted_at IS NULL
               WHERE f.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7')
ON CONFLICT (id) DO NOTHING;

-- The second analysis names two risks (ransomware attack, data breach under
-- the GDPR); the POST route refuses a risk without FAIR parameters, so the
-- row is only inserted when both have them.
INSERT INTO risk_sensitivity_analysis
  (id, org_id, name, description, scenarios_json, status, created_by, created_at)
SELECT '67000000-0000-4000-8000-000000000032', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       'Ransomware und Datenpanne: Wirkung der geplanten Maßnahmen',
       'Bandbreite der beiden größten Einzelrisiken: Was bringt die Segmentierung der Produktionsnetze (weniger erfolgreiche Angriffe), was der quartalsweise Wiederherstellungstest (geringerer Schaden je Ereignis), und wie weit reicht das Bußgeldrisiko einer Datenpanne nach oben?',
       '[{"parameter": "lef", "label": "Ransomware: Häufigkeit erfolgreicher Angriffe", "riskId": "d0000000-0000-0000-0000-000000000101", "lowValue": 0.4, "highValue": 1.5},
         {"parameter": "lm", "label": "Ransomware: Schaden je Ereignis", "riskId": "d0000000-0000-0000-0000-000000000101", "lowValue": 0.6, "highValue": 2.5},
         {"parameter": "lef", "label": "Datenpanne: Häufigkeit meldepflichtiger Vorfälle", "riskId": "d0000000-0000-0000-0000-000000000103", "lowValue": 0.5, "highValue": 1.5},
         {"parameter": "lm", "label": "Datenpanne: Schaden je Ereignis einschließlich Bußgeld", "riskId": "d0000000-0000-0000-0000-000000000103", "lowValue": 0.5, "highValue": 3}]'::jsonb,
       'pending', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-12-17 14:05:00+01'
WHERE (SELECT count(*) FROM fair_parameters f
        JOIN risk r ON r.id = f.risk_id AND r.deleted_at IS NULL
        WHERE f.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
          AND f.risk_id IN ('d0000000-0000-0000-0000-000000000101',
                            'd0000000-0000-0000-0000-000000000103')) = 2
ON CONFLICT (id) DO NOTHING;
