-- ============================================================================
-- ARCTOS Seed: EU DORA (Regulation 2022/2554)
-- Source: Regulation (EU) 2022/2554 — Digital Operational Resilience Act
-- 5 Pillars: ICT Risk Management, Incident Management, Resilience Testing,
--            Third-Party Risk, Information Sharing (~55 entries)
-- ============================================================================

-- Create catalog container
INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-d02a00000004',
  'EU DORA',
  'Regulation (EU) 2022/2554 — Digital Operational Resilience Act. Harmonised requirements for ICT risk management, incident reporting, resilience testing, third-party risk management and information sharing for financial entities.',
  'control', 'platform', 'eu_dora', '2022/2554', true, '{isms,bcms,tprm}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "eu_dora" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('eu_dora', 'EU-DORA-Verordnung (2022/2554)', 'Verordnung (EU) 2022/2554 über die digitale operationale Resilienz im Finanzsektor. Harmonisierte Anforderungen an das IKT-Risikomanagement, die Meldung von Vorfällen, das Testen der Resilienz, das Management des IKT-Drittparteienrisikos und den Informationsaustausch für Finanzunternehmen.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Chapter I: General Provisions (Art. 1-4)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-d02a00000004', 'DORA-I', 'General Provisions', 'Chapter I — Subject matter, scope, definitions and principle of proportionality (Art. 1-4)', 0, 100, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-I.1', 'Subject matter (Art. 1)', 'Lays down uniform requirements for the security of network and information systems supporting business processes of financial entities, including ICT risk management, incident reporting, resilience testing and third-party risk management.', 1, 101, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-I.2', 'Scope (Art. 2)', 'Applies to credit institutions, payment institutions, investment firms, insurance undertakings, crypto-asset service providers, central securities depositories, trade repositories, and other financial entities.', 1, 102, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-I.3', 'Definitions (Art. 3)', 'Definitions including digital operational resilience, ICT risk, ICT system, network and information system, ICT third-party service provider, ICT-related incident, and critical or important function.', 1, 103, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-I.4', 'Principle of proportionality (Art. 4)', 'Financial entities shall implement ICT risk management frameworks proportionate to their size, nature, scale and complexity of services, activities and operations, and their overall risk profile.', 1, 104, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter II: ICT Risk Management (Art. 5-16)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II', 'ICT Risk Management', 'Chapter II — ICT risk management framework, governance, identification, protection, detection, response and recovery (Art. 5-16)', 0, 200, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.5', 'Governance and organisation (Art. 5)', 'The management body shall define, approve, oversee and be responsible for the ICT risk management framework, set roles and responsibilities, define risk tolerance, and approve the ICT business continuity policy.', 1, 201, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.5a', 'ICT risk management training (Art. 5(4))', 'Members of the management body shall maintain sufficient knowledge and skills to understand and assess ICT risk, including by following specific training on a regular basis.', 2, 202, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.6', 'ICT risk management framework (Art. 6)', 'Financial entities shall have a sound, comprehensive and well-documented ICT risk management framework, including strategies, policies, procedures, protocols and tools. Annual review and audit required.', 1, 210, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.6a', 'ICT risk management function (Art. 6(4))', 'Responsibility for managing and overseeing ICT risk shall be assigned to a control function with sufficient independence. The three lines of defence model, or equivalent, applies.', 2, 211, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.7', 'ICT systems, protocols and tools (Art. 7)', 'Financial entities shall use and maintain updated ICT systems, protocols and tools appropriate to the magnitude of operations and adequate to support critical and important functions.', 1, 220, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.8', 'Identification (Art. 8)', 'Financial entities shall identify, classify and document all ICT-supported business functions, assets and resources, including those provided by third-party providers, and perform risk assessments at least annually.', 1, 230, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.8a', 'ICT asset inventory (Art. 8(1))', 'Financial entities shall identify and document all ICT assets, classify them by criticality, and map configuration dependencies including with ICT third-party service providers.', 2, 231, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.9', 'Protection and prevention (Art. 9)', 'Financial entities shall have ICT security policies, procedures, protocols and tools to ensure resilience, continuity and availability of ICT systems, including network segmentation and strong authentication.', 1, 240, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.9a', 'Access management and authentication (Art. 9(4))', 'Financial entities shall implement strong authentication mechanisms based on relevant standards, dedicated control systems, and protection measures for cryptographic keys.', 2, 241, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.10', 'Detection (Art. 10)', 'Financial entities shall have mechanisms to promptly detect anomalous activities, ICT network performance issues and ICT-related incidents, with multiple layers of control and defined alert thresholds.', 1, 250, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.11', 'Response and recovery (Art. 11)', 'Financial entities shall put in place a comprehensive ICT business continuity policy with response and recovery plans covering scenarios of severe disruption, defining RTO and RPO for each critical function.', 1, 260, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.12', 'Backup policies and procedures (Art. 12)', 'Financial entities shall maintain and periodically test backup and restoration policies. Restoration shall not jeopardise security, integrity of systems or confidentiality of data.', 1, 265, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.13', 'Learning and evolving (Art. 13)', 'Financial entities shall gather information on vulnerabilities, cyber threats and incidents, analyse their impact and derive lessons learned. Post-incident reviews shall be conducted after major disruptions.', 1, 270, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.14', 'Communication (Art. 14)', 'Financial entities shall have communication plans for responsible disclosure of ICT-related incidents or major vulnerabilities to clients, counterparts, the public and relevant authorities.', 1, 280, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-II.16', 'Simplified ICT risk management framework (Art. 16)', 'Certain small and non-interconnected entities may apply a simplified ICT risk management framework, maintaining a proportionate but sound and documented approach.', 1, 290, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter III: ICT-Related Incident Management (Art. 17-23)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-d02a00000004', 'DORA-III', 'ICT-Related Incident Management', 'Chapter III — ICT-related incident classification, management, reporting and notification (Art. 17-23)', 0, 300, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-III.17', 'Incident management process (Art. 17)', 'Financial entities shall define, establish and implement an ICT-related incident management process to detect, manage and notify incidents, including early warning indicators, categorisation and role allocation.', 1, 301, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-III.18', 'Classification of ICT-related incidents (Art. 18)', 'Financial entities shall classify incidents based on number of clients affected, duration, geographical spread, data losses, criticality of services affected, and economic impact.', 1, 310, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-III.19', 'Reporting of major incidents (Art. 19)', 'Financial entities shall report major ICT-related incidents to competent authorities using initial, intermediate and final reports within prescribed timelines.', 1, 320, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-III.19a', 'Notification timelines (Art. 19(4))', 'Initial notification within 4 hours of classification as major incident and no later than 24 hours from detection. Intermediate report within 72 hours. Final report within 1 month including root cause analysis.', 2, 321, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-III.19b', 'Voluntary notification of significant cyber threats (Art. 19(2))', 'Financial entities may voluntarily notify competent authorities of significant cyber threats when they consider the threat relevant to the financial system, service users or clients.', 2, 322, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-III.20', 'Harmonisation of reporting (Art. 20)', 'The ESAs shall develop common regulatory technical standards for the content, timelines and templates for reporting of major ICT-related incidents and significant cyber threats.', 1, 330, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-III.21', 'Centralisation of reporting (Art. 21)', 'The ESAs shall assess feasibility of centralising incident reporting through a single EU Hub for major ICT-related incident reporting.', 1, 340, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-III.22', 'Supervisory feedback (Art. 22)', 'The competent authority shall provide feedback or guidance to the financial entity following the initial report, in particular where the incident has a systemic dimension.', 1, 350, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter IV: Digital Operational Resilience Testing (Art. 24-27)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-d02a00000004', 'DORA-IV', 'Digital Operational Resilience Testing', 'Chapter IV — Digital operational resilience testing programme, tools and TLPT (Art. 24-27)', 0, 400, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-IV.24', 'General requirements for testing (Art. 24)', 'Financial entities shall establish, maintain and review a sound and comprehensive digital operational resilience testing programme as an integral part of the ICT risk management framework.', 1, 401, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-IV.25', 'Testing of ICT tools and systems (Art. 25)', 'Testing shall include vulnerability assessments, network security assessments, scenario-based tests, performance testing, end-to-end testing, penetration testing and source code reviews where feasible.', 1, 410, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-IV.26', 'Threat-led penetration testing — TLPT (Art. 26)', 'Financial entities identified by competent authorities shall carry out TLPT at least every 3 years, covering critical or important functions on live production systems, following the TIBER-EU framework.', 1, 420, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-IV.26a', 'Pooled testing (Art. 26(4))', 'Where an ICT third-party service provider is in TLPT scope, the financial entity shall ensure the providers participation. Pooled testing of common services may be permitted.', 2, 421, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-IV.27', 'Requirements for testers (Art. 27)', 'TLPT shall be undertaken by testers of the highest suitability and reputability, with appropriate technical and organisational capabilities, certifications and professional indemnity insurance.', 1, 430, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter V: Managing ICT Third-Party Risk (Art. 28-44)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V', 'Managing ICT Third-Party Risk', 'Chapter V — Key principles, contractual provisions, oversight of critical providers and exit strategies (Art. 28-44)', 0, 500, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.28', 'General principles (Art. 28)', 'Financial entities shall manage ICT third-party risk as an integral component of ICT risk within their framework and maintain a register of all contractual arrangements with ICT third-party providers.', 1, 501, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.28a', 'Register of information (Art. 28(3))', 'Financial entities shall maintain and update a register of all contractual arrangements for ICT services, distinguishing those covering critical or important functions.', 2, 502, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.28b', 'Strategy on ICT third-party risk (Art. 28(2))', 'Financial entities shall adopt and regularly review a strategy on ICT third-party risk, including a policy on the use of ICT services supporting critical or important functions.', 2, 503, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.29', 'Preliminary assessment and concentration risk (Art. 29)', 'Prior to entering a contractual arrangement, financial entities shall identify and assess all relevant risks including whether the arrangement may lead to ICT concentration risk.', 1, 510, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.30', 'Key contractual provisions (Art. 30)', 'Contracts shall include descriptions of functions, data processing locations, provisions on availability/authenticity/integrity/confidentiality, service levels, and notice periods.', 1, 520, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.30a', 'Contractual provisions for critical functions (Art. 30(3))', 'For critical functions, contracts shall additionally include full SLA descriptions with quantitative and qualitative performance targets, reporting obligations, and access/inspection/audit rights.', 2, 521, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.30b', 'Exit strategies (Art. 30(3)(f))', 'Contracts for critical functions shall include exit strategies with adequate transition periods, business continuity provisions during transition, and migration assistance.', 2, 522, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.29b', 'Sub-outsourcing (Art. 29(2))', 'Financial entities shall assess whether sub-outsourcing of critical functions would impair supervision, and consider risks of long or complex chains of sub-outsourcing.', 1, 530, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.28c', 'Monitoring of third-party arrangements (Art. 28(5)-(6))', 'Financial entities shall continuously monitor third-party provider performance through defined reporting, periodic audits and inspections, and timely response to identified issues.', 1, 540, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.31', 'Designation of critical ICT providers (Art. 31)', 'The ESAs shall designate critical ICT third-party providers based on systemic impact of failure, degree of substitutability, and number of dependent financial entities.', 1, 550, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.33', 'Oversight framework for critical providers (Art. 33)', 'The Lead Overseer shall assess whether each critical provider has comprehensive rules, procedures, mechanisms and arrangements to manage ICT risk posed to financial entities.', 1, 560, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-V.35', 'Powers of the Lead Overseer (Art. 35)', 'The Lead Overseer may request information, conduct investigations and on-site inspections, issue recommendations addressing ICT risks, and request remediation plans.', 1, 570, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Chapter VI: Information-Sharing Arrangements (Art. 45)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-d02a00000004', 'DORA-VI', 'Information-Sharing Arrangements', 'Chapter VI — Information sharing on cyber threats and intelligence (Art. 45)', 0, 600, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-VI.45', 'Information-sharing arrangements (Art. 45)', 'Financial entities may exchange cyber threat information and intelligence, including indicators of compromise, tactics, techniques and procedures, cybersecurity alerts and configuration tools.', 1, 601, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-VI.45a', 'Information-sharing conditions (Art. 45(2))', 'Information sharing shall take place within trusted communities, be protected through confidentiality arrangements, and respect competition law. Entities shall notify competent authorities of participation.', 2, 602, 'active'),
('c0000000-0000-0000-0000-d02a00000004', 'DORA-VI.45b', 'Data protection in information sharing (Art. 45(4))', 'Information sharing shall comply with applicable data protection rules including GDPR, and include measures to protect commercially sensitive information.', 2, 603, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "eu_dora" — generated from sql/catalog-i18n/eu_dora.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('DORA-I', NULL, 'Allgemeine Bestimmungen', NULL, 'Kapitel I — Gegenstand, Anwendungsbereich, Begriffsbestimmungen und Grundsatz der Verhältnismäßigkeit (Art. 1–4).'),
  ('DORA-I.1', NULL, 'Gegenstand (Art. 1)', NULL, 'Legt einheitliche Anforderungen an die Sicherheit der Netz- und Informationssysteme fest, die die Geschäftsprozesse von Finanzunternehmen unterstützen, einschließlich IKT-Risikomanagement, Meldung von Vorfällen, Testen der Resilienz und Management des IKT-Drittparteienrisikos.'),
  ('DORA-I.2', NULL, 'Anwendungsbereich (Art. 2)', NULL, 'Gilt für Kreditinstitute, Zahlungsinstitute, Wertpapierfirmen, Versicherungsunternehmen, Anbieter von Krypto-Dienstleistungen, Zentralverwahrer, Transaktionsregister und weitere Finanzunternehmen.'),
  ('DORA-I.3', NULL, 'Begriffsbestimmungen (Art. 3)', NULL, 'Begriffsbestimmungen unter anderem für digitale operationale Resilienz, IKT-Risiko, IKT-System, Netz- und Informationssystem, IKT-Drittdienstleister, IKT-bezogener Vorfall sowie kritische oder wichtige Funktion.'),
  ('DORA-I.4', NULL, 'Grundsatz der Verhältnismäßigkeit (Art. 4)', NULL, 'Finanzunternehmen setzen IKT-Risikomanagementrahmen um, die ihrer Größe, der Art, dem Umfang und der Komplexität ihrer Dienstleistungen, Tätigkeiten und Geschäfte sowie ihrem Gesamtrisikoprofil angemessen sind.'),
  ('DORA-II', NULL, 'IKT-Risikomanagement', NULL, 'Kapitel II — IKT-Risikomanagementrahmen, Governance, Identifizierung, Schutz, Erkennung, Reaktion und Wiederherstellung (Art. 5–16).'),
  ('DORA-II.5', NULL, 'Governance und Organisation (Art. 5)', NULL, 'Das Leitungsorgan legt den IKT-Risikomanagementrahmen fest, genehmigt und überwacht ihn und trägt die Verantwortung dafür; es bestimmt Rollen und Verantwortlichkeiten, legt die Risikotoleranz fest und genehmigt die IKT-Geschäftsfortführungsleitlinie.'),
  ('DORA-II.5a', NULL, 'Schulungen zum IKT-Risikomanagement (Art. 5 Abs. 4)', NULL, 'Die Mitglieder des Leitungsorgans verfügen über ausreichende Kenntnisse und Fähigkeiten, um IKT-Risiken zu verstehen und zu bewerten, und nehmen dazu regelmäßig an spezifischen Schulungen teil.'),
  ('DORA-II.6', NULL, 'IKT-Risikomanagementrahmen (Art. 6)', NULL, 'Finanzunternehmen verfügen über einen soliden, umfassenden und gut dokumentierten IKT-Risikomanagementrahmen mit Strategien, Leitlinien, Verfahren, Protokollen und Tools. Eine jährliche Überprüfung und Prüfung ist erforderlich.'),
  ('DORA-II.6a', NULL, 'Funktion für das IKT-Risikomanagement (Art. 6 Abs. 4)', NULL, 'Die Verantwortung für das Management und die Überwachung des IKT-Risikos wird einer Kontrollfunktion mit ausreichender Unabhängigkeit übertragen. Es gilt das Modell der drei Verteidigungslinien oder ein gleichwertiges Modell.'),
  ('DORA-II.7', NULL, 'IKT-Systeme, -Protokolle und -Tools (Art. 7)', NULL, 'Finanzunternehmen nutzen und pflegen aktuelle IKT-Systeme, -Protokolle und -Tools, die dem Umfang ihrer Geschäftstätigkeit angemessen sind und kritische oder wichtige Funktionen ausreichend unterstützen.'),
  ('DORA-II.8', NULL, 'Identifizierung (Art. 8)', NULL, 'Finanzunternehmen identifizieren, klassifizieren und dokumentieren alle IKT-gestützten Unternehmensfunktionen, Informations- und IKT-Assets und Ressourcen, auch solche von Drittdienstleistern, und führen mindestens jährlich Risikobewertungen durch.'),
  ('DORA-II.8a', NULL, 'Inventar der IKT-Assets (Art. 8 Abs. 1)', NULL, 'Finanzunternehmen identifizieren und dokumentieren alle IKT-Assets, klassifizieren sie nach Kritikalität und erfassen die Konfigurationsabhängigkeiten, auch zu IKT-Drittdienstleistern.'),
  ('DORA-II.9', NULL, 'Schutz und Prävention (Art. 9)', NULL, 'Finanzunternehmen verfügen über IKT-Sicherheitsleitlinien, -verfahren, -protokolle und -tools, die Resilienz, Kontinuität und Verfügbarkeit der IKT-Systeme gewährleisten, einschließlich Netzsegmentierung und starker Authentifizierung.'),
  ('DORA-II.9a', NULL, 'Zugriffsmanagement und Authentifizierung (Art. 9 Abs. 4)', NULL, 'Finanzunternehmen setzen auf einschlägigen Standards beruhende starke Authentifizierungsmechanismen, dedizierte Kontrollsysteme und Schutzmaßnahmen für kryptografische Schlüssel um.'),
  ('DORA-II.10', NULL, 'Erkennung (Art. 10)', NULL, 'Finanzunternehmen verfügen über Mechanismen, um anomale Aktivitäten, Leistungsprobleme im IKT-Netzwerk und IKT-bezogene Vorfälle umgehend zu erkennen, mit mehreren Kontrollebenen und festgelegten Alarmschwellen.'),
  ('DORA-II.11', NULL, 'Reaktion und Wiederherstellung (Art. 11)', NULL, 'Finanzunternehmen richten eine umfassende IKT-Geschäftsfortführungsleitlinie mit Reaktions- und Wiederherstellungsplänen für schwere Störungsszenarien ein und legen für jede kritische Funktion RTO und RPO fest.'),
  ('DORA-II.12', NULL, 'Backup-Richtlinien und -Verfahren (Art. 12)', NULL, 'Finanzunternehmen pflegen Richtlinien für Datensicherung und Wiederherstellung und testen diese regelmäßig. Die Wiederherstellung darf weder die Sicherheit noch die Integrität der Systeme oder die Vertraulichkeit der Daten gefährden.'),
  ('DORA-II.13', NULL, 'Lernprozesse und Weiterentwicklung (Art. 13)', NULL, 'Finanzunternehmen sammeln Informationen über Schwachstellen, Cyberbedrohungen und Vorfälle, analysieren deren Auswirkungen und leiten Erkenntnisse daraus ab. Nach schwerwiegenden Störungen werden Überprüfungen nach dem Vorfall durchgeführt.'),
  ('DORA-II.14', NULL, 'Kommunikation (Art. 14)', NULL, 'Finanzunternehmen verfügen über Kommunikationspläne für die verantwortungsvolle Offenlegung IKT-bezogener Vorfälle oder schwerwiegender Schwachstellen gegenüber Kunden, Gegenparteien, der Öffentlichkeit und den zuständigen Behörden.'),
  ('DORA-II.16', NULL, 'Vereinfachter IKT-Risikomanagementrahmen (Art. 16)', NULL, 'Bestimmte kleine und nicht verflochtene Unternehmen können einen vereinfachten IKT-Risikomanagementrahmen anwenden und dabei einen verhältnismäßigen, aber soliden und dokumentierten Ansatz verfolgen.'),
  ('DORA-III', NULL, 'Behandlung IKT-bezogener Vorfälle', NULL, 'Kapitel III — Klassifizierung, Behandlung, Meldung und Benachrichtigung bei IKT-bezogenen Vorfällen (Art. 17–23).'),
  ('DORA-III.17', NULL, 'Prozess für die Behandlung IKT-bezogener Vorfälle (Art. 17)', NULL, 'Finanzunternehmen legen einen Prozess für die Behandlung IKT-bezogener Vorfälle fest, richten ihn ein und setzen ihn um, um Vorfälle zu erkennen, zu behandeln und zu melden, einschließlich Frühwarnindikatoren, Kategorisierung und Rollenzuweisung.'),
  ('DORA-III.18', NULL, 'Klassifizierung IKT-bezogener Vorfälle (Art. 18)', NULL, 'Finanzunternehmen klassifizieren Vorfälle anhand der Zahl der betroffenen Kunden, der Dauer, der geografischen Ausbreitung, der Datenverluste, der Kritikalität der betroffenen Dienste und der wirtschaftlichen Auswirkungen.'),
  ('DORA-III.19', NULL, 'Meldung schwerwiegender IKT-bezogener Vorfälle (Art. 19)', NULL, 'Finanzunternehmen melden schwerwiegende IKT-bezogene Vorfälle den zuständigen Behörden innerhalb der vorgeschriebenen Fristen mit Erstmeldung, Zwischenbericht und Abschlussbericht.'),
  ('DORA-III.19a', NULL, 'Meldefristen (Art. 19 Abs. 4)', NULL, 'Erstmeldung innerhalb von 4 Stunden nach Einstufung als schwerwiegender Vorfall und spätestens 24 Stunden nach Erkennung. Zwischenbericht innerhalb von 72 Stunden. Abschlussbericht innerhalb eines Monats einschließlich Ursachenanalyse.'),
  ('DORA-III.19b', NULL, 'Freiwillige Meldung erheblicher Cyberbedrohungen (Art. 19 Abs. 2)', NULL, 'Finanzunternehmen können den zuständigen Behörden erhebliche Cyberbedrohungen freiwillig melden, wenn sie diese für das Finanzsystem, die Dienstnutzer oder die Kunden für relevant halten.'),
  ('DORA-III.20', NULL, 'Harmonisierung der Meldungen (Art. 20)', NULL, 'Die ESA entwickeln gemeinsame technische Regulierungsstandards für Inhalt, Fristen und Vorlagen der Meldungen schwerwiegender IKT-bezogener Vorfälle und erheblicher Cyberbedrohungen.'),
  ('DORA-III.21', NULL, 'Zentralisierung der Meldungen (Art. 21)', NULL, 'Die ESA prüfen die Durchführbarkeit einer Zentralisierung der Meldungen schwerwiegender IKT-bezogener Vorfälle über einen einzigen EU-Knotenpunkt (EU-Hub).'),
  ('DORA-III.22', NULL, 'Rückmeldungen der Aufsichtsbehörden (Art. 22)', NULL, 'Die zuständige Behörde gibt dem Finanzunternehmen nach der Erstmeldung eine Rückmeldung oder Orientierungshilfe, insbesondere wenn der Vorfall eine systemische Dimension hat.'),
  ('DORA-IV', NULL, 'Testen der digitalen operationalen Resilienz', NULL, 'Kapitel IV — Programm, Tools und TLPT für das Testen der digitalen operationalen Resilienz (Art. 24–27).'),
  ('DORA-IV.24', NULL, 'Allgemeine Anforderungen an das Testen (Art. 24)', NULL, 'Finanzunternehmen richten ein solides und umfassendes Programm für das Testen der digitalen operationalen Resilienz als integralen Bestandteil des IKT-Risikomanagementrahmens ein, pflegen und überprüfen es.'),
  ('DORA-IV.25', NULL, 'Testen von IKT-Tools und -Systemen (Art. 25)', NULL, 'Die Tests umfassen, soweit durchführbar, Schwachstellenbewertungen, Bewertungen der Netzwerksicherheit, szenariobasierte Tests, Leistungstests, End-to-End-Tests, Penetrationstests und Quellcodeprüfungen.'),
  ('DORA-IV.26', NULL, 'Bedrohungsorientierte Penetrationstests — TLPT (Art. 26)', NULL, 'Von den zuständigen Behörden bestimmte Finanzunternehmen führen mindestens alle 3 Jahre TLPT durch, die kritische oder wichtige Funktionen auf Live-Produktionssystemen abdecken und dem TIBER-EU-Rahmen folgen.'),
  ('DORA-IV.26a', NULL, 'Gepoolte Tests (Art. 26 Abs. 4)', NULL, 'Fällt ein IKT-Drittdienstleister in den Umfang eines TLPT, stellt das Finanzunternehmen dessen Beteiligung sicher. Gepoolte Tests gemeinsam genutzter Dienste können zugelassen werden.'),
  ('DORA-IV.27', NULL, 'Anforderungen an Tester (Art. 27)', NULL, 'TLPT werden von Testern mit höchster Eignung und gutem Ruf durchgeführt, die über angemessene technische und organisatorische Fähigkeiten, Zertifizierungen und eine Berufshaftpflichtversicherung verfügen.'),
  ('DORA-V', NULL, 'Management des IKT-Drittparteienrisikos', NULL, 'Kapitel V — Wesentliche Grundsätze, Vertragsbestimmungen, Überwachung kritischer Dienstleister und Ausstiegsstrategien (Art. 28–44).'),
  ('DORA-V.28', NULL, 'Allgemeine Prinzipien (Art. 28)', NULL, 'Finanzunternehmen managen das IKT-Drittparteienrisiko als integralen Bestandteil des IKT-Risikos in ihrem Rahmen und führen ein Register aller vertraglichen Vereinbarungen mit IKT-Drittdienstleistern.'),
  ('DORA-V.28a', NULL, 'Informationsregister (Art. 28 Abs. 3)', NULL, 'Finanzunternehmen führen und aktualisieren ein Register aller vertraglichen Vereinbarungen über IKT-Dienstleistungen und unterscheiden dabei die Vereinbarungen, die kritische oder wichtige Funktionen abdecken.'),
  ('DORA-V.28b', NULL, 'Strategie für das IKT-Drittparteienrisiko (Art. 28 Abs. 2)', NULL, 'Finanzunternehmen beschließen eine Strategie für das IKT-Drittparteienrisiko und überprüfen sie regelmäßig, einschließlich einer Leitlinie für die Nutzung von IKT-Dienstleistungen, die kritische oder wichtige Funktionen unterstützen.'),
  ('DORA-V.29', NULL, 'Vorläufige Bewertung und Konzentrationsrisiko (Art. 29)', NULL, 'Vor Abschluss einer vertraglichen Vereinbarung ermitteln und bewerten Finanzunternehmen alle relevanten Risiken, einschließlich der Frage, ob die Vereinbarung zu einem IKT-Konzentrationsrisiko führen kann.'),
  ('DORA-V.30', NULL, 'Wesentliche Vertragsbestimmungen (Art. 30)', NULL, 'Verträge enthalten Beschreibungen der Funktionen, die Orte der Datenverarbeitung, Bestimmungen zu Verfügbarkeit, Authentizität, Integrität und Vertraulichkeit, Dienstgüte (Service Levels) sowie Kündigungsfristen.'),
  ('DORA-V.30a', NULL, 'Vertragsbestimmungen für kritische Funktionen (Art. 30 Abs. 3)', NULL, 'Bei kritischen Funktionen enthalten Verträge zusätzlich vollständige SLA-Beschreibungen mit quantitativen und qualitativen Leistungszielen, Berichtspflichten sowie Zugangs-, Inspektions- und Prüfungsrechte.'),
  ('DORA-V.30b', NULL, 'Ausstiegsstrategien (Art. 30 Abs. 3 Buchst. f)', NULL, 'Verträge über kritische Funktionen enthalten Ausstiegsstrategien mit angemessenen Übergangszeiträumen, Bestimmungen zur Geschäftsfortführung während des Übergangs und Unterstützung bei der Migration.'),
  ('DORA-V.29b', NULL, 'Unterauslagerung (Art. 29 Abs. 2)', NULL, 'Finanzunternehmen prüfen, ob eine Unterauslagerung kritischer Funktionen die Beaufsichtigung beeinträchtigen würde, und berücksichtigen die Risiken langer oder komplexer Unterauslagerungsketten.'),
  ('DORA-V.28c', NULL, 'Überwachung von Drittparteienvereinbarungen (Art. 28 Abs. 5–6)', NULL, 'Finanzunternehmen überwachen die Leistung der Drittdienstleister fortlaufend durch festgelegte Berichterstattung, regelmäßige Prüfungen und Inspektionen sowie zeitnahe Reaktion auf festgestellte Probleme.'),
  ('DORA-V.31', NULL, 'Einstufung kritischer IKT-Drittdienstleister (Art. 31)', NULL, 'Die ESA stufen IKT-Drittdienstleister als kritisch ein, und zwar anhand der systemischen Auswirkungen eines Ausfalls, des Grads der Substituierbarkeit und der Zahl der abhängigen Finanzunternehmen.'),
  ('DORA-V.33', NULL, 'Überwachungsrahmen für kritische Dienstleister (Art. 33)', NULL, 'Die federführende Überwachungsbehörde beurteilt, ob jeder kritische Dienstleister über umfassende Regeln, Verfahren, Mechanismen und Vorkehrungen zum Management der IKT-Risiken verfügt, die er für Finanzunternehmen darstellt.'),
  ('DORA-V.35', NULL, 'Befugnisse der federführenden Überwachungsbehörde (Art. 35)', NULL, 'Die federführende Überwachungsbehörde kann Informationen anfordern, Untersuchungen und Inspektionen vor Ort durchführen, Empfehlungen zu IKT-Risiken aussprechen und Abhilfepläne verlangen.'),
  ('DORA-VI', NULL, 'Vereinbarungen über den Informationsaustausch', NULL, 'Kapitel VI — Austausch von Informationen und Erkenntnissen über Cyberbedrohungen (Art. 45).'),
  ('DORA-VI.45', NULL, 'Vereinbarungen über den Informationsaustausch (Art. 45)', NULL, 'Finanzunternehmen können untereinander Informationen und Erkenntnisse über Cyberbedrohungen austauschen, einschließlich Kompromittierungsindikatoren, Taktiken, Techniken und Verfahren, Cybersicherheitswarnungen und Konfigurationstools.'),
  ('DORA-VI.45a', NULL, 'Bedingungen für den Informationsaustausch (Art. 45 Abs. 2)', NULL, 'Der Informationsaustausch findet innerhalb vertrauenswürdiger Gemeinschaften statt, wird durch Vertraulichkeitsvereinbarungen geschützt und beachtet das Wettbewerbsrecht. Die Unternehmen teilen den zuständigen Behörden ihre Teilnahme mit.'),
  ('DORA-VI.45b', NULL, 'Datenschutz beim Informationsaustausch (Art. 45 Abs. 4)', NULL, 'Der Informationsaustausch erfolgt im Einklang mit den geltenden Datenschutzvorschriften einschließlich der DSGVO und umfasst Maßnahmen zum Schutz geschäftlich sensibler Informationen.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'eu_dora'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
