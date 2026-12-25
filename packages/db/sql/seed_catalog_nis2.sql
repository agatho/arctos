-- ============================================================================
-- ARCTOS Seed: EU NIS2 Directive (2022/2555) Control Catalog
-- Source: Directive (EU) 2022/2555 — Network and Information Security
-- Art. 20 Governance, Art. 21 Cybersecurity risk-management measures,
-- Art. 23 Reporting obligations, Annex I/II Entity classification
-- ~45 entries across 3 levels (Area → Measure → Detailed Requirement)
-- ============================================================================

-- Create catalog container
INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-415200000002',
  'EU NIS2 Directive (2022/2555)',
  'Directive on measures for a high common level of cybersecurity across the Union. Covers governance, risk management, incident handling, business continuity, supply chain security, and reporting obligations for essential and important entities.',
  'control', 'platform', 'eu_nis2', '2022/2555', true, '{isms,bcms,erm}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "eu_nis2" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('eu_nis2', 'NIS-2-Richtlinie (EU) 2022/2555', 'Richtlinie über Maßnahmen für ein hohes gemeinsames Cybersicherheitsniveau in der Union. Umfasst Governance, Risikomanagement, Bewältigung von Sicherheitsvorfällen, Aufrechterhaltung des Betriebs, Sicherheit der Lieferkette und Meldepflichten für wesentliche und wichtige Einrichtungen.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Area 1: Governance (Art. 20)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-415200000002', 'NIS2-GOV', 'Governance', 'Management body accountability and cybersecurity governance requirements (Article 20)', 0, 100, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.20.1', 'Management body approval and oversight', 'Member States shall ensure that the management bodies of essential and important entities approve the cybersecurity risk-management measures taken by those entities and oversee their implementation.', 1, 110, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.20.1-LIA', 'Management body liability', 'Members of the management bodies can be held liable for infringements of Article 21 requirements in accordance with national law.', 2, 111, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.20.2', 'Cybersecurity training for management', 'Member States shall ensure that the members of the management bodies are required to follow training and shall encourage essential and important entities to offer similar training to their employees on a regular basis.', 1, 120, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Area 2: Cybersecurity Risk-Management Measures (Art. 21)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-415200000002', 'NIS2-RMM', 'Cybersecurity Risk-Management Measures', 'Technical, operational and organisational measures to manage risks posed to the security of network and information systems (Article 21)', 0, 200, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.1', 'Appropriate and proportionate measures', 'Essential and important entities shall take appropriate and proportionate technical, operational and organisational measures to manage the risks posed to the security of network and information systems used for their operations or services, and to prevent or minimise the impact of incidents.', 1, 210, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.1-AHR', 'All-hazards approach', 'Measures shall be based on an all-hazards approach that aims to protect network and information systems and the physical environment of those systems from incidents.', 2, 211, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2a', 'Risk analysis and information system security policies', 'Entities shall implement policies on risk analysis and information system security as part of their cybersecurity risk-management measures.', 1, 220, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2a-RA', 'Risk assessment methodology', 'Establish and maintain a documented risk assessment methodology that identifies threats, vulnerabilities and impacts to network and information systems.', 2, 221, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2a-ISP', 'Information security policies', 'Develop, maintain and communicate information security policies addressing the security of network and information systems, including topic-specific policies.', 2, 222, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2b', 'Incident handling', 'Entities shall implement incident handling procedures and capabilities as part of their cybersecurity risk-management measures.', 1, 230, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2b-DET', 'Incident detection and monitoring', 'Implement mechanisms for detecting, monitoring and logging security events to enable timely identification of incidents.', 2, 231, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2b-RSP', 'Incident response procedures', 'Establish documented procedures for incident response including roles and responsibilities, communication plans, escalation procedures and post-incident review.', 2, 232, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2c', 'Business continuity and crisis management', 'Entities shall implement business continuity measures including backup management, disaster recovery and crisis management as part of their cybersecurity risk-management measures.', 1, 240, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2c-BCP', 'Business continuity planning', 'Develop and maintain business continuity plans that address the continuity of critical functions and services in the event of a cyber incident.', 2, 241, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2c-BAK', 'Backup management', 'Implement and regularly test backup strategies to ensure data and system availability can be restored in a timely manner after an incident.', 2, 242, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2c-DR', 'Disaster recovery', 'Establish and test disaster recovery procedures to restore network and information systems to normal operations after a disruptive incident.', 2, 243, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2c-CRM', 'Crisis management', 'Establish crisis management structures and procedures for coordinating response to severe cybersecurity incidents.', 2, 244, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-415200000002', 'Art.21.2d', 'Supply chain security', 'Entities shall address supply chain security including security-related aspects concerning the relationships between each entity and its direct suppliers or service providers.', 1, 250, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2d-SUP', 'Supplier security assessment', 'Assess the cybersecurity practices and vulnerabilities of direct suppliers and service providers, taking into account the overall quality and resilience of products and services.', 2, 251, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2d-CON', 'Contractual security requirements', 'Include appropriate cybersecurity requirements in contractual arrangements with direct suppliers and service providers.', 2, 252, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2e', 'Security in network and IS acquisition, development and maintenance', 'Entities shall address security in network and information systems acquisition, development and maintenance, including vulnerability handling and disclosure.', 1, 260, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2e-SDL', 'Secure development lifecycle', 'Implement security considerations throughout the acquisition, development and maintenance lifecycle of network and information systems.', 2, 261, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2e-VUL', 'Vulnerability handling and disclosure', 'Establish processes for identifying, tracking and remediating vulnerabilities in network and information systems, including coordinated vulnerability disclosure.', 2, 262, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2f', 'Policies and procedures for assessing effectiveness', 'Entities shall implement policies and procedures to assess the effectiveness of cybersecurity risk-management measures.', 1, 270, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2f-AUD', 'Security audits and testing', 'Conduct regular security audits, penetration tests and vulnerability assessments to evaluate the effectiveness of implemented measures.', 2, 271, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2f-KPI', 'Security metrics and reporting', 'Define and monitor key performance indicators and metrics to measure and report on the effectiveness of cybersecurity measures to management.', 2, 272, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2g', 'Basic cyber hygiene practices and cybersecurity training', 'Entities shall implement basic cyber hygiene practices and provide cybersecurity training to all personnel.', 1, 280, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2g-HYG', 'Cyber hygiene practices', 'Implement basic cyber hygiene practices including patch management, password policies, principle of least privilege, network segmentation and secure configurations.', 2, 281, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2g-TRN', 'Cybersecurity awareness training', 'Provide regular cybersecurity awareness training to all employees, including role-specific training for personnel with elevated access or responsibilities.', 2, 282, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2h', 'Policies and procedures on cryptography and encryption', 'Entities shall implement policies and procedures regarding the use of cryptography and, where appropriate, encryption.', 1, 290, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2h-CRY', 'Cryptographic controls', 'Define and implement cryptographic policies covering key management, algorithm selection, encryption of data at rest and in transit, and certificate management.', 2, 291, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2i', 'Human resources security, access control and asset management', 'Entities shall implement human resources security measures, access control policies and asset management processes.', 1, 300, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2i-HR', 'Human resources security', 'Implement security screening, onboarding/offboarding procedures and ongoing personnel security measures for employees with access to network and information systems.', 2, 301, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2i-AC', 'Access control policies', 'Implement access control policies based on the principle of least privilege, including role-based access, privileged access management and regular access reviews.', 2, 302, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2i-AM', 'Asset management', 'Maintain an inventory of information assets and network and information systems, classify assets by criticality and ensure appropriate protection throughout the asset lifecycle.', 2, 303, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2j', 'Multi-factor authentication, secured communications and emergency communications', 'Entities shall use multi-factor authentication or continuous authentication solutions, secured voice, video and text communications, and secured emergency communication systems where appropriate.', 1, 310, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2j-MFA', 'Multi-factor authentication', 'Implement multi-factor authentication or continuous authentication solutions for access to network and information systems, in particular for administrative and privileged accounts.', 2, 311, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2j-SEC', 'Secured communications', 'Use secured voice, video and text communications within the entity, including end-to-end encryption where appropriate.', 2, 312, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.21.2j-EMR', 'Secured emergency communications', 'Establish and maintain secured emergency communication systems to ensure communication capability during crisis situations.', 2, 313, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Area 3: Incident Reporting Obligations (Art. 23)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-415200000002', 'NIS2-RPT', 'Reporting Obligations', 'Incident notification and reporting requirements for essential and important entities (Article 23)', 0, 400, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.23.1', 'Significant incident notification', 'Each essential or important entity shall notify its CSIRT or competent authority without undue delay of any significant incident that has a significant impact on the provision of their services.', 1, 410, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.23.4a', 'Early warning (24 hours)', 'An early warning shall be submitted without undue delay and in any event within 24 hours of the entity becoming aware of the significant incident, indicating whether the incident is suspected of being caused by unlawful or malicious acts or could have a cross-border impact.', 2, 411, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.23.4b', 'Incident notification (72 hours)', 'An incident notification shall be submitted without undue delay and in any event within 72 hours of becoming aware of the significant incident, updating the early warning and providing an initial assessment of severity, impact and indicators of compromise.', 2, 412, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.23.4d', 'Final report (1 month)', 'A final report shall be submitted not later than one month after the incident notification, including a detailed description, the type of threat or root cause, mitigation measures applied, and the cross-border impact if applicable.', 2, 413, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Area 4: Entity Classification (Annex I / Annex II)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-415200000002', 'NIS2-ENT', 'Entity Classification', 'Classification of essential and important entities under Annex I (high criticality) and Annex II (other critical) sectors', 0, 500, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Annex-I', 'Sectors of high criticality', 'Essential entities in sectors of high criticality: energy, transport, banking, financial market infrastructure, health, drinking water, waste water, digital infrastructure, ICT service management (B2B), public administration, and space.', 1, 510, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Annex-II', 'Other critical sectors', 'Important entities in other critical sectors: postal and courier services, waste management, manufacture/production/distribution of chemicals, food production/processing/distribution, manufacturing (medical devices, computer/electronic/optical products, electrical equipment, machinery, motor vehicles, other transport equipment), digital providers (online marketplaces, search engines, social networking), and research.', 1, 520, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.3.1', 'Essential entities', 'Essential entities are large entities in Annex I sectors, qualified trust service providers, DNS service providers, TLD name registries, entities identified by Member States, and critical entities under Directive (EU) 2022/2557.', 2, 511, 'active'),
('c0000000-0000-0000-0000-415200000002', 'Art.3.2', 'Important entities', 'Important entities are medium-sized or larger entities in Annex I or II sectors that are not classified as essential entities.', 2, 521, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Summary: ~45 entries (4 areas + ~15 measures + ~26 detailed requirements)
-- ============================================================================

-- >>> [OP-492] translations for "eu_nis2" — generated from sql/catalog-i18n/eu_nis2.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('NIS2-GOV', NULL, 'Governance', NULL, 'Anforderungen an die Verantwortlichkeit der Leitungsorgane und an die Cybersicherheits-Governance (Artikel 20).'),
  ('Art.20.1', NULL, 'Billigung und Überwachung durch die Leitungsorgane', NULL, 'Die Mitgliedstaaten stellen sicher, dass die Leitungsorgane wesentlicher und wichtiger Einrichtungen die von diesen Einrichtungen ergriffenen Risikomanagementmaßnahmen im Bereich der Cybersicherheit billigen und deren Umsetzung überwachen.'),
  ('Art.20.1-LIA', NULL, 'Haftung der Leitungsorgane', NULL, 'Mitglieder der Leitungsorgane können nach nationalem Recht für Verstöße gegen die Anforderungen des Artikels 21 haftbar gemacht werden.'),
  ('Art.20.2', NULL, 'Cybersicherheitsschulungen für die Leitung', NULL, 'Die Mitgliedstaaten stellen sicher, dass die Mitglieder der Leitungsorgane an Schulungen teilnehmen müssen, und halten wesentliche und wichtige Einrichtungen dazu an, ihren Beschäftigten regelmäßig entsprechende Schulungen anzubieten.'),
  ('NIS2-RMM', NULL, 'Risikomanagementmaßnahmen im Bereich der Cybersicherheit', NULL, 'Technische, operative und organisatorische Maßnahmen zur Beherrschung der Risiken für die Sicherheit der Netz- und Informationssysteme (Artikel 21).'),
  ('Art.21.1', NULL, 'Geeignete und verhältnismäßige Maßnahmen', NULL, 'Wesentliche und wichtige Einrichtungen ergreifen geeignete und verhältnismäßige technische, operative und organisatorische Maßnahmen, um die Risiken für die Sicherheit der Netz- und Informationssysteme, die sie für ihren Betrieb oder die Erbringung ihrer Dienste nutzen, zu beherrschen und die Auswirkungen von Sicherheitsvorfällen zu verhindern oder möglichst gering zu halten.'),
  ('Art.21.1-AHR', NULL, 'Gefahrenübergreifender Ansatz', NULL, 'Die Maßnahmen beruhen auf einem gefahrenübergreifenden Ansatz, der darauf abzielt, die Netz- und Informationssysteme und deren physische Umwelt vor Sicherheitsvorfällen zu schützen.'),
  ('Art.21.2a', NULL, 'Konzepte für Risikoanalyse und Sicherheit der Informationssysteme', NULL, 'Die Einrichtungen setzen im Rahmen ihrer Risikomanagementmaßnahmen im Bereich der Cybersicherheit Konzepte für die Risikoanalyse und die Sicherheit der Informationssysteme um.'),
  ('Art.21.2a-RA', NULL, 'Methodik der Risikobeurteilung', NULL, 'Eine dokumentierte Methodik zur Risikobeurteilung wird festgelegt und gepflegt, die Bedrohungen, Schwachstellen und Auswirkungen auf Netz- und Informationssysteme ermittelt.'),
  ('Art.21.2a-ISP', NULL, 'Leitlinien zur Informationssicherheit', NULL, 'Leitlinien zur Informationssicherheit für die Sicherheit der Netz- und Informationssysteme, einschließlich themenspezifischer Richtlinien, werden erstellt, gepflegt und bekannt gemacht.'),
  ('Art.21.2b', NULL, 'Bewältigung von Sicherheitsvorfällen', NULL, 'Die Einrichtungen setzen im Rahmen ihrer Risikomanagementmaßnahmen im Bereich der Cybersicherheit Verfahren und Fähigkeiten zur Bewältigung von Sicherheitsvorfällen um.'),
  ('Art.21.2b-DET', NULL, 'Erkennung und Überwachung von Sicherheitsvorfällen', NULL, 'Mechanismen zur Erkennung, Überwachung und Protokollierung von Sicherheitsereignissen werden eingerichtet, damit Sicherheitsvorfälle rechtzeitig erkannt werden.'),
  ('Art.21.2b-RSP', NULL, 'Verfahren zur Reaktion auf Sicherheitsvorfälle', NULL, 'Dokumentierte Verfahren zur Reaktion auf Sicherheitsvorfälle werden festgelegt, einschließlich Rollen und Verantwortlichkeiten, Kommunikationsplänen, Eskalationsverfahren und Nachbereitung von Vorfällen.'),
  ('Art.21.2c', NULL, 'Aufrechterhaltung des Betriebs und Krisenmanagement', NULL, 'Die Einrichtungen setzen im Rahmen ihrer Risikomanagementmaßnahmen im Bereich der Cybersicherheit Maßnahmen zur Aufrechterhaltung des Betriebs um, darunter Backup-Management, Wiederherstellung nach einem Notfall und Krisenmanagement.'),
  ('Art.21.2c-BCP', NULL, 'Notfallplanung (Business Continuity)', NULL, 'Notfallpläne werden erstellt und gepflegt, die die Fortführung kritischer Funktionen und Dienste im Falle eines Cybersicherheitsvorfalls sicherstellen.'),
  ('Art.21.2c-BAK', NULL, 'Backup-Management', NULL, 'Backup-Strategien werden umgesetzt und regelmäßig getestet, damit die Verfügbarkeit von Daten und Systemen nach einem Sicherheitsvorfall rechtzeitig wiederhergestellt werden kann.'),
  ('Art.21.2c-DR', NULL, 'Wiederherstellung nach einem Notfall (Disaster Recovery)', NULL, 'Verfahren zur Wiederherstellung nach einem Notfall werden festgelegt und getestet, um Netz- und Informationssysteme nach einem störenden Sicherheitsvorfall wieder in den Normalbetrieb zu überführen.'),
  ('Art.21.2c-CRM', NULL, 'Krisenmanagement', NULL, 'Strukturen und Verfahren des Krisenmanagements werden eingerichtet, um die Reaktion auf schwerwiegende Cybersicherheitsvorfälle zu koordinieren.'),
  ('Art.21.2d', NULL, 'Sicherheit der Lieferkette', NULL, 'Die Einrichtungen berücksichtigen die Sicherheit der Lieferkette einschließlich sicherheitsbezogener Aspekte der Beziehungen zwischen der jeweiligen Einrichtung und ihren unmittelbaren Anbietern oder Diensteanbietern.'),
  ('Art.21.2d-SUP', NULL, 'Sicherheitsbewertung von Lieferanten', NULL, 'Die Cybersicherheitspraktiken und Schwachstellen unmittelbarer Anbieter und Diensteanbieter werden bewertet, wobei die Gesamtqualität und Resilienz ihrer Produkte und Dienste berücksichtigt werden.'),
  ('Art.21.2d-CON', NULL, 'Vertragliche Sicherheitsanforderungen', NULL, 'In die vertraglichen Vereinbarungen mit unmittelbaren Anbietern und Diensteanbietern werden angemessene Cybersicherheitsanforderungen aufgenommen.'),
  ('Art.21.2e', NULL, 'Sicherheit bei Erwerb, Entwicklung und Wartung von Netz- und Informationssystemen', NULL, 'Die Einrichtungen berücksichtigen die Sicherheit bei Erwerb, Entwicklung und Wartung von Netz- und Informationssystemen, einschließlich Management und Offenlegung von Schwachstellen.'),
  ('Art.21.2e-SDL', NULL, 'Sicherer Entwicklungslebenszyklus', NULL, 'Sicherheitsaspekte werden im gesamten Lebenszyklus von Erwerb, Entwicklung und Wartung der Netz- und Informationssysteme berücksichtigt.'),
  ('Art.21.2e-VUL', NULL, 'Management und Offenlegung von Schwachstellen', NULL, 'Prozesse zur Ermittlung, Nachverfolgung und Behebung von Schwachstellen in Netz- und Informationssystemen werden eingerichtet, einschließlich einer koordinierten Offenlegung von Schwachstellen.'),
  ('Art.21.2f', NULL, 'Konzepte und Verfahren zur Bewertung der Wirksamkeit', NULL, 'Die Einrichtungen setzen Konzepte und Verfahren zur Bewertung der Wirksamkeit ihrer Risikomanagementmaßnahmen im Bereich der Cybersicherheit um.'),
  ('Art.21.2f-AUD', NULL, 'Sicherheitsaudits und -tests', NULL, 'Regelmäßige Sicherheitsaudits, Penetrationstests und Schwachstellenbewertungen werden durchgeführt, um die Wirksamkeit der umgesetzten Maßnahmen zu beurteilen.'),
  ('Art.21.2f-KPI', NULL, 'Sicherheitskennzahlen und Berichterstattung', NULL, 'Leistungskennzahlen (KPIs) und Metriken werden festgelegt und überwacht, um die Wirksamkeit der Cybersicherheitsmaßnahmen zu messen und der Leitung darüber zu berichten.'),
  ('Art.21.2g', NULL, 'Grundlegende Verfahren der Cyberhygiene und Cybersicherheitsschulungen', NULL, 'Die Einrichtungen setzen grundlegende Verfahren der Cyberhygiene um und bieten allen Beschäftigten Schulungen zur Cybersicherheit an.'),
  ('Art.21.2g-HYG', NULL, 'Verfahren der Cyberhygiene', NULL, 'Grundlegende Verfahren der Cyberhygiene werden umgesetzt, darunter Patch-Management, Passwortrichtlinien, das Prinzip der minimalen Rechte, Netzsegmentierung und sichere Konfigurationen.'),
  ('Art.21.2g-TRN', NULL, 'Sensibilisierungsschulungen zur Cybersicherheit', NULL, 'Alle Beschäftigten erhalten regelmäßig Sensibilisierungsschulungen zur Cybersicherheit, Personal mit erweiterten Zugriffsrechten oder Verantwortlichkeiten zusätzlich rollenspezifische Schulungen.'),
  ('Art.21.2h', NULL, 'Konzepte und Verfahren für Kryptografie und Verschlüsselung', NULL, 'Die Einrichtungen setzen Konzepte und Verfahren für den Einsatz von Kryptografie und gegebenenfalls Verschlüsselung um.'),
  ('Art.21.2h-CRY', NULL, 'Kryptografische Maßnahmen', NULL, 'Kryptografierichtlinien werden festgelegt und umgesetzt, die Schlüsselverwaltung, Algorithmenauswahl, Verschlüsselung gespeicherter und übertragener Daten sowie Zertifikatsmanagement abdecken.'),
  ('Art.21.2i', NULL, 'Sicherheit des Personals, Zugriffskontrolle und Management von Anlagen', NULL, 'Die Einrichtungen setzen Maßnahmen zur Personalsicherheit, Konzepte für die Zugriffskontrolle und Prozesse für das Management von Anlagen (Assets) um.'),
  ('Art.21.2i-HR', NULL, 'Personalsicherheit', NULL, 'Sicherheitsüberprüfungen, Verfahren für Eintritt und Austritt sowie laufende personelle Sicherheitsmaßnahmen werden für Beschäftigte mit Zugang zu Netz- und Informationssystemen umgesetzt.'),
  ('Art.21.2i-AC', NULL, 'Richtlinien zur Zugriffskontrolle', NULL, 'Richtlinien zur Zugriffskontrolle nach dem Prinzip der minimalen Rechte werden umgesetzt, einschließlich rollenbasierter Zugriffe, Verwaltung privilegierter Zugänge und regelmäßiger Überprüfung der Berechtigungen.'),
  ('Art.21.2i-AM', NULL, 'Asset-Management', NULL, 'Ein Inventar der Informationswerte sowie der Netz- und Informationssysteme wird geführt, die Werte werden nach Kritikalität klassifiziert und während ihres gesamten Lebenszyklus angemessen geschützt.'),
  ('Art.21.2j', NULL, 'Multi-Faktor-Authentifizierung, gesicherte Kommunikation und Notfallkommunikation', NULL, 'Die Einrichtungen verwenden, soweit angemessen, Lösungen zur Multi-Faktor-Authentifizierung oder kontinuierlichen Authentifizierung, gesicherte Sprach-, Video- und Textkommunikation sowie gesicherte Notfallkommunikationssysteme.'),
  ('Art.21.2j-MFA', NULL, 'Multi-Faktor-Authentifizierung', NULL, 'Für den Zugang zu Netz- und Informationssystemen, insbesondere für administrative und privilegierte Konten, werden Lösungen zur Multi-Faktor-Authentifizierung oder kontinuierlichen Authentifizierung eingesetzt.'),
  ('Art.21.2j-SEC', NULL, 'Gesicherte Kommunikation', NULL, 'Innerhalb der Einrichtung wird gesicherte Sprach-, Video- und Textkommunikation genutzt, gegebenenfalls mit Ende-zu-Ende-Verschlüsselung.'),
  ('Art.21.2j-EMR', NULL, 'Gesicherte Notfallkommunikation', NULL, 'Gesicherte Notfallkommunikationssysteme werden eingerichtet und betrieben, damit die Kommunikationsfähigkeit in Krisensituationen erhalten bleibt.'),
  ('NIS2-RPT', NULL, 'Berichtspflichten', NULL, 'Melde- und Berichtspflichten für Sicherheitsvorfälle wesentlicher und wichtiger Einrichtungen (Artikel 23).'),
  ('Art.23.1', NULL, 'Meldung erheblicher Sicherheitsvorfälle', NULL, 'Jede wesentliche oder wichtige Einrichtung meldet ihrem CSIRT oder ihrer zuständigen Behörde unverzüglich jeden erheblichen Sicherheitsvorfall, der erhebliche Auswirkungen auf die Erbringung ihrer Dienste hat.'),
  ('Art.23.4a', NULL, 'Frühwarnung (24 Stunden)', NULL, 'Unverzüglich, in jedem Fall aber innerhalb von 24 Stunden nach Kenntniserlangung von dem erheblichen Sicherheitsvorfall, ist eine Frühwarnung zu übermitteln, aus der hervorgeht, ob der Verdacht besteht, dass der Vorfall auf rechtswidrige oder böswillige Handlungen zurückzuführen ist oder grenzüberschreitende Auswirkungen haben könnte.'),
  ('Art.23.4b', NULL, 'Meldung über den Sicherheitsvorfall (72 Stunden)', NULL, 'Unverzüglich, in jedem Fall aber innerhalb von 72 Stunden nach Kenntniserlangung von dem erheblichen Sicherheitsvorfall, ist eine Meldung zu übermitteln, die die Frühwarnung aktualisiert und eine erste Bewertung von Schweregrad, Auswirkungen und Kompromittierungsindikatoren enthält.'),
  ('Art.23.4d', NULL, 'Abschlussbericht (1 Monat)', NULL, 'Spätestens einen Monat nach der Meldung des Sicherheitsvorfalls ist ein Abschlussbericht vorzulegen, der eine ausführliche Beschreibung, die Art der Bedrohung oder die zugrunde liegende Ursache, die getroffenen Abhilfemaßnahmen und gegebenenfalls die grenzüberschreitenden Auswirkungen enthält.'),
  ('NIS2-ENT', NULL, 'Einstufung der Einrichtungen', NULL, 'Einstufung wesentlicher und wichtiger Einrichtungen nach den Sektoren in Anhang I (hohe Kritikalität) und Anhang II (sonstige kritische Sektoren).'),
  ('Annex-I', NULL, 'Sektoren mit hoher Kritikalität', NULL, 'Wesentliche Einrichtungen in Sektoren mit hoher Kritikalität: Energie, Verkehr, Bankwesen, Finanzmarktinfrastrukturen, Gesundheitswesen, Trinkwasser, Abwasser, digitale Infrastruktur, Verwaltung von IKT-Diensten (B2B), öffentliche Verwaltung und Weltraum.'),
  ('Art.3.1', NULL, 'Wesentliche Einrichtungen', NULL, 'Wesentliche Einrichtungen sind große Einrichtungen in den Sektoren des Anhangs I, qualifizierte Vertrauensdiensteanbieter, DNS-Diensteanbieter, TLD-Namenregister, von den Mitgliedstaaten bestimmte Einrichtungen sowie kritische Einrichtungen im Sinne der Richtlinie (EU) 2022/2557.'),
  ('Annex-II', NULL, 'Sonstige kritische Sektoren', NULL, 'Wichtige Einrichtungen in sonstigen kritischen Sektoren: Post- und Kurierdienste, Abfallbewirtschaftung, Herstellung, Produktion und Vertrieb von Chemikalien, Produktion, Verarbeitung und Vertrieb von Lebensmitteln, verarbeitendes Gewerbe (Medizinprodukte, Datenverarbeitungsgeräte, elektronische und optische Erzeugnisse, elektrische Ausrüstungen, Maschinenbau, Kraftwagen, sonstiger Fahrzeugbau), Anbieter digitaler Dienste (Online-Marktplätze, Online-Suchmaschinen, Plattformen für Dienste sozialer Netzwerke) sowie Forschung.'),
  ('Art.3.2', NULL, 'Wichtige Einrichtungen', NULL, 'Wichtige Einrichtungen sind mittlere oder größere Einrichtungen in den Sektoren der Anhänge I oder II, die nicht als wesentliche Einrichtungen eingestuft sind.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'eu_nis2'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
