-- ============================================================================
-- ARCTOS Seed: COSO Enterprise Risk Management Framework (2017)
-- Source: Committee of Sponsoring Organizations of the Treadway Commission
-- 5 Components → 20 Principles
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-c050e2300009',
  'COSO ERM Framework',
  'COSO Enterprise Risk Management — Integrating with Strategy and Performance (2017). 5 components with 20 principles.',
  'control', 'platform', 'coso_erm_2017', '2017', true, '{erm,ics}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "coso_erm_2017" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('coso_erm_2017', 'COSO-ERM-Rahmenwerk', 'COSO Enterprise Risk Management – Integration mit Strategie und Leistung (2017). 5 Komponenten mit 20 Grundsätzen.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Component 1: Governance & Culture (Principles 1–5)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-c050e2300009', 'COSO-GC', 'Governance & Culture', 'Governance sets the organizations tone, reinforcing the importance of and establishing oversight responsibilities for enterprise risk management. Culture pertains to ethical values, desired behaviors, and understanding of risk.', 0, 100, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-GC-01', 'Exercises Board Risk Oversight', 'The board of directors provides oversight of the strategy and carries out governance responsibilities to support management in achieving strategy and business objectives.', 1, 101, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-GC-02', 'Establishes Operating Structures', 'The organization establishes operating structures in the pursuit of strategy and business objectives.', 1, 102, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-GC-03', 'Defines Desired Culture', 'The organization defines the desired behaviors that characterize the entitys desired culture.', 1, 103, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-GC-04', 'Demonstrates Commitment to Core Values', 'The organization demonstrates a commitment to the entitys core values.', 1, 104, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-GC-05', 'Attracts, Develops, and Retains Capable Individuals', 'The organization is committed to building human capital in alignment with the strategy and business objectives.', 1, 105, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Component 2: Strategy & Objective-Setting (Principles 6–9)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-c050e2300009', 'COSO-SO', 'Strategy & Objective-Setting', 'Enterprise risk management is integrated into the organizations strategic plan. Business objectives are the basis for identifying, assessing, and responding to risk.', 0, 200, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-SO-06', 'Analyzes Business Context', 'The organization considers potential effects of business context on risk profile.', 1, 201, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-SO-07', 'Defines Risk Appetite', 'The organization defines risk appetite in the context of creating, preserving, and realizing value.', 1, 202, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-SO-08', 'Evaluates Alternative Strategies', 'The organization evaluates alternative strategies and the potential impact on the risk profile.', 1, 203, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-SO-09', 'Formulates Business Objectives', 'The organization considers risk while establishing business objectives at various levels that align and support the strategy.', 1, 204, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Component 3: Performance (Principles 10–14)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-c050e2300009', 'COSO-PF', 'Performance', 'Risks that may impact the achievement of strategy and business objectives need to be identified and assessed. Risks are prioritized by severity in the context of risk appetite.', 0, 300, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-PF-10', 'Identifies Risk', 'The organization identifies risk that impacts the performance of strategy and business objectives.', 1, 301, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-PF-11', 'Assesses Severity of Risk', 'The organization assesses the severity of risk.', 1, 302, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-PF-12', 'Prioritizes Risks', 'The organization prioritizes risks as a basis for selecting responses to risks.', 1, 303, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-PF-13', 'Implements Risk Responses', 'The organization identifies and selects risk responses.', 1, 304, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-PF-14', 'Develops Portfolio View', 'The organization develops and evaluates a portfolio view of risk.', 1, 305, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Component 4: Review & Revision (Principles 15–17)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-c050e2300009', 'COSO-RR', 'Review & Revision', 'By reviewing entity performance, an organization can consider how well the enterprise risk management components are functioning over time and in light of substantial changes.', 0, 400, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-RR-15', 'Assesses Substantial Change', 'The organization identifies and assesses changes that may substantially affect strategy and business objectives.', 1, 401, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-RR-16', 'Reviews Risk and Performance', 'The organization reviews entity performance and considers risk.', 1, 402, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-RR-17', 'Pursues Improvement in ERM', 'The organization pursues improvement of enterprise risk management.', 1, 403, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Component 5: Information, Communication & Reporting (Principles 18–20)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-c050e2300009', 'COSO-IC', 'Information, Communication & Reporting', 'Enterprise risk management requires a continual process of obtaining and sharing necessary information, from both internal and external sources, which flows up, down, and across the organization.', 0, 500, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-IC-18', 'Leverages Information and Technology', 'The organization leverages the entitys information and technology systems to support enterprise risk management.', 1, 501, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-IC-19', 'Communicates Risk Information', 'The organization uses communication channels to support enterprise risk management.', 1, 502, 'active'),
('c0000000-0000-0000-0000-c050e2300009', 'COSO-IC-20', 'Reports on Risk, Culture, and Performance', 'The organization reports on risk, culture, and performance at multiple levels and across the entity.', 1, 503, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "coso_erm_2017" — generated from sql/catalog-i18n/coso_erm_2017.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('COSO-GC', NULL, 'Governance und Kultur', NULL, 'Die Governance prägt die Grundhaltung der Organisation, unterstreicht die Bedeutung des Enterprise Risk Managements und legt Aufsichtsverantwortlichkeiten dafür fest. Die Kultur umfasst ethische Werte, erwünschtes Verhalten und das Risikoverständnis.'),
  ('COSO-GC-01', NULL, 'Risikoaufsicht durch das Aufsichtsorgan', NULL, 'Das Aufsichtsorgan überwacht die Strategie und nimmt seine Governance-Aufgaben wahr, um das Management bei der Erreichung von Strategie und Geschäftszielen zu unterstützen.'),
  ('COSO-GC-02', NULL, 'Festlegung von Organisationsstrukturen', NULL, 'Die Organisation schafft Betriebs- und Organisationsstrukturen, mit denen sie ihre Strategie und Geschäftsziele verfolgt.'),
  ('COSO-GC-03', NULL, 'Definition der angestrebten Kultur', NULL, 'Die Organisation beschreibt die Verhaltensweisen, die ihre angestrebte Unternehmenskultur kennzeichnen.'),
  ('COSO-GC-04', NULL, 'Bekenntnis zu Grundwerten', NULL, 'Die Organisation zeigt, dass sie sich ihren Grundwerten verpflichtet fühlt.'),
  ('COSO-GC-05', NULL, 'Gewinnung, Entwicklung und Bindung qualifizierter Mitarbeitender', NULL, 'Die Organisation baut Humankapital gezielt so auf, dass es zur Strategie und zu den Geschäftszielen passt.'),
  ('COSO-SO', NULL, 'Strategie und Zielsetzung', NULL, 'Enterprise Risk Management ist in die strategische Planung der Organisation eingebunden. Die Geschäftsziele bilden die Grundlage, um Risiken zu identifizieren, zu beurteilen und zu steuern.'),
  ('COSO-SO-06', NULL, 'Analyse des Geschäftsumfelds', NULL, 'Die Organisation berücksichtigt, wie sich das Geschäftsumfeld auf ihr Risikoprofil auswirken kann.'),
  ('COSO-SO-07', NULL, 'Festlegung der Risikobereitschaft', NULL, 'Die Organisation legt ihre Risikobereitschaft im Hinblick auf Wertschaffung, Werterhalt und Wertrealisierung fest.'),
  ('COSO-SO-08', NULL, 'Bewertung alternativer Strategien', NULL, 'Die Organisation bewertet Strategiealternativen und deren mögliche Auswirkungen auf das Risikoprofil.'),
  ('COSO-SO-09', NULL, 'Formulierung von Geschäftszielen', NULL, 'Die Organisation bezieht Risiken ein, wenn sie auf verschiedenen Ebenen Geschäftsziele festlegt, die auf die Strategie ausgerichtet sind und sie unterstützen.'),
  ('COSO-PF', NULL, 'Leistung', NULL, 'Risiken, die die Erreichung von Strategie und Geschäftszielen beeinträchtigen können, werden identifiziert und beurteilt und vor dem Hintergrund der Risikobereitschaft nach ihrer Schwere priorisiert.'),
  ('COSO-PF-10', NULL, 'Risikoidentifikation', NULL, 'Die Organisation erkennt Risiken, die sich auf die Umsetzung von Strategie und Geschäftszielen auswirken.'),
  ('COSO-PF-11', NULL, 'Beurteilung der Risikoschwere', NULL, 'Die Organisation beurteilt, wie schwerwiegend ihre Risiken sind.'),
  ('COSO-PF-12', NULL, 'Priorisierung von Risiken', NULL, 'Die Organisation priorisiert Risiken als Grundlage für die Auswahl von Risikobewältigungsmaßnahmen.'),
  ('COSO-PF-13', NULL, 'Umsetzung von Risikobewältigungsmaßnahmen', NULL, 'Die Organisation ermittelt Maßnahmen zur Risikobewältigung und wählt sie aus.'),
  ('COSO-PF-14', NULL, 'Entwicklung einer Portfoliosicht', NULL, 'Die Organisation erstellt eine Portfoliosicht auf ihre Risiken und wertet sie aus.'),
  ('COSO-RR', NULL, 'Überprüfung und Anpassung', NULL, 'Durch die Überprüfung der Unternehmensleistung kann eine Organisation beurteilen, wie gut die Komponenten des Enterprise Risk Managements im Zeitverlauf und bei wesentlichen Veränderungen funktionieren.'),
  ('COSO-RR-15', NULL, 'Beurteilung wesentlicher Veränderungen', NULL, 'Die Organisation erkennt und beurteilt Veränderungen, die Strategie und Geschäftsziele erheblich beeinflussen können.'),
  ('COSO-RR-16', NULL, 'Überprüfung von Risiko und Leistung', NULL, 'Die Organisation überprüft ihre Leistung unter Berücksichtigung der Risiken.'),
  ('COSO-RR-17', NULL, 'Verbesserung des Enterprise Risk Managements', NULL, 'Die Organisation entwickelt ihr Enterprise Risk Management kontinuierlich weiter.'),
  ('COSO-IC', NULL, 'Information, Kommunikation und Berichterstattung', NULL, 'Enterprise Risk Management erfordert einen fortlaufenden Prozess, in dem benötigte Informationen aus internen und externen Quellen beschafft und geteilt werden und nach oben, unten und quer durch die Organisation fließen.'),
  ('COSO-IC-18', NULL, 'Nutzung von Information und Technologie', NULL, 'Die Organisation setzt ihre Informations- und Technologiesysteme zur Unterstützung des Enterprise Risk Managements ein.'),
  ('COSO-IC-19', NULL, 'Kommunikation von Risikoinformationen', NULL, 'Die Organisation nutzt Kommunikationskanäle, um das Enterprise Risk Management zu unterstützen.'),
  ('COSO-IC-20', NULL, 'Berichterstattung über Risiko, Kultur und Leistung', NULL, 'Die Organisation berichtet auf mehreren Ebenen und organisationsweit über Risiken, Kultur und Leistung.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'coso_erm_2017'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
