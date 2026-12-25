-- ============================================================================
-- ARCTOS Seed: IIA Global Internal Audit Standards 2024
-- Source: The Institute of Internal Auditors (IIA)
-- 5 Domains + Topical Requirements → Standards
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-11a000000000',
  'IIA Global Internal Audit Standards 2024',
  'Global Internal Audit Standards (GIAS) 2024 — 5 domains with 23 standards plus topical requirements for the professional practice of internal auditing.',
  'reference', 'platform', 'iia_standards_2024', '2024', true, '{audit}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "iia_standards_2024" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('iia_standards_2024', 'IIA Globale Standards für die Interne Revision 2024', 'Globale Standards für die Interne Revision (GIAS) 2024 – 5 Bereiche mit 23 Standards sowie themenbezogene Anforderungen an die berufliche Praxis der Internen Revision.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Domain I: Purpose of Internal Auditing (Standards 1.1–1.3)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-11a000000000', 'DOM-I', 'Domain I — Purpose of Internal Auditing', 'Internal auditing strengthens the organizations ability to create, protect, and sustain value by providing the board and management with independent, risk-based, and objective assurance, advice, and insight.', 0, 100, 'active'),
('c0000000-0000-0000-0000-11a000000000', '1.1', 'Internal Audit Mandate', 'The internal audit function must have a mandate that is formally defined in a charter, approved by the board, and communicated throughout the organization.', 1, 101, 'active'),
('c0000000-0000-0000-0000-11a000000000', '1.2', 'Ethics and Professionalism — Purpose Domain', 'Internal auditors must demonstrate integrity and professional behavior in their work as it relates to the purpose of internal auditing.', 1, 102, 'active'),
('c0000000-0000-0000-0000-11a000000000', '1.3', 'Authority and Responsibility for Internal Auditing', 'The internal audit function must have sufficient authority and responsibility to fulfill its mandate, as defined in the charter.', 1, 103, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Domain II: Ethics and Professionalism (Standards 2.1–2.5)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-11a000000000', 'DOM-II', 'Domain II — Ethics and Professionalism', 'Internal auditors must behave ethically and apply due professional care to maintain trust and credibility.', 0, 200, 'active'),
('c0000000-0000-0000-0000-11a000000000', '2.1', 'Integrity', 'Internal auditors must demonstrate integrity in their work by being honest, diligent, and responsible to build trust and provide the basis for reliance on their judgment.', 1, 201, 'active'),
('c0000000-0000-0000-0000-11a000000000', '2.2', 'Objectivity', 'Internal auditors must maintain an unbiased mental attitude and avoid conflicts of interest that would impair their ability to perform their responsibilities impartially.', 1, 202, 'active'),
('c0000000-0000-0000-0000-11a000000000', '2.3', 'Competency', 'Internal auditors must possess and apply the knowledge, skills, and abilities needed to fulfill their individual and collective responsibilities.', 1, 203, 'active'),
('c0000000-0000-0000-0000-11a000000000', '2.4', 'Due Professional Care', 'Internal auditors must apply the care and skill expected of a reasonably prudent and competent internal auditor performing similar engagements.', 1, 204, 'active'),
('c0000000-0000-0000-0000-11a000000000', '2.5', 'Continuing Professional Development', 'Internal auditors must enhance their knowledge, skills, and other competencies through continuing professional development.', 1, 205, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Domain III: Governing the Internal Audit Function (Standards 3.1–3.4)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-11a000000000', 'DOM-III', 'Domain III — Governing the Internal Audit Function', 'The board establishes and protects the internal audit functions role through oversight, independence, and adequate resources.', 0, 300, 'active'),
('c0000000-0000-0000-0000-11a000000000', '3.1', 'Board Oversight of Internal Auditing', 'The board must oversee the internal audit function to ensure it operates effectively and fulfills its mandate.', 1, 301, 'active'),
('c0000000-0000-0000-0000-11a000000000', '3.2', 'Independence of the Internal Audit Function', 'The board must establish and protect the independence of the internal audit function by ensuring it is free from conditions that threaten its ability to carry out responsibilities in an unbiased manner.', 1, 302, 'active'),
('c0000000-0000-0000-0000-11a000000000', '3.3', 'Qualified Chief Audit Executive', 'The chief audit executive must be qualified and suitable for the role with the necessary competencies, experience, and professional certifications.', 1, 303, 'active'),
('c0000000-0000-0000-0000-11a000000000', '3.4', 'Resources for the Internal Audit Function', 'The chief audit executive must ensure the internal audit function has sufficient and appropriate resources to fulfill its mandate.', 1, 304, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Domain IV: Managing the Internal Audit Function (Standards 4.1–4.5)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-11a000000000', 'DOM-IV', 'Domain IV — Managing the Internal Audit Function', 'The chief audit executive must manage the internal audit function effectively to ensure it adds value to the organization.', 0, 400, 'active'),
('c0000000-0000-0000-0000-11a000000000', '4.1', 'Strategic Internal Audit Plan', 'The chief audit executive must develop and maintain a strategic internal audit plan that is aligned with the organizations priorities and risk profile.', 1, 401, 'active'),
('c0000000-0000-0000-0000-11a000000000', '4.2', 'Risk-Based Internal Audit Plan', 'The chief audit executive must develop a risk-based internal audit plan that determines the priorities of the internal audit function and is consistent with the organizations goals.', 1, 402, 'active'),
('c0000000-0000-0000-0000-11a000000000', '4.3', 'Resource Management', 'The chief audit executive must manage the human, technological, and financial resources of the internal audit function effectively.', 1, 403, 'active'),
('c0000000-0000-0000-0000-11a000000000', '4.4', 'Quality Assurance and Improvement Program', 'The chief audit executive must develop and maintain a quality assurance and improvement program that covers all aspects of the internal audit function.', 1, 404, 'active'),
('c0000000-0000-0000-0000-11a000000000', '4.5', 'Communication with the Board and Senior Management', 'The chief audit executive must communicate the internal audit functions plans, resource requirements, and results to the board and senior management.', 1, 405, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Domain V: Performing Internal Audit Services (Standards 5.1–5.6)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-11a000000000', 'DOM-V', 'Domain V — Performing Internal Audit Services', 'Internal auditors must plan, perform, and communicate results of assurance and advisory engagements effectively.', 0, 500, 'active'),
('c0000000-0000-0000-0000-11a000000000', '5.1', 'Planning Engagements', 'Internal auditors must develop and document a plan for each engagement to ensure the engagement achieves its objectives.', 1, 501, 'active'),
('c0000000-0000-0000-0000-11a000000000', '5.2', 'Performing Engagement Work', 'Internal auditors must identify, analyze, evaluate, and document sufficient information to achieve the engagement objectives.', 1, 502, 'active'),
('c0000000-0000-0000-0000-11a000000000', '5.3', 'Communicating Engagement Results', 'Internal auditors must communicate the results of engagements in a timely, accurate, objective, clear, concise, and constructive manner.', 1, 503, 'active'),
('c0000000-0000-0000-0000-11a000000000', '5.4', 'Monitoring Engagement Outcomes', 'The chief audit executive must establish a follow-up process to monitor the disposition of results communicated to management and the board.', 1, 504, 'active'),
('c0000000-0000-0000-0000-11a000000000', '5.5', 'Communicating Acceptance of Risks', 'When the chief audit executive concludes that management has accepted a level of risk that may be unacceptable to the organization, the matter must be discussed with senior management and may need to be communicated to the board.', 1, 505, 'active'),
('c0000000-0000-0000-0000-11a000000000', '5.6', 'Using the Work of Other Providers', 'Internal auditors may use the work of other internal and external assurance and consulting service providers. The chief audit executive must evaluate the competency, objectivity, and due professional care of the providers.', 1, 506, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Topical Requirements (Standards 11.1–11.5)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-11a000000000', 'TR', 'Topical Requirements', 'Topical requirements provide additional guidance for specific subject matters that internal auditors may encounter during engagements.', 0, 600, 'active'),
('c0000000-0000-0000-0000-11a000000000', '11.1', 'Information Security', 'Requirements and considerations for internal audit engagements relating to information security governance, risk management, and controls.', 1, 601, 'active'),
('c0000000-0000-0000-0000-11a000000000', '11.2', 'Information Technology', 'Requirements and considerations for internal audit engagements relating to IT governance, general controls, application controls, and emerging technologies.', 1, 602, 'active'),
('c0000000-0000-0000-0000-11a000000000', '11.3', 'Business Continuity', 'Requirements and considerations for internal audit engagements relating to business continuity planning, disaster recovery, and organizational resilience.', 1, 603, 'active'),
('c0000000-0000-0000-0000-11a000000000', '11.4', 'Privacy', 'Requirements and considerations for internal audit engagements relating to data privacy, protection of personal information, and regulatory compliance.', 1, 604, 'active'),
('c0000000-0000-0000-0000-11a000000000', '11.5', 'Fraud', 'Requirements and considerations for internal audit engagements relating to fraud risk assessment, detection, investigation, and prevention.', 1, 605, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "iia_standards_2024" — generated from sql/catalog-i18n/iia_standards_2024.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('DOM-I', NULL, 'Domäne I – Zweck der Internen Revision', NULL, 'Die Interne Revision stärkt die Fähigkeit der Organisation, Werte zu schaffen, zu schützen und zu erhalten, indem sie Aufsichtsorgan und Geschäftsleitung unabhängige, risikoorientierte und objektive Prüfungs- und Beratungsleistungen sowie Erkenntnisse liefert.'),
  ('1.1', NULL, 'Mandat der Internen Revision', NULL, 'Das Mandat der Internen Revision ist in einer Geschäftsordnung formal festgelegt, vom Aufsichtsorgan genehmigt und in der Organisation bekannt gemacht.'),
  ('1.2', NULL, 'Ethik und Berufsauffassung – Bezug zum Zweck', NULL, 'Interne Revisoren handeln integer und professionell, soweit es den Zweck der Internen Revision betrifft.'),
  ('1.3', NULL, 'Befugnisse und Verantwortung der Internen Revision', NULL, 'Die Interne Revision verfügt über ausreichende Befugnisse und Verantwortlichkeiten, um ihr in der Geschäftsordnung festgelegtes Mandat zu erfüllen.'),
  ('DOM-II', NULL, 'Domäne II – Ethik und Berufsauffassung', NULL, 'Interne Revisoren verhalten sich ethisch und arbeiten mit berufsüblicher Sorgfalt, um Vertrauen und Glaubwürdigkeit zu sichern.'),
  ('2.1', NULL, 'Integrität', NULL, 'Interne Revisoren arbeiten ehrlich, gewissenhaft und verantwortungsvoll, damit ihrem Urteil vertraut werden kann.'),
  ('2.2', NULL, 'Objektivität', NULL, 'Interne Revisoren bewahren eine unvoreingenommene Grundhaltung und vermeiden Interessenkonflikte, die eine unparteiische Aufgabenerfüllung beeinträchtigen würden.'),
  ('2.3', NULL, 'Fachkompetenz', NULL, 'Interne Revisoren verfügen über das Wissen, die Fähigkeiten und Fertigkeiten, die sie für ihre individuellen und gemeinsamen Aufgaben benötigen, und setzen sie ein.'),
  ('2.4', NULL, 'Berufsübliche Sorgfalt', NULL, 'Interne Revisoren gehen mit der Sorgfalt und Sachkunde vor, die von einem umsichtigen und kompetenten Revisor bei vergleichbaren Aufträgen zu erwarten ist.'),
  ('2.5', NULL, 'Kontinuierliche berufliche Weiterbildung', NULL, 'Interne Revisoren bauen ihr Wissen, ihre Fähigkeiten und weiteren Kompetenzen durch fortlaufende berufliche Weiterbildung aus.'),
  ('DOM-III', NULL, 'Domäne III – Leitung und Überwachung der Internen Revision', NULL, 'Das Aufsichtsorgan begründet und schützt die Rolle der Internen Revision durch Überwachung, Sicherung der Unabhängigkeit und angemessene Ressourcen.'),
  ('3.1', NULL, 'Überwachung der Internen Revision durch das Aufsichtsorgan', NULL, 'Das Aufsichtsorgan überwacht die Interne Revision, damit sie wirksam arbeitet und ihr Mandat erfüllt.'),
  ('3.2', NULL, 'Unabhängigkeit der Internen Revision', NULL, 'Das Aufsichtsorgan sichert die Unabhängigkeit der Internen Revision und schützt sie vor Umständen, die eine unvoreingenommene Aufgabenerfüllung gefährden.'),
  ('3.3', NULL, 'Qualifizierte Leitung der Internen Revision', NULL, 'Die Leitung der Internen Revision ist für ihre Rolle geeignet und verfügt über die nötigen Kompetenzen, Erfahrung und beruflichen Zertifizierungen.'),
  ('3.4', NULL, 'Ressourcen der Internen Revision', NULL, 'Die Leitung der Internen Revision sorgt dafür, dass die Funktion über ausreichende und geeignete Ressourcen zur Erfüllung ihres Mandats verfügt.'),
  ('DOM-IV', NULL, 'Domäne IV – Management der Internen Revision', NULL, 'Die Leitung der Internen Revision führt die Funktion wirksam, sodass sie einen Mehrwert für die Organisation schafft.'),
  ('4.1', NULL, 'Strategische Revisionsplanung', NULL, 'Die Leitung der Internen Revision erstellt und pflegt einen strategischen Plan, der auf die Prioritäten und das Risikoprofil der Organisation abgestimmt ist.'),
  ('4.2', NULL, 'Risikoorientierter Prüfungsplan', NULL, 'Die Leitung der Internen Revision erstellt einen risikoorientierten Prüfungsplan, der die Prioritäten der Revision bestimmt und mit den Zielen der Organisation übereinstimmt.'),
  ('4.3', NULL, 'Ressourcenmanagement', NULL, 'Die Leitung der Internen Revision setzt die personellen, technischen und finanziellen Ressourcen der Funktion wirksam ein.'),
  ('4.4', NULL, 'Programm zur Qualitätssicherung und -verbesserung', NULL, 'Die Leitung der Internen Revision richtet ein Programm zur Qualitätssicherung und -verbesserung ein, das alle Bereiche der Funktion abdeckt, und hält es aktuell.'),
  ('4.5', NULL, 'Kommunikation mit Aufsichtsorgan und Geschäftsleitung', NULL, 'Die Leitung der Internen Revision informiert Aufsichtsorgan und Geschäftsleitung über Planungen, Ressourcenbedarf und Ergebnisse der Revision.'),
  ('DOM-V', NULL, 'Domäne V – Durchführung von Revisionsleistungen', NULL, 'Interne Revisoren planen und führen Prüfungs- und Beratungsaufträge wirksam durch und kommunizieren deren Ergebnisse.'),
  ('5.1', NULL, 'Auftragsplanung', NULL, 'Für jeden Auftrag wird ein dokumentierter Plan erstellt, damit die Auftragsziele erreicht werden.'),
  ('5.2', NULL, 'Durchführung der Auftragsarbeiten', NULL, 'Interne Revisoren ermitteln, analysieren, bewerten und dokumentieren ausreichende Informationen, um die Auftragsziele zu erreichen.'),
  ('5.3', NULL, 'Kommunikation der Auftragsergebnisse', NULL, 'Die Ergebnisse von Aufträgen werden zeitnah, zutreffend, objektiv, klar, prägnant und konstruktiv kommuniziert.'),
  ('5.4', NULL, 'Überwachung der Umsetzung von Auftragsergebnissen', NULL, 'Die Leitung der Internen Revision richtet ein Follow-up-Verfahren ein, um nachzuverfolgen, wie mit den an Geschäftsleitung und Aufsichtsorgan berichteten Ergebnissen umgegangen wird.'),
  ('5.5', NULL, 'Kommunikation der Risikoakzeptanz', NULL, 'Kommt die Leitung der Internen Revision zu dem Schluss, dass die Geschäftsleitung ein für die Organisation möglicherweise nicht tragbares Risiko akzeptiert hat, bespricht sie dies mit der Geschäftsleitung und bringt es gegebenenfalls vor das Aufsichtsorgan.'),
  ('5.6', NULL, 'Nutzung der Arbeit anderer Dienstleister', NULL, 'Interne Revisoren können auf Arbeiten anderer interner und externer Prüfungs- und Beratungsdienstleister zurückgreifen; die Leitung der Internen Revision beurteilt dabei deren Kompetenz, Objektivität und Sorgfalt.'),
  ('TR', NULL, 'Themenspezifische Anforderungen', NULL, 'Themenspezifische Anforderungen geben zusätzliche Hinweise zu bestimmten Prüfungsgebieten, mit denen Interne Revisoren bei ihren Aufträgen zu tun haben können.'),
  ('11.1', NULL, 'Informationssicherheit', NULL, 'Anforderungen und Hinweise für Revisionsaufträge zu Governance, Risikomanagement und Kontrollen der Informationssicherheit.'),
  ('11.2', NULL, 'Informationstechnologie', NULL, 'Anforderungen und Hinweise für Revisionsaufträge zu IT-Governance, generellen IT-Kontrollen, Anwendungskontrollen und neuen Technologien.'),
  ('11.3', NULL, 'Betriebliche Kontinuität (Business Continuity)', NULL, 'Anforderungen und Hinweise für Revisionsaufträge zu Notfallplanung, Wiederherstellung nach Katastrophen (Disaster Recovery) und organisatorischer Resilienz.'),
  ('11.4', NULL, 'Datenschutz', NULL, 'Anforderungen und Hinweise für Revisionsaufträge zum Datenschutz, zum Schutz personenbezogener Daten und zur Einhaltung regulatorischer Vorgaben.'),
  ('11.5', NULL, 'Betrug (Fraud)', NULL, 'Anforderungen und Hinweise für Revisionsaufträge zur Beurteilung von Betrugsrisiken sowie zur Aufdeckung, Untersuchung und Verhinderung von Betrug.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'iia_standards_2024'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
