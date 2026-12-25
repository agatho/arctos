-- ============================================================================
-- ARCTOS Seed: COBIT 2019 Governance & Management Objectives
-- Source: ISACA COBIT 2019 Framework
-- 5 Domains → 40 Governance/Management Objectives
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-c0b17000000a',
  'COBIT 2019',
  'COBIT 2019 — Governance and Management Objectives for Enterprise IT. 5 domains with 40 objectives.',
  'control', 'platform', 'cobit_2019', '2019', true, '{ics,audit}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "cobit_2019" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('cobit_2019', 'COBIT 2019', 'COBIT 2019 – Governance- und Managementziele für die Unternehmens-IT. 5 Domänen mit 40 Zielen.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Domain: EDM — Evaluate, Direct and Monitor (Governance)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-c0b17000000a', 'EDM', 'Evaluate, Direct and Monitor', 'Governance domain in which the governing body weighs strategic options for I&T, gives direction to senior management on the chosen course, and keeps watch over results and compliance.', 0, 100, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'EDM01', 'Ensured Governance Framework Setting and Maintenance', 'The governing body works out what governance of enterprise I&T needs to cover and sets up, and keeps current, the structures, principles and practices that make that governance work.', 1, 101, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'EDM02', 'Ensured Benefits Delivery', 'Makes sure that I&T investments, services and assets actually produce business value, and that this value is obtained at a cost the enterprise considers reasonable.', 1, 102, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'EDM03', 'Ensured Risk Optimization', 'Ensures the enterprise risk appetite and tolerance are clear and known throughout the organisation, and that I&T-related threats to enterprise value are recognised and kept under management.', 1, 103, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'EDM04', 'Ensured Resource Optimization', 'Governance oversight that enough people, processes and technology are in place for I&T to serve enterprise objectives, while keeping the cost of those resources as low as is sensible.', 1, 104, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'EDM05', 'Ensured Stakeholder Engagement', 'Keeps stakeholders informed through open reporting on I&T performance and conformance; stakeholders agree the targets, the measures used and any corrective actions.', 1, 105, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Domain: APO — Align, Plan and Organize (Management)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-c0b17000000a', 'APO', 'Align, Plan and Organize', 'Management domain covering how I&T is organised, how its strategy is set, and the planning and support activities around it.', 0, 200, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO01', 'Managed I&T Management Framework', 'Sets out how enterprise I&T is governed and managed day to day, and puts in place the roles, decision rights and mechanisms needed to run information and technology use across the enterprise.', 1, 201, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO02', 'Managed Strategy', 'Builds a complete picture of where the business and its I&T stand today, where they should go, and which initiatives will move the enterprise from the current to the target state.', 1, 202, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO03', 'Managed Enterprise Architecture', 'The enterprise defines a shared architecture spanning business processes, information, data, applications and technology, so that business and I&T strategies can be put into practice efficiently.', 1, 203, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO04', 'Managed Innovation', 'Scans for and exploits new I&T developments to drive business innovation, strengthen competitive position and make operations more effective and efficient.', 1, 204, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO05', 'Managed Portfolio', 'Turns the agreed investment direction into a managed portfolio of programmes and services that fits the enterprise architecture vision and the intended portfolio profile.', 1, 205, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO06', 'Managed Budget and Costs', 'Covers the financial side of I&T in both business and IT functions: budgeting, cost and benefit tracking, and setting spending priorities through a formal budget process.', 1, 206, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO07', 'Managed Human Resources', 'Applies a structured approach to staffing I&T so that the organisation structure, assignment of people, decision rights and skill levels are fit for purpose.', 1, 207, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO08', 'Managed Relationships', 'Runs the relationship between business and I&T in a formal, transparent manner, keeping both sides focused on the same goal of successful enterprise outcomes.', 1, 208, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO09', 'Managed Service Agreements', 'Matches I&T services and their service levels to what the enterprise needs, from identifying and specifying services through design, publication and agreement to ongoing monitoring.', 1, 209, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO10', 'Managed Vendors', 'Oversees I&T services obtained from suppliers of every kind, including how suppliers are chosen, how relationships and contracts are handled, and how supplier performance is reviewed.', 1, 210, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO11', 'Managed Quality', 'Quality expectations are set and communicated for processes, procedures and their outcomes; quality measures are gathered and analysed to drive ongoing improvement.', 1, 211, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO12', 'Managed Risk', 'An ongoing cycle of finding, evaluating and lowering I&T-related risk so that it stays inside the tolerance limits agreed by enterprise management.', 1, 212, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO13', 'Managed Security', 'The organisation sets up, runs and oversees a management system for information security.', 1, 213, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'APO14', 'Managed Data', 'Puts lasting, effective management in place for the data assets the enterprise depends on to meet its objectives.', 1, 214, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Domain: BAI — Build, Acquire and Implement (Management)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-c0b17000000a', 'BAI', 'Build, Acquire and Implement', 'Management domain dealing with how I&T solutions are specified, obtained and put in place, and how they are embedded in business processes.', 0, 300, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'BAI01', 'Managed Programs', 'Every programme in the investment portfolio is run in a coordinated way under the enterprise''s standard programme management method and kept in line with strategy.', 1, 301, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'BAI02', 'Managed Requirements Definition', 'Before anything is bought or built, candidate solutions are identified and requirements analysed to confirm they fit strategic needs for processes, applications, information and technology architecture.', 1, 302, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'BAI03', 'Managed Solutions Identification and Build', 'Designs, develops, procures or co-sources the chosen solutions with suppliers and keeps them aligned with enterprise requirements over time.', 1, 303, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'BAI04', 'Managed Availability and Capacity', 'Weighs present and expected demand for availability, performance and capacity against the cost of providing the service, aiming for an economical balance.', 1, 304, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'BAI05', 'Managed Organizational Change', 'Raises the chance that organisational change sticks, happens quickly and carries less risk, addressing the whole change life cycle and everyone affected by it.', 1, 305, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'BAI06', 'Managed IT Changes', 'All changes to business processes, applications and infrastructure, standard and emergency ones included, go through a controlled change procedure.', 1, 306, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'BAI07', 'Managed IT Change Acceptance and Transitioning', 'New solutions are formally accepted and brought into operation, covering rollout planning, system and data conversion, acceptance tests, communication, release, go-live support and a post-implementation review.', 1, 307, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'BAI08', 'Managed Knowledge', 'The organisation keeps knowledge that is relevant, current, checked and dependable readily available so that processes run well and decisions are well informed.', 1, 308, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'BAI09', 'Managed Assets', 'Tracks I&T assets from acquisition to disposal so that they give value at optimal cost, stay in working order, are inventoried and physically safeguarded, and critical assets stay dependable and available.', 1, 309, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'BAI10', 'Managed Configuration', 'Records the key resources and capabilities behind I&T services and how they relate, including collecting configuration data, setting baselines, verifying and auditing records and keeping the repository up to date.', 1, 310, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'BAI11', 'Managed Projects', 'Projects started anywhere in the enterprise follow the standard project management approach, are coordinated with each other and stay aligned with enterprise strategy.', 1, 311, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Domain: DSS — Deliver, Service and Support (Management)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-c0b17000000a', 'DSS', 'Deliver, Service and Support', 'Management domain concerned with running and supporting I&T services in operation, security services included.', 0, 400, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'DSS01', 'Managed Operations', 'Plans and carries out the operational work needed to deliver in-house and outsourced I&T services, following standard operating procedures and performing the monitoring they require.', 1, 401, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'DSS02', 'Managed Service Requests and Incidents', 'Handles user requests and incidents of every type promptly and effectively: requests are logged and fulfilled; incidents are logged, investigated, diagnosed, escalated and resolved so normal service returns.', 1, 402, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'DSS03', 'Managed Problems', 'Problems are identified and categorised and their root causes found, so that they are resolved in time to stop incidents recurring and improvement suggestions can be made.', 1, 403, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'DSS04', 'Managed Continuity', 'Maintains a continuity plan that lets business and I&T respond to incidents and disruptions, keep critical processes and required services running, and keep information available at an acceptable level.', 1, 404, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'DSS05', 'Managed Security Services', 'Protects enterprise information so security risk stays within the level the enterprise accepts under its security policy, by managing security roles and access rights and monitoring security.', 1, 405, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'DSS06', 'Managed Business Process Controls', 'Defines and keeps up suitable controls in business processes, in-house or outsourced, so that the information they handle meets all relevant information control requirements.', 1, 406, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Domain: MEA — Monitor, Evaluate and Assess (Management)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-c0b17000000a', 'MEA', 'Monitor, Evaluate and Assess', 'Management domain for tracking performance, checking conformance and providing assurance over I&T.', 0, 500, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'MEA01', 'Managed Performance and Conformance Monitoring', 'Gathers, checks and assesses business, I&T and process goals and metrics, tracks whether processes meet their agreed performance and conformance targets, and reports results regularly and on time.', 1, 501, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'MEA02', 'Managed System of Internal Control', 'Keeps the control environment under continuous review through self-assessments and independent assurance, so that management can spot control weaknesses and inefficiencies and start improvements.', 1, 502, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'MEA03', 'Managed Compliance with External Requirements', 'Checks that I&T processes and the business processes they support meet legal, regulatory and contractual obligations, and gains assurance that those obligations were identified and are being met.', 1, 503, 'active'),
('c0000000-0000-0000-0000-c0b17000000a', 'MEA04', 'Managed Assurance', 'Helps the organisation plan, scope, carry out and follow up assurance reviews efficiently and effectively, guided by a roadmap that matches its overall assurance approach.', 1, 504, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "cobit_2019" — generated from sql/catalog-i18n/cobit_2019.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('EDM', NULL, 'Evaluieren, Vorgeben und Überwachen', NULL, 'Governance-Domäne, in der Anforderungen, Rahmenbedingungen und Optionen der Anspruchsgruppen bewertet, über Priorisierung und Entscheidungen die Richtung vorgegeben sowie Leistung und Regelkonformität überwacht werden.'),
  ('EDM01', NULL, 'Sichergestellte Festlegung und Pflege des Governance-Rahmenwerks', NULL, 'Ermittelt und beschreibt die Anforderungen an die Governance der Unternehmens-IT und sorgt dafür, dass die dafür nötigen Governance-Enabler eingerichtet und gepflegt werden.'),
  ('EDM02', NULL, 'Sichergestellte Nutzenrealisierung', NULL, 'Zielt darauf ab, dass Investitionen in IT über Geschäftsprozesse, IT-Services und IT-Assets einen möglichst hohen Wertbeitrag für das Unternehmen bei vertretbaren Kosten erbringen.'),
  ('EDM03', NULL, 'Sichergestellte Risikooptimierung', NULL, 'Sorgt dafür, dass Risikobereitschaft und Risikotoleranz des Unternehmens verstanden, formuliert und kommuniziert werden und IT-bezogene Risiken für den Unternehmenswert erkannt und gesteuert werden.'),
  ('EDM04', NULL, 'Sichergestellte Ressourcenoptimierung', NULL, 'Stellt sicher, dass ausreichende IT-bezogene Ressourcen (Menschen, Prozesse und Technologie) verfügbar sind, um die Unternehmensziele wirksam und kostenoptimal zu unterstützen.'),
  ('EDM05', NULL, 'Sichergestellte Einbindung der Anspruchsgruppen', NULL, 'Sorgt für eine transparente Messung und Berichterstattung zu Leistung und Regelkonformität der Unternehmens-IT, wobei die Anspruchsgruppen Ziele, Kennzahlen und erforderliche Abhilfemaßnahmen freigeben.'),
  ('APO', NULL, 'Ausrichten, Planen und Organisieren', NULL, 'Management-Domäne zur übergreifenden Organisation, Strategie und zu den unterstützenden Tätigkeiten der IT.'),
  ('APO01', NULL, 'Gesteuertes I&T-Management-Rahmenwerk', NULL, 'Klärt und pflegt Governance und Management der Unternehmens-IT und richtet Mechanismen und Befugnisse ein, mit denen Informationen und die IT-Nutzung im Unternehmen gesteuert werden.'),
  ('APO02', NULL, 'Gesteuerte Strategie', NULL, 'Schafft ein Gesamtbild des heutigen Geschäfts- und IT-Umfelds, der künftigen Ausrichtung und der Initiativen, die für den Übergang in den angestrebten Zielzustand erforderlich sind.'),
  ('APO03', NULL, 'Gesteuerte Unternehmensarchitektur', NULL, 'Baut eine gemeinsame Architektur aus Geschäftsprozess-, Informations-, Daten-, Anwendungs- und Technologieschicht auf, um Unternehmens- und IT-Strategie wirksam und wirtschaftlich umzusetzen.'),
  ('APO04', NULL, 'Gesteuerte Innovation', NULL, 'Nutzt technologische Entwicklungen der IT, um Wettbewerbsvorteile, geschäftliche Innovation sowie eine höhere Wirksamkeit und Effizienz des Betriebs zu erreichen.'),
  ('APO05', NULL, 'Gesteuertes Portfolio', NULL, 'Setzt die strategische Investitionsausrichtung im Einklang mit der Vision der Unternehmensarchitektur und den angestrebten Eigenschaften des Investitions- und Serviceportfolios um.'),
  ('APO06', NULL, 'Gesteuertes Budget und Kosten', NULL, 'Steuert die IT-bezogenen Finanzaktivitäten in Fachbereichen und IT, einschließlich Budget-, Kosten- und Nutzenmanagement sowie der Priorisierung von Ausgaben über eine formale Budgetplanung.'),
  ('APO07', NULL, 'Gesteuerte Personalressourcen', NULL, 'Bietet einen strukturierten Ansatz für eine optimale Aufstellung, Stellenbesetzung, Entscheidungsbefugnisse und Kompetenzen der Mitarbeitenden.'),
  ('APO08', NULL, 'Gesteuerte Beziehungen', NULL, 'Gestaltet die Beziehung zwischen Fachbereichen und IT formalisiert und transparent, damit beide auf das gemeinsame Ziel erfolgreicher Unternehmensergebnisse hinarbeiten.'),
  ('APO09', NULL, 'Gesteuerte Servicevereinbarungen', NULL, 'Richtet IT-gestützte Services und Service-Level an den Bedürfnissen und Erwartungen des Unternehmens aus – von Identifikation und Spezifikation über Gestaltung, Veröffentlichung und Vereinbarung bis zur Überwachung.'),
  ('APO10', NULL, 'Gesteuerte Lieferanten', NULL, 'Steuert IT-bezogene Leistungen aller Arten von Lieferanten entsprechend den Unternehmensanforderungen, einschließlich Auswahl, Beziehungs- und Vertragsmanagement sowie Überprüfung und Überwachung der Lieferantenleistung.'),
  ('APO11', NULL, 'Gesteuerte Qualität', NULL, 'Legt Qualitätsanforderungen an Prozesse, Verfahren und die zugehörigen Ergebnisse fest und kommuniziert sie; Qualitätskennzahlen werden überwacht, erhoben und ausgewertet, um die Qualität fortlaufend zu verbessern.'),
  ('APO12', NULL, 'Gesteuertes Risiko', NULL, 'Erkennt, bewertet und reduziert IT-bezogene Risiken fortlaufend innerhalb der von der Unternehmensleitung festgelegten Toleranzgrenzen.'),
  ('APO13', NULL, 'Gesteuerte Sicherheit', NULL, 'Legt ein Managementsystem für Informationssicherheit fest, betreibt es und überwacht es.'),
  ('APO14', NULL, 'Gesteuerte Daten', NULL, 'Erreicht und erhält ein wirksames Management der kritischen Datenbestände, die für die Unternehmensziele benötigt werden.'),
  ('BAI', NULL, 'Aufbauen, Beschaffen und Implementieren', NULL, 'Management-Domäne zur Festlegung, Beschaffung und Einführung von IT-Lösungen und zu deren Integration in die Geschäftsprozesse.'),
  ('BAI01', NULL, 'Gesteuerte Programme', NULL, 'Steuert alle Programme aus dem Investitionsportfolio abgestimmt auf die Unternehmensstrategie und koordiniert nach dem einheitlichen Vorgehen für das Programmmanagement.'),
  ('BAI02', NULL, 'Gesteuerte Anforderungsdefinition', NULL, 'Ermittelt Lösungen und analysiert Anforderungen vor Beschaffung oder Entwicklung, damit sie mit den strategischen Anforderungen an Geschäftsprozesse, Anwendungen, Informationen und Technologiearchitektur übereinstimmen.'),
  ('BAI03', NULL, 'Gesteuerte Identifikation und Entwicklung von Lösungen', NULL, 'Baut identifizierte Lösungen entsprechend den Unternehmensanforderungen auf und pflegt sie, einschließlich Design, Entwicklung, Beschaffung und Zusammenarbeit mit Lieferanten.'),
  ('BAI04', NULL, 'Gesteuerte Verfügbarkeit und Kapazität', NULL, 'Bringt den heutigen und künftigen Bedarf an Verfügbarkeit, Leistung und Kapazität mit einer kosteneffizienten Leistungserbringung in Einklang.'),
  ('BAI05', NULL, 'Gesteuerter organisatorischer Wandel', NULL, 'Erhöht die Wahrscheinlichkeit, nachhaltige organisatorische Veränderungen zügig und risikoarm umzusetzen, und betrachtet dabei den gesamten Lebenszyklus der Veränderung und alle betroffenen Anspruchsgruppen.'),
  ('BAI06', NULL, 'Gesteuerte IT-Änderungen', NULL, 'Steuert alle Änderungen kontrolliert, einschließlich Standardänderungen und Notfallwartung an Geschäftsprozessen, Anwendungen und Infrastruktur.'),
  ('BAI07', NULL, 'Gesteuerte Abnahme und Überführung von IT-Änderungen', NULL, 'Nimmt neue Lösungen formal ab und überführt sie in den Betrieb – mit Einführungsplanung, System- und Datenmigration, Abnahmetests, Kommunikation, Release-Vorbereitung, Produktivsetzung, Nachbetreuung und abschließender Nachbetrachtung.'),
  ('BAI08', NULL, 'Gesteuertes Wissen', NULL, 'Hält relevantes, aktuelles, geprüftes und verlässliches Wissen verfügbar, das alle Prozessaktivitäten und Entscheidungen unterstützt.'),
  ('BAI09', NULL, 'Gesteuerte Assets', NULL, 'Steuert IT-Assets über ihren gesamten Lebenszyklus, damit sie kostenoptimal Nutzen stiften, betriebsfähig bleiben, erfasst und physisch geschützt sind und für die Servicefähigkeit kritische Assets zuverlässig verfügbar sind.'),
  ('BAI10', NULL, 'Gesteuerte Konfiguration', NULL, 'Beschreibt die zentralen Ressourcen und Fähigkeiten für IT-gestützte Services und deren Beziehungen und hält sie aktuell – durch Erfassung von Konfigurationsdaten, Baselines, Prüfung der Konfigurationsdaten und Pflege des Konfigurationsverzeichnisses.'),
  ('BAI11', NULL, 'Gesteuerte Projekte', NULL, 'Steuert alle im Unternehmen gestarteten Projekte abgestimmt auf die Unternehmensstrategie und koordiniert nach dem einheitlichen Vorgehen für das Projektmanagement.'),
  ('DSS', NULL, 'Bereitstellen, Betreiben und Unterstützen', NULL, 'Management-Domäne zur betrieblichen Bereitstellung und Unterstützung von IT-Services einschließlich der Sicherheit.'),
  ('DSS01', NULL, 'Gesteuerter Betrieb', NULL, 'Koordiniert und führt die betrieblichen Tätigkeiten und Verfahren für interne und ausgelagerte IT-Services durch, einschließlich festgelegter Standardbetriebsverfahren und der nötigen Überwachung.'),
  ('DSS02', NULL, 'Gesteuerte Serviceanfragen und Störungen', NULL, 'Reagiert zeitnah und wirksam auf Anfragen von Nutzern und behebt Störungen aller Art: Der Normalbetrieb wird wiederhergestellt, Anfragen werden erfasst und erfüllt, Störungen erfasst, untersucht, diagnostiziert, eskaliert und gelöst.'),
  ('DSS03', NULL, 'Gesteuerte Probleme', NULL, 'Erkennt und klassifiziert Probleme und ihre Ursachen, behebt sie rechtzeitig, um wiederkehrende Störungen zu vermeiden, und leitet Verbesserungsvorschläge ab.'),
  ('DSS04', NULL, 'Gesteuerte Kontinuität', NULL, 'Erstellt und pflegt einen Plan, mit dem Fachbereiche und IT auf Vorfälle und Unterbrechungen reagieren, kritische Geschäftsprozesse und benötigte IT-Services fortführen und die Verfügbarkeit von Informationen auf einem vertretbaren Niveau halten.'),
  ('DSS05', NULL, 'Gesteuerte Sicherheitsdienste', NULL, 'Schützt Unternehmensinformationen gemäß Sicherheitsrichtlinie, sodass das Informationssicherheitsrisiko im akzeptierten Rahmen bleibt; Sicherheitsrollen und Zugriffsrechte werden eingerichtet und gepflegt und die Sicherheit wird überwacht.'),
  ('DSS06', NULL, 'Gesteuerte Geschäftsprozesskontrollen', NULL, 'Legt angemessene Kontrollen in Geschäftsprozessen fest und pflegt sie, damit Informationen aus eigenen oder ausgelagerten Prozessen alle maßgeblichen Anforderungen an die Informationskontrolle erfüllen.'),
  ('MEA', NULL, 'Überwachen, Evaluieren und Beurteilen', NULL, 'Management-Domäne zur Leistungsüberwachung, Bewertung der Regelkonformität und zu Assurance-Aktivitäten.'),
  ('MEA01', NULL, 'Gesteuerte Überwachung von Leistung und Konformität', NULL, 'Erhebt, validiert und bewertet Geschäfts-, IT- und Prozessziele samt Kennzahlen, überwacht die Prozesse gegen die vereinbarten Leistungs- und Konformitätsziele und berichtet systematisch und zeitnah.'),
  ('MEA02', NULL, 'Gesteuertes internes Kontrollsystem', NULL, 'Überwacht und bewertet das Kontrollumfeld fortlaufend, einschließlich Selbstbeurteilungen und unabhängiger Prüfungen, damit das Management Kontrollschwächen und Ineffizienzen erkennt und Verbesserungen anstößt.'),
  ('MEA03', NULL, 'Gesteuerte Einhaltung externer Anforderungen', NULL, 'Beurteilt, ob IT-Prozesse und IT-gestützte Geschäftsprozesse Gesetze, Vorschriften und vertragliche Anforderungen einhalten, und verschafft Gewissheit, dass diese Anforderungen erkannt und erfüllt sind.'),
  ('MEA04', NULL, 'Gesteuerte Assurance', NULL, 'Befähigt die Organisation, effiziente und wirksame Assurance-Vorhaben zu gestalten, indem sie Leitlinien für Planung, Umfangsfestlegung, Durchführung und Nachverfolgung von Prüfungen entlang einer zum Assurance-Ansatz passenden Roadmap bereitstellt.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'cobit_2019'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
