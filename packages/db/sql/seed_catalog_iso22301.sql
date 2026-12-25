-- ============================================================================
-- ARCTOS Seed: ISO 22301:2019 Business Continuity Management System
-- Source: ISO 22301:2019 Security and resilience — BCMS — Requirements
-- Structure: Clauses (Level 0) -> Requirements (Level 1)
-- Target Modules: bcms
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-223010000000',
  'ISO 22301:2019',
  'Security and resilience — Business continuity management systems — Requirements. Clauses 4 through 10 specifying requirements for implementing, maintaining and improving a BCMS.',
  'control', 'platform', 'iso_22301_2019', '2019', true, '{bcms}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "iso_22301_2019" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('iso_22301_2019', 'ISO 22301:2019', 'Sicherheit und Resilienz – Business-Continuity-Managementsysteme – Anforderungen. Abschnitte 4 bis 10 mit den Anforderungen an Einführung, Aufrechterhaltung und Verbesserung eines BCMS.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Clause 4: Context of the organization
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-223010000000', '4', 'Context of the organization', 'Understanding the organization, its context, needs of interested parties, scope and BCMS', 0, 400, 'active'),
('c0000000-0000-0000-0000-223010000000', '4.1', 'Understanding the organization and its context', 'Identifies the internal and external factors that matter to the organisation''s mission and could help or hinder what its business continuity system is meant to achieve.', 1, 401, 'active'),
('c0000000-0000-0000-0000-223010000000', '4.2', 'Understanding the needs and expectations of interested parties', 'Names the stakeholders relevant to business continuity, what they require, and the legal and regulatory obligations that apply.', 1, 402, 'active'),
('c0000000-0000-0000-0000-223010000000', '4.3', 'Determining the scope of the BCMS', 'Decides which parts of the organisation, products and services the continuity system covers, taking account of its context and stakeholder requirements.', 1, 403, 'active'),
('c0000000-0000-0000-0000-223010000000', '4.4', 'Business continuity management system', 'The organisation sets up and runs its business continuity system, keeps it current and develops it further, including the processes it needs and how they interact.', 1, 404, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Clause 5: Leadership
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-223010000000', '5', 'Leadership', 'Leadership commitment, policy, and organizational roles, responsibilities and authorities', 0, 500, 'active'),
('c0000000-0000-0000-0000-223010000000', '5.1', 'Leadership and commitment', 'Senior leadership takes visible ownership of business continuity: it sees that policy and objectives exist, that resources are provided and that the system delivers its intended results.', 1, 501, 'active'),
('c0000000-0000-0000-0000-223010000000', '5.2', 'Policy', 'Senior leadership issues a business continuity policy suited to the organisation that frames its objectives and commits it to meeting applicable requirements and to ongoing improvement.', 1, 502, 'active'),
('c0000000-0000-0000-0000-223010000000', '5.3', 'Organizational roles, responsibilities and authorities', 'Leadership makes clear who holds which continuity role and authority, and makes these assignments known throughout the organisation.', 1, 503, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Clause 6: Planning
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-223010000000', '6', 'Planning', 'Actions to address risks and opportunities, BC objectives and planning to achieve them', 0, 600, 'active'),
('c0000000-0000-0000-0000-223010000000', '6.1', 'Actions to address risks and opportunities', 'Looks at the risks and opportunities that could affect whether the continuity system works, and plans action to avoid or lessen unwanted effects and to support improvement.', 1, 601, 'active'),
('c0000000-0000-0000-0000-223010000000', '6.2', 'Business continuity objectives and plans to achieve them', 'Sets measurable continuity goals for relevant functions and levels that are consistent with the policy, tracked, shared with those concerned and updated when needed.', 1, 602, 'active'),
('c0000000-0000-0000-0000-223010000000', '6.3', 'Planning of changes', 'Changes to the continuity management system are made according to a plan rather than ad hoc, so that they happen in an orderly way.', 1, 603, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Clause 7: Support
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-223010000000', '7', 'Support', 'Resources, competence, awareness, communication and documented information', 0, 700, 'active'),
('c0000000-0000-0000-0000-223010000000', '7.1', 'Resources', 'Works out and supplies the resources required to set up, run, maintain and improve business continuity management.', 1, 701, 'active'),
('c0000000-0000-0000-0000-223010000000', '7.2', 'Competence', 'Defines what skills people need when their work affects continuity performance, and makes sure they have them through education, training or experience.', 1, 702, 'active'),
('c0000000-0000-0000-0000-223010000000', '7.3', 'Awareness', 'People working for the organisation know the continuity policy, how they contribute to making the system effective and what happens if they do not follow it.', 1, 703, 'active'),
('c0000000-0000-0000-0000-223010000000', '7.4', 'Communication', 'Plans internal and external communication about business continuity: the topics, timing, audiences and channels to use.', 1, 704, 'active'),
('c0000000-0000-0000-0000-223010000000', '7.5', 'Documented information', 'Keeps the documents and records that the continuity system needs to work effectively, both those the standard calls for and those the organisation itself considers necessary.', 1, 705, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Clause 8: Operation
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-223010000000', '8', 'Operation', 'Operational planning and control, BIA, risk assessment, BC strategies, BC plans and exercise programme', 0, 800, 'active'),
('c0000000-0000-0000-0000-223010000000', '8.1', 'Operational planning and control', 'Plans, runs and controls the processes that deliver business continuity and the actions decided in planning, managing planned changes and looking into unplanned ones.', 1, 801, 'active'),
('c0000000-0000-0000-0000-223010000000', '8.2', 'Business impact analysis and risk assessment', 'A documented, repeatable process sets the context, works out how disruptions would affect the business (BIA) and rates the risk of those disruptions occurring.', 1, 802, 'active'),
('c0000000-0000-0000-0000-223010000000', '8.3', 'Business continuity strategies and solutions', 'Based on the BIA and risk assessment results, the organisation picks continuity strategies and solutions that protect priority activities, stabilise and restore operations and limit the damage.', 1, 803, 'active'),
('c0000000-0000-0000-0000-223010000000', '8.4', 'Business continuity plans and procedures', 'Continuity plans and procedures are created and kept current so the organisation can handle a disruption, keep priority activities going within the BIA recovery objectives and return to normal.', 1, 804, 'active'),
('c0000000-0000-0000-0000-223010000000', '8.5', 'Exercise programme', 'A programme of realistic, scenario-based exercises checks that continuity strategies and solutions meet the objectives, with findings captured in reports after each exercise.', 1, 805, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Clause 9: Performance evaluation
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-223010000000', '9', 'Performance evaluation', 'Monitoring, measurement, analysis, evaluation, internal audit and management review', 0, 900, 'active'),
('c0000000-0000-0000-0000-223010000000', '9.1', 'Monitoring, measurement, analysis and evaluation', 'Decides what aspects of business continuity are tracked and measured, which methods are used, and at what points the results are reviewed and assessed.', 1, 901, 'active'),
('c0000000-0000-0000-0000-223010000000', '9.2', 'Internal audit', 'Regular internal audits check whether the continuity system meets the organisation''s own requirements and those of the standard, and whether it is properly in place and maintained.', 1, 902, 'active'),
('c0000000-0000-0000-0000-223010000000', '9.3', 'Management review', 'Senior leadership periodically checks that the continuity system is still appropriate and effective, considering open actions, changes in context and continuity performance.', 1, 903, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Clause 10: Improvement
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-223010000000', '10', 'Improvement', 'Nonconformity, corrective action and continual improvement', 0, 1000, 'active'),
('c0000000-0000-0000-0000-223010000000', '10.1', 'Nonconformity and corrective action', 'When something does not conform, the organisation deals with it, looks for the causes, takes action to stop it recurring, checks the action worked and adjusts the system if needed.', 1, 1001, 'active'),
('c0000000-0000-0000-0000-223010000000', '10.2', 'Continual improvement', 'Uses policy, objectives, audit results, analysis of monitored events, corrective actions and management review findings to keep making business continuity management better.', 1, 1002, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "iso_22301_2019" — generated from sql/catalog-i18n/iso_22301_2019.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('4', NULL, 'Kontext der Organisation', NULL, 'Verständnis der Organisation und ihres Umfelds sowie der Erwartungen interessierter Parteien; Festlegung des Anwendungsbereichs und des BCMS.'),
  ('4.1', NULL, 'Verstehen der Organisation und ihres Kontexts', NULL, 'Die Organisation ermittelt die internen und externen Themen, die für ihren Zweck relevant sind und beeinflussen, ob das BCMS seine beabsichtigten Ergebnisse erreichen kann.'),
  ('4.2', NULL, 'Erfordernisse und Erwartungen interessierter Parteien', NULL, 'Die Organisation bestimmt, welche interessierten Parteien für das BCMS relevant sind und welche Anforderungen sie stellen, einschließlich gesetzlicher und regulatorischer Vorgaben.'),
  ('4.3', NULL, 'Festlegung des Anwendungsbereichs des BCMS', NULL, 'Legt Grenzen und Geltungsbereich des BCMS unter Berücksichtigung interner und externer Themen, der Anforderungen interessierter Parteien sowie der Produkte und Dienstleistungen der Organisation fest.'),
  ('4.4', NULL, 'Business-Continuity-Managementsystem', NULL, 'Die Organisation baut ein BCMS mit den erforderlichen Prozessen und deren Wechselwirkungen auf, betreibt es, hält es aufrecht und verbessert es fortlaufend.'),
  ('5', NULL, 'Führung', NULL, 'Engagement der obersten Leitung, Business-Continuity-Politik sowie Rollen, Verantwortlichkeiten und Befugnisse in der Organisation.'),
  ('5.1', NULL, 'Führung und Verpflichtung', NULL, 'Die oberste Leitung zeigt Führung und Engagement für das BCMS, indem sie für festgelegte Politik und Ziele, ausreichende Ressourcen und das Erreichen der beabsichtigten Ergebnisse sorgt.'),
  ('5.2', NULL, 'Business-Continuity-Politik', NULL, 'Die oberste Leitung legt eine angemessene Business-Continuity-Politik fest, die einen Rahmen für die Ziele bietet und sich zur Erfüllung geltender Anforderungen und zur fortlaufenden Verbesserung bekennt.'),
  ('5.3', NULL, 'Rollen, Verantwortlichkeiten und Befugnisse in der Organisation', NULL, 'Die oberste Leitung sorgt dafür, dass Verantwortlichkeiten und Befugnisse für relevante Rollen zugewiesen und innerhalb der Organisation bekannt gemacht werden.'),
  ('6', NULL, 'Planung', NULL, 'Umgang mit Risiken und Chancen, Business-Continuity-Ziele und die Planung zu ihrer Erreichung.'),
  ('6.1', NULL, 'Maßnahmen zum Umgang mit Risiken und Chancen', NULL, 'Die Organisation ermittelt die Risiken und Chancen, die sie angehen muss, damit das BCMS seine Ergebnisse erreicht, unerwünschte Auswirkungen vermieden oder verringert werden und eine fortlaufende Verbesserung gelingt.'),
  ('6.2', NULL, 'Business-Continuity-Ziele und Planung zu deren Erreichung', NULL, 'Für relevante Funktionen und Ebenen werden messbare, mit der BC-Politik vereinbare Business-Continuity-Ziele festgelegt, überwacht, kommuniziert und bei Bedarf aktualisiert.'),
  ('6.3', NULL, 'Planung von Änderungen', NULL, 'Stellt die Organisation fest, dass das BCMS geändert werden muss, werden die Änderungen geplant und systematisch umgesetzt.'),
  ('7', NULL, 'Unterstützung', NULL, 'Ressourcen, Kompetenz, Bewusstsein, Kommunikation und dokumentierte Information.'),
  ('7.1', NULL, 'Ressourcen', NULL, 'Die Organisation bestimmt die für Aufbau, Umsetzung, Aufrechterhaltung und fortlaufende Verbesserung des BCMS benötigten Ressourcen und stellt sie bereit.'),
  ('7.2', NULL, 'Kompetenz', NULL, 'Die Organisation legt fest, welche Kompetenz Personen benötigen, deren Tätigkeit die Business-Continuity-Leistung beeinflusst, und stellt sicher, dass sie diese durch Ausbildung, Schulung oder Erfahrung besitzen.'),
  ('7.3', NULL, 'Bewusstsein', NULL, 'Personen, die unter der Aufsicht der Organisation arbeiten, kennen die BC-Politik, ihren Beitrag zur Wirksamkeit des BCMS und die Folgen, wenn Anforderungen nicht erfüllt werden.'),
  ('7.4', NULL, 'Kommunikation', NULL, 'Die Organisation legt fest, welche interne und externe Kommunikation zum BCMS erforderlich ist: was, wann, mit wem und auf welchem Weg kommuniziert wird.'),
  ('7.5', NULL, 'Dokumentierte Information', NULL, 'Das BCMS umfasst die von der Norm geforderte sowie die von der Organisation für seine Wirksamkeit als notwendig erachtete dokumentierte Information.'),
  ('8', NULL, 'Betrieb', NULL, 'Betriebliche Planung und Steuerung, Business-Impact-Analyse, Risikobeurteilung, BC-Strategien, BC-Pläne und Übungsprogramm.'),
  ('8.1', NULL, 'Betriebliche Planung und Steuerung', NULL, 'Die Organisation plant, verwirklicht und steuert die erforderlichen Prozesse und die in der Planung festgelegten Maßnahmen, einschließlich geplanter Änderungen und der Überprüfung unbeabsichtigter Änderungen.'),
  ('8.2', NULL, 'Business-Impact-Analyse und Risikobeurteilung', NULL, 'Die Organisation betreibt einen formellen, dokumentierten Prozess für BIA und Risikobeurteilung, der den Kontext festlegt, die Auswirkungen von Unterbrechungen auf den Geschäftsbetrieb bewertet und Unterbrechungsrisiken einschätzt.'),
  ('8.3', NULL, 'Business-Continuity-Strategien und -Lösungen', NULL, 'Auf Grundlage der Ergebnisse von BIA und Risikobeurteilung werden Strategien und Lösungen ausgewählt, die priorisierte Aktivitäten schützen, den Betrieb stabilisieren und wiederaufnehmen und Auswirkungen begrenzen.'),
  ('8.4', NULL, 'Business-Continuity-Pläne und -Verfahren', NULL, 'Die Organisation erstellt und pflegt Pläne und Verfahren, um störende Ereignisse zu bewältigen, Aktivitäten gemäß den in der BIA ermittelten Wiederanlaufzielen fortzuführen und den Betrieb wiederherzustellen.'),
  ('8.5', NULL, 'Übungsprogramm', NULL, 'Ein Übungsprogramm auf Basis geeigneter Szenarien prüft, ob BC-Strategien und -Lösungen mit den BC-Zielen übereinstimmen, und hält die Ergebnisse jeder Übung in einem Bericht fest.'),
  ('9', NULL, 'Bewertung der Leistung', NULL, 'Überwachung, Messung, Analyse und Bewertung, internes Audit und Managementbewertung.'),
  ('9.1', NULL, 'Überwachung, Messung, Analyse und Bewertung', NULL, 'Die Organisation legt fest, was mit welchen Methoden und zu welchem Zeitpunkt überwacht und gemessen wird und wann die Ergebnisse analysiert und bewertet werden.'),
  ('9.2', NULL, 'Internes Audit', NULL, 'In geplanten Abständen werden interne Audits durchgeführt, die zeigen, ob das BCMS den eigenen Anforderungen der Organisation und denen der Norm entspricht sowie wirksam umgesetzt und aufrechterhalten wird.'),
  ('9.3', NULL, 'Managementbewertung', NULL, 'Die oberste Leitung bewertet das BCMS regelmäßig auf fortdauernde Eignung, Angemessenheit und Wirksamkeit und berücksichtigt dabei den Stand der Maßnahmen, Veränderungen interner und externer Themen sowie die BC-Leistung.'),
  ('10', NULL, 'Verbesserung', NULL, 'Nichtkonformität, Korrekturmaßnahmen und fortlaufende Verbesserung.'),
  ('10.1', NULL, 'Nichtkonformität und Korrekturmaßnahmen', NULL, 'Bei einer Nichtkonformität reagiert die Organisation, prüft, ob Ursachen beseitigt werden müssen, setzt die nötigen Maßnahmen um, bewertet deren Wirksamkeit und passt das BCMS bei Bedarf an.'),
  ('10.2', NULL, 'Fortlaufende Verbesserung', NULL, 'Eignung, Angemessenheit und Wirksamkeit des BCMS werden unter Nutzung von BC-Politik, Zielen, Auditergebnissen, Ereignisanalysen, Korrekturmaßnahmen und Managementbewertung fortlaufend verbessert.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'iso_22301_2019'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
