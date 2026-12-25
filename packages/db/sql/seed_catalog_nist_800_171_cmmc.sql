-- ============================================================================
-- ARCTOS Seed: NIST SP 800-171 Rev. 3 + CMMC 2.0
-- Source: NIST SP 800-171 Rev. 3 (May 2024) — Protecting CUI in non-federal systems
--         CMMC 2.0 (Cybersecurity Maturity Model Certification, DoD)
--
-- NIST 800-171 Rev. 3 has 110 security requirements across 17 families.
-- CMMC 2.0 has 3 levels:
--   Level 1 (Foundational) = 17 practices from FAR 52.204-21
--   Level 2 (Advanced)     = 110 practices from NIST 800-171
--   Level 3 (Expert)       = 110 + selected practices from NIST 800-172
--
-- This seed includes the 17 NIST 800-171 family headers + key requirements
-- and the CMMC level mapping. NIST 800-171 codes match CMMC L2 1:1.
--
-- Target modules: isms (CUI handling), ics (controls), tprm (DoD supply chain)
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-800171000003',
  'NIST SP 800-171 Rev. 3 / CMMC 2.0',
  'NIST Special Publication 800-171 Rev. 3 — security requirements for protecting Controlled Unclassified Information (CUI) in non-federal systems and organizations. Aligned 1:1 with CMMC 2.0 Level 2. 17 families, 110 requirements.',
  'control', 'platform', 'nist_800_171_r3', 'rev3', 'en', true, '{isms,ics,tprm}'
) ON CONFLICT (id) DO NOTHING;

-- >>> [OP-527] German name of catalog "nist_800_171_r3" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('nist_800_171_r3', 'NIST SP 800-171 Rev. 3 / CMMC 2.0', 'NIST Special Publication 800-171 Rev. 3 – Sicherheitsanforderungen zum Schutz von Controlled Unclassified Information (CUI) in nicht bundesstaatlichen Systemen und Organisationen. 1:1 abgestimmt auf CMMC 2.0 Stufe 2. 17 Familien, 110 Anforderungen.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
-- ── Family Headers (17) ────────────────────────────────────────────────────
('c0000000-0000-0000-0000-800171000003', '03.01', 'Access Control (AC)', 'Family covering account management, access enforcement, separation of duties, least privilege, remote and mobile access', 0, 100, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.02', 'Awareness and Training (AT)', 'Family covering literacy training, role-based training and insider-threat awareness', 0, 200, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.03', 'Audit and Accountability (AU)', 'Event logging, audit record content, log review, log protection', 0, 300, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.04', 'Configuration Management (CM)', 'Baseline configurations, change control, least functionality, system component inventory', 0, 400, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.05', 'Identification and Authentication (IA)', 'Identification, authentication, MFA, replay-resistant, password complexity', 0, 500, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.06', 'Incident Response (IR)', 'Incident handling, monitoring, reporting, response training and testing', 0, 600, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.07', 'Maintenance (MA)', 'System maintenance, controlled maintenance, nonlocal maintenance, maintenance personnel', 0, 700, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.08', 'Media Protection (MP)', 'Media access, marking, storage, transport, sanitization, media use restrictions', 0, 800, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.09', 'Personnel Security (PS)', 'Personnel screening, personnel termination/transfer', 0, 900, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.10', 'Physical Protection (PE)', 'Physical access authorization, control, monitoring; visitor control; equipment delivery and removal', 0, 1000, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.11', 'Risk Assessment (RA)', 'Risk assessment, vulnerability monitoring and scanning', 0, 1100, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.12', 'Security Assessment and Monitoring (CA)', 'Security control assessment, plan of action and milestones (POA&M), system security plans', 0, 1200, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.13', 'System and Communications Protection (SC)', 'Boundary protection, transmission security, cryptographic key management, denial-of-service protection', 0, 1300, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.14', 'System and Information Integrity (SI)', 'Flaw remediation, malicious-code protection, system monitoring, security alerts and advisories', 0, 1400, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.15', 'Planning (PL)', 'Policy and procedures, system security and privacy plans, rules of behavior', 0, 1500, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.16', 'System and Services Acquisition (SA)', 'Acquisition process, external system services, system development life cycle', 0, 1600, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.17', 'Supply Chain Risk Management (SR)', 'Supply chain risk management plan, controls, processes', 0, 1700, 'active'),

-- ── Selected key requirements (Level-2 / CMMC L2 = NIST 800-171) ──────────
('c0000000-0000-0000-0000-800171000003', '03.01.01', 'Account Management', 'Define types of accounts, assign account managers, require approvals for account creation, monitor account use, disable accounts within defined timeframes', 1, 110, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.01.02', 'Access Enforcement', 'Enforce approved authorizations for logical access to CUI and system resources in accordance with applicable access control policies', 1, 111, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.01.05', 'Least Privilege', 'Employ the principle of least privilege, including for specific security functions and privileged accounts', 1, 112, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.01.06', 'Least Privilege — Privileged Accounts', 'Authorize and document use of privileged accounts on the system', 1, 113, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.01.07', 'Least Privilege — Privileged Functions', 'Prevent non-privileged users from executing privileged functions; capture execution of such functions in audit logs', 1, 114, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.01.10', 'Device Lock', 'Prevent further access to the system by initiating a device lock after a defined period of inactivity', 1, 115, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.01.12', 'Remote Access', 'Establish usage restrictions, configuration/connection requirements and implementation guidance for each type of remote access; authorize remote access prior to allowing such connections', 1, 116, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.01.16', 'Wireless Access', 'Establish usage restrictions, configuration/connection requirements for wireless access; authorize wireless access prior to allowing such connections; protect wireless access using authentication and encryption', 1, 117, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.02.01', 'Literacy Training and Awareness', 'Provide security literacy training to system users on insider threat indicators, social engineering, social mining', 1, 210, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.02.02', 'Role-Based Training', 'Provide role-based security training to personnel with assigned security roles and responsibilities', 1, 211, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.03.01', 'Event Logging', 'Specify the following event types selected for logging within the system', 1, 310, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.03.03', 'Audit Record Generation', 'Generate audit records containing information that establishes what type of event occurred, when, where, source, outcome and identity of subjects/objects', 1, 311, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.03.04', 'Response to Audit Logging Process Failures', 'Alert defined personnel within a defined time frame in the event of an audit logging process failure', 1, 312, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.03.05', 'Audit Record Review, Analysis and Reporting', 'Review and analyze system audit records on an ongoing basis for indications of inappropriate or unusual activity', 1, 313, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.04.01', 'Baseline Configuration', 'Develop, document and maintain under configuration control a current baseline configuration of the system', 1, 410, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.04.02', 'Configuration Settings', 'Establish, document and implement the following configuration settings for the system that reflect the most restrictive mode consistent with operational requirements', 1, 411, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.04.06', 'Least Functionality', 'Configure the system to provide only the capabilities essential for organizational missions and functions', 1, 412, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.04.10', 'System Component Inventory', 'Develop and document an inventory of system components that accurately reflects the current system', 1, 413, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.05.01', 'User Identification, Authentication and Re-Authentication', 'Uniquely identify and authenticate users and re-authenticate users when defined circumstances or situations require re-authentication', 1, 510, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.05.03', 'Multi-Factor Authentication', 'Implement multi-factor authentication for access to privileged accounts, network access to non-privileged accounts and access to CUI', 1, 511, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.05.04', 'Replay-Resistant Authentication', 'Implement replay-resistant authentication mechanisms for access to privileged accounts and to CUI', 1, 512, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.05.07', 'Password Management', 'For password-based authentication enforce specific composition and complexity rules and password lifetime restrictions', 1, 513, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.06.01', 'Incident Handling', 'Implement an incident-handling capability that includes preparation, detection and analysis, containment, eradication and recovery', 1, 610, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.06.02', 'Incident Monitoring, Reporting and Response Assistance', 'Track and document incidents; report incidents to appropriate authorities; provide incident response assistance', 1, 611, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.06.03', 'Incident Response Testing', 'Test the effectiveness of the incident response capability for the system', 1, 612, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.07.04', 'Maintenance Tools', 'Approve, control and monitor the use of system maintenance tools', 1, 710, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.07.05', 'Nonlocal Maintenance', 'Approve and monitor nonlocal maintenance and diagnostic activities', 1, 711, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.08.03', 'Media Sanitization', 'Sanitize system media containing CUI prior to disposal, release out of organizational control or release for reuse', 1, 810, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.08.04', 'Media Marking', 'Mark system media containing CUI to indicate distribution limitations, handling caveats and applicable security markings', 1, 811, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.08.06', 'Media Transport', 'Protect and control system media containing CUI during transport outside of controlled areas', 1, 812, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.09.01', 'Personnel Screening', 'Screen individuals prior to authorizing access to systems containing CUI', 1, 910, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.09.02', 'Personnel Termination and Transfer', 'When individual employment is terminated or individuals are reassigned, ensure access to CUI is revoked', 1, 911, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.10.01', 'Physical Access Authorizations', 'Develop, approve and maintain a list of individuals with authorized access to facilities where CUI is processed', 1, 1010, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.10.02', 'Monitoring Physical Access', 'Monitor physical access to facilities and detect/respond to physical security incidents', 1, 1011, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.10.07', 'Physical Access Control', 'Enforce physical access authorizations at entry/exit points to facilities where CUI is processed', 1, 1012, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.11.01', 'Risk Assessment', 'Periodically assess the risk to organizational operations, assets and individuals from CUI processing', 1, 1110, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.11.02', 'Vulnerability Monitoring and Scanning', 'Monitor and scan for vulnerabilities in the system and hosted applications periodically and when new vulnerabilities are identified', 1, 1111, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.12.01', 'Security Assessment', 'Periodically assess the security controls in the system to determine if they are effective in their application', 1, 1210, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.12.02', 'Plan of Action and Milestones', 'Develop and update a plan of action and milestones (POA&M) for the system', 1, 1211, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.12.04', 'System Security Plan', 'Develop, document and periodically update a system security plan that describes the system boundary, environment of operation, security requirements and the controls in place', 1, 1212, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.13.01', 'Boundary Protection', 'Monitor, control and protect communications at the external boundary of the system and at key internal boundaries', 1, 1310, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.13.05', 'Network Communications by Default Deny — Allow by Exception', 'Deny network communications traffic by default and allow network communications traffic by exception', 1, 1311, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.13.08', 'Transmission and Storage Confidentiality', 'Implement cryptographic mechanisms to prevent unauthorized disclosure of CUI during transmission and at rest', 1, 1312, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.13.10', 'Cryptographic Key Establishment and Management', 'Establish and manage cryptographic keys for cryptography employed in the system', 1, 1313, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.13.11', 'Cryptographic Protection', 'Implement the following types of cryptography to protect the confidentiality of CUI', 1, 1314, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.14.01', 'Flaw Remediation', 'Identify, report and correct system flaws in a timely manner', 1, 1410, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.14.02', 'Malicious Code Protection', 'Provide protection from malicious code at designated locations within the system', 1, 1411, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.14.03', 'Security Alerts, Advisories and Directives', 'Receive system security alerts, advisories and directives from external organizations on an ongoing basis', 1, 1412, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.14.06', 'System Monitoring', 'Monitor the system to detect attacks and indicators of potential attacks', 1, 1413, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.15.01', 'Policies and Procedures', 'Develop, document and disseminate to defined personnel the policies and procedures for each security family', 1, 1510, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.15.02', 'System Security Plan', 'Develop and update the system security plan for the system', 1, 1511, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.15.03', 'Rules of Behavior', 'Establish and provide to individuals requiring access to the system the rules describing their responsibilities and expected behavior', 1, 1512, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.16.01', 'External System Services', 'Require external service providers to comply with the same security requirements that apply to the organization', 1, 1610, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.16.02', 'Acquisition Process', 'Include the following requirements, descriptions and criteria, explicitly in the acquisition contract for the system, system component or system service', 1, 1611, 'active'),

('c0000000-0000-0000-0000-800171000003', '03.17.01', 'Supply Chain Risk Management Plan', 'Develop and implement a plan for managing supply chain risks associated with the system', 1, 1710, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.17.02', 'Acquisition Strategies, Tools and Methods', 'Employ the acquisition strategies, contract tools and procurement methods to identify, protect against and mitigate supply chain risks', 1, 1711, 'active'),
('c0000000-0000-0000-0000-800171000003', '03.17.03', 'Supply Chain Requirements and Processes', 'Establish supply chain risk management requirements and processes including a process for identifying suppliers and the security of products, services and information they provide', 1, 1712, 'active')
-- [OP-313] Idempotent, like every other catalog seed. The deploy step that
-- applies these describes itself as a top-up and runs on every deploy, but
-- this insert was not repeatable: it failed in all four databases every time
-- against catalog_entry_catalog_code_uniq. The balance stayed at +0 and the
-- step stayed green, which is how a failure printed on every single run
-- stopped being read. Migration 0075 added that constraint for this clause --
-- "Unique constraint needed for ON CONFLICT in catalog seed SQL files".
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- CMMC 2.0 — Cybersecurity Maturity Model Certification
-- 3 levels; Level 1 = FAR 52.204-21 (17 practices); Level 2 = NIST 800-171 (110)
-- Level 3 = NIST 800-171 + selected NIST 800-172 enhancements (~24)
-- ============================================================================
INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-c0c0cc000002',
  'CMMC 2.0',
  'DoD Cybersecurity Maturity Model Certification 2.0. Three levels: Level 1 (Foundational, 17 practices), Level 2 (Advanced, 110 practices = NIST 800-171), Level 3 (Expert, 110 + NIST 800-172 enhanced).',
  'control', 'platform', 'cmmc_v2', '2.0', 'en', true, '{isms,ics,tprm}'
) ON CONFLICT (id) DO NOTHING;

-- >>> [OP-527] German name of catalog "cmmc_v2" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('cmmc_v2', 'CMMC 2.0', 'Cybersecurity Maturity Model Certification 2.0 des US-Verteidigungsministeriums. Drei Stufen: Stufe 1 (grundlegend, 17 Praktiken), Stufe 2 (fortgeschritten, 110 Praktiken = NIST 800-171), Stufe 3 (Experte, 110 + erweiterte Anforderungen aus NIST 800-172).')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
-- Level 1 (Foundational) — FAR 52.204-21 — 17 practices
('c0000000-0000-0000-0000-c0c0cc000002', 'L1', 'Level 1 — Foundational (17 practices, FAR 52.204-21)', 'Basic safeguarding of FCI (Federal Contract Information). Annual self-assessment.', 0, 100, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'AC.L1-3.1.1', 'Authorized Access Control', 'Limit information system access to authorized users, processes acting on behalf of users, or devices', 1, 101, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'AC.L1-3.1.2', 'Transaction & Function Control', 'Limit information system access to the types of transactions and functions that authorized users are permitted to execute', 1, 102, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'AC.L1-3.1.20', 'External Connections', 'Verify and control/limit connections to and use of external information systems', 1, 103, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'AC.L1-3.1.22', 'Control Public Information', 'Control information posted or processed on publicly accessible information systems', 1, 104, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'IA.L1-3.5.1', 'Identification', 'Identify information system users, processes acting on behalf of users, or devices', 1, 105, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'IA.L1-3.5.2', 'Authentication', 'Authenticate (or verify) the identities of users, processes, or devices, as a prerequisite to allowing access', 1, 106, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'MP.L1-3.8.3', 'Media Disposal', 'Sanitize or destroy information system media containing FCI before disposal or release for reuse', 1, 107, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'PE.L1-3.10.1', 'Limit Physical Access', 'Limit physical access to organizational information systems, equipment and the respective operating environments to authorized individuals', 1, 108, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'PE.L1-3.10.3', 'Escort Visitors', 'Escort visitors and monitor visitor activity', 1, 109, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'PE.L1-3.10.4', 'Physical Access Logs', 'Maintain audit logs of physical access', 1, 110, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'PE.L1-3.10.5', 'Manage Physical Access', 'Control and manage physical access devices', 1, 111, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'SC.L1-3.13.1', 'Boundary Protection', 'Monitor, control and protect organizational communications at the external boundaries and key internal boundaries', 1, 112, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'SC.L1-3.13.5', 'Public-Access System Separation', 'Implement subnetworks for publicly accessible system components that are physically or logically separated from internal networks', 1, 113, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'SI.L1-3.14.1', 'Flaw Remediation', 'Identify, report and correct information and information system flaws in a timely manner', 1, 114, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'SI.L1-3.14.2', 'Malicious Code Protection', 'Provide protection from malicious code at appropriate locations within organizational information systems', 1, 115, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'SI.L1-3.14.4', 'Update Malicious Code Protection', 'Update malicious code protection mechanisms when new releases are available', 1, 116, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'SI.L1-3.14.5', 'System & File Scanning', 'Perform periodic scans of the information system and real-time scans of files from external sources as files are downloaded, opened or executed', 1, 117, 'active'),

-- Level 2 (Advanced) — NIST 800-171 alignment
('c0000000-0000-0000-0000-c0c0cc000002', 'L2', 'Level 2 — Advanced (110 practices = NIST 800-171)', 'Protection of CUI. Self-assessment for non-prioritized CUI; C3PAO third-party assessment for prioritized CUI. Triennial.', 0, 200, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'L2-NOTE', 'Level 2 practices', 'All 110 NIST 800-171 Rev. 3 requirements apply. See catalog "nist_800_171_r3" for the full set; this level inherits 1:1.', 1, 201, 'active'),

-- Level 3 (Expert) — NIST 800-172 enhanced
('c0000000-0000-0000-0000-c0c0cc000002', 'L3', 'Level 3 — Expert (110 + NIST 800-172 enhanced)', 'Protection of CUI against APTs. Government-led assessment by DIBCAC. Required for highest-priority defense programs.', 0, 300, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'L3-AC.L3-3.1.2e', 'Restrict Non-Organizational Users', 'Restrict access to systems and system components to only those information resources that are owned, provisioned or issued by the organization', 1, 301, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'L3-AT.L3-3.2.1e', 'Advanced Threat Awareness', 'Provide advanced literacy training and awareness of current cybersecurity threats and APT tactics', 1, 302, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'L3-IR.L3-3.6.1e', 'Security Operations Center', 'Establish and maintain a security operations center capability that operates 24/7', 1, 303, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'L3-IR.L3-3.6.2e', 'Cyber Incident Response Team', 'Establish and maintain a cyber incident response team that can be deployed by the organization within 24 hours', 1, 304, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'L3-RA.L3-3.11.1e', 'Threat-Informed Risk Assessment', 'Employ threat intelligence to inform the development of the system and security architectures, selection of security solutions, monitoring, threat hunting and response and recovery activities', 1, 305, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'L3-RA.L3-3.11.6e', 'Supply Chain Risk Response', 'Assess, respond to and monitor supply chain risks associated with organizational systems and system components', 1, 306, 'active'),
('c0000000-0000-0000-0000-c0c0cc000002', 'L3-SI.L3-3.14.6e', 'Threat-Hunting Operations', 'Conduct threat-hunting activities on an ongoing basis or when indications warrant', 1, 307, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- Done. NIST 800-171 (~70 entries: 17 family headers + ~50 key requirements) +
--       CMMC 2.0 (~25 entries: L1 17 practices + L2 reference + L3 enhanced)

-- >>> [OP-492] translations for "cmmc_v2" — generated from sql/catalog-i18n/cmmc_v2.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('L1', NULL, 'Level 1 – Grundlegend (17 Praktiken, FAR 52.204-21)', NULL, 'Grundlegender Schutz von Bundesvertragsinformationen (Federal Contract Information, FCI). Jährliche Selbstbewertung.'),
  ('AC.L1-3.1.1', NULL, 'Steuerung autorisierter Zugriffe', NULL, 'Den Zugriff auf Informationssysteme auf autorisierte Benutzer, im Auftrag von Benutzern handelnde Prozesse oder Geräte beschränken.'),
  ('AC.L1-3.1.2', NULL, 'Steuerung von Transaktionen und Funktionen', NULL, 'Den Zugriff auf Informationssysteme auf die Arten von Transaktionen und Funktionen beschränken, die autorisierte Benutzer ausführen dürfen.'),
  ('AC.L1-3.1.20', NULL, 'Externe Verbindungen', NULL, 'Verbindungen zu externen Informationssystemen und deren Nutzung überprüfen und steuern bzw. begrenzen.'),
  ('AC.L1-3.1.22', NULL, 'Steuerung öffentlich zugänglicher Informationen', NULL, 'Informationen steuern, die auf öffentlich zugänglichen Informationssystemen veröffentlicht oder verarbeitet werden.'),
  ('IA.L1-3.5.1', NULL, 'Identifizierung', NULL, 'Benutzer von Informationssystemen, im Auftrag von Benutzern handelnde Prozesse oder Geräte identifizieren.'),
  ('IA.L1-3.5.2', NULL, 'Authentisierung', NULL, 'Die Identitäten von Benutzern, Prozessen oder Geräten als Voraussetzung für die Gewährung des Zugriffs authentisieren bzw. überprüfen.'),
  ('MP.L1-3.8.3', NULL, 'Entsorgung von Datenträgern', NULL, 'Datenträger von Informationssystemen, die FCI enthalten, vor der Entsorgung oder Freigabe zur Wiederverwendung bereinigen oder vernichten.'),
  ('PE.L1-3.10.1', NULL, 'Begrenzung des physischen Zugangs', NULL, 'Den physischen Zugang zu den Informationssystemen und Geräten der Organisation sowie zu den jeweiligen Betriebsumgebungen auf autorisierte Personen beschränken.'),
  ('PE.L1-3.10.3', NULL, 'Begleitung von Besuchern', NULL, 'Besucher begleiten und ihre Aktivitäten überwachen.'),
  ('PE.L1-3.10.4', NULL, 'Protokolle über physischen Zugang', NULL, 'Protokolle über den physischen Zugang führen.'),
  ('PE.L1-3.10.5', NULL, 'Verwaltung physischer Zugangsmittel', NULL, 'Physische Zugangsmittel (z. B. Schlüssel, Karten) kontrollieren und verwalten.'),
  ('SC.L1-3.13.1', NULL, 'Schutz der Netzgrenzen', NULL, 'Die Kommunikation der Organisation an den externen Grenzen und an wichtigen internen Grenzen überwachen, steuern und schützen.'),
  ('SC.L1-3.13.5', NULL, 'Trennung öffentlich zugänglicher Systeme', NULL, 'Für öffentlich zugängliche Systemkomponenten Teilnetze einrichten, die physisch oder logisch von internen Netzen getrennt sind.'),
  ('SI.L1-3.14.1', NULL, 'Behebung von Fehlern', NULL, 'Fehler in Informationen und Informationssystemen zeitnah identifizieren, melden und beheben.'),
  ('SI.L1-3.14.2', NULL, 'Schutz vor Schadcode', NULL, 'An geeigneten Stellen innerhalb der Informationssysteme der Organisation Schutz vor Schadcode bereitstellen.'),
  ('SI.L1-3.14.4', NULL, 'Aktualisierung des Schadcode-Schutzes', NULL, 'Mechanismen zum Schutz vor Schadcode aktualisieren, sobald neue Versionen verfügbar sind.'),
  ('SI.L1-3.14.5', NULL, 'System- und Dateiscans', NULL, 'Regelmäßige Scans des Informationssystems sowie Echtzeit-Scans von Dateien aus externen Quellen beim Herunterladen, Öffnen oder Ausführen durchführen.'),
  ('L2', NULL, 'Level 2 – Fortgeschritten (110 Praktiken = NIST 800-171)', NULL, 'Schutz kontrollierter nicht klassifizierter Informationen (CUI). Selbstbewertung für nicht priorisierte CUI; Bewertung durch eine externe C3PAO für priorisierte CUI. Alle drei Jahre.'),
  ('L2-NOTE', NULL, 'Praktiken des Levels 2', NULL, 'Es gelten alle 110 Anforderungen aus NIST 800-171 Rev. 3. Den vollständigen Satz enthält der Katalog "nist_800_171_r3"; dieses Level übernimmt ihn 1:1.'),
  ('L3', NULL, 'Level 3 – Experte (110 + erweiterte Anforderungen aus NIST 800-172)', NULL, 'Schutz kontrollierter nicht klassifizierter Informationen (CUI) vor APTs. Behördlich geführte Bewertung durch DIBCAC. Erforderlich für Verteidigungsprogramme höchster Priorität.'),
  ('L3-AC.L3-3.1.2e', NULL, 'Beschränkung nicht organisationseigener Ressourcen', NULL, 'Den Zugriff auf Systeme und Systemkomponenten auf Informationsressourcen beschränken, die der Organisation gehören oder von ihr bereitgestellt bzw. ausgegeben werden.'),
  ('L3-AT.L3-3.2.1e', NULL, 'Sensibilisierung für fortgeschrittene Bedrohungen', NULL, 'Vertiefte Schulungen und Sensibilisierung zu aktuellen Cybersicherheitsbedrohungen und APT-Taktiken anbieten.'),
  ('L3-IR.L3-3.6.1e', NULL, 'Security Operations Center', NULL, 'Eine rund um die Uhr (24/7) arbeitende Fähigkeit eines Security Operations Centers (SOC) aufbauen und aufrechterhalten.'),
  ('L3-IR.L3-3.6.2e', NULL, 'Team zur Reaktion auf Cybervorfälle', NULL, 'Ein Team zur Reaktion auf Cybervorfälle aufbauen und aufrechterhalten, das von der Organisation innerhalb von 24 Stunden eingesetzt werden kann.'),
  ('L3-RA.L3-3.11.1e', NULL, 'Bedrohungsorientierte Risikobeurteilung', NULL, 'Threat Intelligence nutzen, um die Entwicklung der System- und Sicherheitsarchitekturen, die Auswahl von Sicherheitslösungen, die Überwachung, die Bedrohungssuche (Threat Hunting) sowie Reaktions- und Wiederherstellungsaktivitäten zu unterstützen.'),
  ('L3-RA.L3-3.11.6e', NULL, 'Reaktion auf Lieferkettenrisiken', NULL, 'Lieferkettenrisiken im Zusammenhang mit Systemen und Systemkomponenten der Organisation beurteilen, behandeln und überwachen.'),
  ('L3-SI.L3-3.14.6e', NULL, 'Threat-Hunting-Aktivitäten', NULL, 'Aktivitäten zur Bedrohungssuche (Threat Hunting) fortlaufend oder bei entsprechenden Hinweisen durchführen.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'cmmc_v2'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations

-- >>> [OP-492] translations for "nist_800_171_r3" — generated from sql/catalog-i18n/nist_800_171_r3.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('03.01', NULL, 'Zugriffssteuerung (AC)', NULL, 'Familie zu Kontenverwaltung, Durchsetzung von Zugriffsrechten, Funktionstrennung, minimalen Rechten sowie Fern- und Mobilzugriff.'),
  ('03.01.01', NULL, 'Kontenverwaltung', NULL, 'Kontotypen festlegen, Kontoverantwortliche benennen, Genehmigungen für die Kontoerstellung verlangen, die Kontonutzung überwachen und Konten innerhalb festgelegter Fristen deaktivieren.'),
  ('03.01.02', NULL, 'Durchsetzung von Zugriffsrechten', NULL, 'Genehmigte Berechtigungen für den logischen Zugriff auf kontrollierte nicht klassifizierte Informationen (CUI) und Systemressourcen gemäß den geltenden Richtlinien zur Zugriffssteuerung durchsetzen.'),
  ('03.01.05', NULL, 'Minimale Rechte', NULL, 'Das Prinzip der minimalen Rechte anwenden, auch für bestimmte Sicherheitsfunktionen und privilegierte Konten.'),
  ('03.01.06', NULL, 'Minimale Rechte – privilegierte Konten', NULL, 'Die Nutzung privilegierter Konten im System autorisieren und dokumentieren.'),
  ('03.01.07', NULL, 'Minimale Rechte – privilegierte Funktionen', NULL, 'Verhindern, dass nicht privilegierte Benutzer privilegierte Funktionen ausführen; die Ausführung solcher Funktionen in Audit-Protokollen erfassen.'),
  ('03.01.10', NULL, 'Gerätesperre', NULL, 'Weiteren Zugriff auf das System verhindern, indem nach einer festgelegten Inaktivitätsdauer eine Gerätesperre aktiviert wird.'),
  ('03.01.12', NULL, 'Fernzugriff', NULL, 'Für jede Art von Fernzugriff Nutzungsbeschränkungen, Konfigurations- und Verbindungsanforderungen sowie Umsetzungshinweise festlegen; Fernzugriffe vor dem Zulassen solcher Verbindungen autorisieren.'),
  ('03.01.16', NULL, 'Drahtloser Zugriff', NULL, 'Nutzungsbeschränkungen sowie Konfigurations- und Verbindungsanforderungen für drahtlosen Zugriff festlegen; drahtlosen Zugriff vor dem Zulassen solcher Verbindungen autorisieren und durch Authentisierung und Verschlüsselung schützen.'),
  ('03.02', NULL, 'Sensibilisierung und Schulung (AT)', NULL, 'Familie zu grundlegenden Sicherheitsschulungen, rollenbasierten Schulungen und Sensibilisierung für Innentäter-Bedrohungen.'),
  ('03.02.01', NULL, 'Grundlegende Schulung und Sensibilisierung', NULL, 'Systembenutzern grundlegende Sicherheitsschulungen zu Anzeichen für Innentäter-Bedrohungen, Social Engineering und Social Mining anbieten.'),
  ('03.02.02', NULL, 'Rollenbasierte Schulung', NULL, 'Personal mit zugewiesenen Sicherheitsrollen und -verantwortlichkeiten rollenbasierte Sicherheitsschulungen anbieten.'),
  ('03.03', NULL, 'Audit und Nachvollziehbarkeit (AU)', NULL, 'Ereignisprotokollierung, Inhalt von Audit-Datensätzen, Auswertung und Schutz von Protokollen.'),
  ('03.03.01', NULL, 'Ereignisprotokollierung', NULL, 'Die Ereignistypen festlegen, die im System protokolliert werden sollen.'),
  ('03.03.03', NULL, 'Erzeugung von Audit-Datensätzen', NULL, 'Audit-Datensätze erzeugen, aus denen hervorgeht, welche Art von Ereignis wann und wo aufgetreten ist, welche Quelle und welches Ergebnis es hatte und welche Subjekte bzw. Objekte beteiligt waren.'),
  ('03.03.04', NULL, 'Reaktion auf Fehler bei der Audit-Protokollierung', NULL, 'Bei einem Fehler im Audit-Protokollierungsprozess festgelegte Personen innerhalb einer festgelegten Frist alarmieren.'),
  ('03.03.05', NULL, 'Prüfung, Analyse und Berichterstattung von Audit-Datensätzen', NULL, 'Audit-Datensätze des Systems fortlaufend auf Anzeichen unangemessener oder ungewöhnlicher Aktivitäten prüfen und analysieren.'),
  ('03.04', NULL, 'Konfigurationsmanagement (CM)', NULL, 'Basiskonfigurationen, Änderungssteuerung, minimale Funktionalität und Inventar der Systemkomponenten.'),
  ('03.04.01', NULL, 'Basiskonfiguration', NULL, 'Eine aktuelle Basiskonfiguration des Systems entwickeln, dokumentieren und unter Konfigurationskontrolle pflegen.'),
  ('03.04.02', NULL, 'Konfigurationseinstellungen', NULL, 'Festgelegte Konfigurationseinstellungen für das System definieren, dokumentieren und umsetzen, die den restriktivsten mit den betrieblichen Anforderungen vereinbaren Modus widerspiegeln.'),
  ('03.04.06', NULL, 'Minimale Funktionalität', NULL, 'Das System so konfigurieren, dass es nur die für die Aufgaben und Funktionen der Organisation wesentlichen Fähigkeiten bereitstellt.'),
  ('03.04.10', NULL, 'Inventar der Systemkomponenten', NULL, 'Ein Inventar der Systemkomponenten erstellen und dokumentieren, das das aktuelle System zutreffend abbildet.'),
  ('03.05', NULL, 'Identifizierung und Authentisierung (IA)', NULL, 'Identifizierung, Authentisierung, MFA, wiederholungsresistente Authentisierung und Passwortkomplexität.'),
  ('03.05.01', NULL, 'Identifizierung, Authentisierung und erneute Authentisierung von Benutzern', NULL, 'Benutzer eindeutig identifizieren und authentisieren und eine erneute Authentisierung verlangen, wenn festgelegte Umstände oder Situationen dies erfordern.'),
  ('03.05.03', NULL, 'Multi-Faktor-Authentisierung', NULL, 'Multi-Faktor-Authentisierung für den Zugriff auf privilegierte Konten, für den Netzwerkzugriff auf nicht privilegierte Konten und für den Zugriff auf CUI einsetzen.'),
  ('03.05.04', NULL, 'Wiederholungsresistente Authentisierung', NULL, 'Gegen Replay-Angriffe resistente Authentisierungsmechanismen für den Zugriff auf privilegierte Konten und auf CUI einsetzen.'),
  ('03.05.07', NULL, 'Passwortverwaltung', NULL, 'Bei passwortbasierter Authentisierung bestimmte Zusammensetzungs- und Komplexitätsregeln sowie Beschränkungen der Passwort-Gültigkeitsdauer durchsetzen.'),
  ('03.06', NULL, 'Reaktion auf Sicherheitsvorfälle (IR)', NULL, 'Behandlung, Überwachung und Meldung von Sicherheitsvorfällen sowie Schulung und Test der Vorfallreaktion.'),
  ('03.06.01', NULL, 'Behandlung von Sicherheitsvorfällen', NULL, 'Eine Fähigkeit zur Behandlung von Sicherheitsvorfällen einrichten, die Vorbereitung, Erkennung und Analyse, Eindämmung, Beseitigung und Wiederherstellung umfasst.'),
  ('03.06.02', NULL, 'Überwachung und Meldung von Sicherheitsvorfällen sowie Unterstützung bei der Reaktion', NULL, 'Sicherheitsvorfälle nachverfolgen und dokumentieren, an die zuständigen Stellen melden und Unterstützung bei der Reaktion auf Sicherheitsvorfälle leisten.'),
  ('03.06.03', NULL, 'Test der Vorfallreaktion', NULL, 'Die Wirksamkeit der Fähigkeit zur Reaktion auf Sicherheitsvorfälle für das System testen.'),
  ('03.07', NULL, 'Wartung (MA)', NULL, 'Systemwartung, kontrollierte Wartung, Fernwartung und Wartungspersonal.'),
  ('03.07.04', NULL, 'Wartungswerkzeuge', NULL, 'Die Nutzung von Werkzeugen zur Systemwartung genehmigen, kontrollieren und überwachen.'),
  ('03.07.05', NULL, 'Fernwartung', NULL, 'Wartungs- und Diagnosetätigkeiten aus der Ferne genehmigen und überwachen.'),
  ('03.08', NULL, 'Schutz von Datenträgern (MP)', NULL, 'Zugriff auf Datenträger, Kennzeichnung, Aufbewahrung, Transport, Bereinigung und Nutzungsbeschränkungen für Datenträger.'),
  ('03.08.03', NULL, 'Bereinigung von Datenträgern', NULL, 'Systemdatenträger, die CUI enthalten, vor der Entsorgung, vor der Abgabe außerhalb der Kontrolle der Organisation oder vor der Freigabe zur Wiederverwendung bereinigen.'),
  ('03.08.04', NULL, 'Kennzeichnung von Datenträgern', NULL, 'Systemdatenträger, die CUI enthalten, kennzeichnen, um Verbreitungsbeschränkungen, Handhabungshinweise und geltende Sicherheitskennzeichnungen anzugeben.'),
  ('03.08.06', NULL, 'Transport von Datenträgern', NULL, 'Systemdatenträger, die CUI enthalten, beim Transport außerhalb kontrollierter Bereiche schützen und kontrollieren.'),
  ('03.09', NULL, 'Personelle Sicherheit (PS)', NULL, 'Sicherheitsüberprüfung von Personal sowie Beendigung und Wechsel von Beschäftigungsverhältnissen.'),
  ('03.09.01', NULL, 'Sicherheitsüberprüfung von Personal', NULL, 'Personen vor der Autorisierung des Zugriffs auf Systeme, die CUI enthalten, überprüfen.'),
  ('03.09.02', NULL, 'Beendigung und Wechsel von Beschäftigungsverhältnissen', NULL, 'Bei Beendigung eines Beschäftigungsverhältnisses oder bei Versetzung sicherstellen, dass der Zugriff auf CUI entzogen wird.'),
  ('03.10', NULL, 'Physischer Schutz (PE)', NULL, 'Autorisierung, Steuerung und Überwachung des physischen Zugangs, Besucherkontrolle sowie Anlieferung und Abtransport von Geräten.'),
  ('03.10.01', NULL, 'Autorisierungen für physischen Zugang', NULL, 'Eine Liste der Personen mit autorisiertem Zugang zu Einrichtungen, in denen CUI verarbeitet werden, erstellen, genehmigen und pflegen.'),
  ('03.10.02', NULL, 'Überwachung des physischen Zugangs', NULL, 'Den physischen Zugang zu Einrichtungen überwachen sowie physische Sicherheitsvorfälle erkennen und darauf reagieren.'),
  ('03.10.07', NULL, 'Steuerung des physischen Zugangs', NULL, 'Autorisierungen für den physischen Zugang an den Ein- und Ausgängen von Einrichtungen, in denen CUI verarbeitet werden, durchsetzen.'),
  ('03.11', NULL, 'Risikobeurteilung (RA)', NULL, 'Risikobeurteilung sowie Überwachung und Scannen auf Schwachstellen.'),
  ('03.11.01', NULL, 'Risikobeurteilung', NULL, 'Das Risiko für den Betrieb, die Werte und die Personen der Organisation, das aus der Verarbeitung von CUI entsteht, regelmäßig beurteilen.'),
  ('03.11.02', NULL, 'Überwachung und Scannen auf Schwachstellen', NULL, 'Das System und die darauf betriebenen Anwendungen regelmäßig und beim Bekanntwerden neuer Schwachstellen auf Schwachstellen überwachen und scannen.'),
  ('03.12', NULL, 'Sicherheitsbewertung und Überwachung (CA)', NULL, 'Bewertung von Sicherheitsmaßnahmen, Maßnahmen- und Meilensteinplan (POA&M) und Systemsicherheitspläne.'),
  ('03.12.01', NULL, 'Sicherheitsbewertung', NULL, 'Die Sicherheitsmaßnahmen des Systems regelmäßig bewerten, um festzustellen, ob sie in ihrer Anwendung wirksam sind.'),
  ('03.12.02', NULL, 'Maßnahmen- und Meilensteinplan', NULL, 'Einen Maßnahmen- und Meilensteinplan (POA&M) für das System erstellen und aktualisieren.'),
  ('03.12.04', NULL, 'Systemsicherheitsplan', NULL, 'Einen Systemsicherheitsplan entwickeln, dokumentieren und regelmäßig aktualisieren, der die Systemgrenze, die Betriebsumgebung, die Sicherheitsanforderungen und die umgesetzten Maßnahmen beschreibt.'),
  ('03.13', NULL, 'System- und Kommunikationsschutz (SC)', NULL, 'Schutz der Netzgrenzen, Übertragungssicherheit, Verwaltung kryptografischer Schlüssel und Schutz vor Denial-of-Service-Angriffen.'),
  ('03.13.01', NULL, 'Schutz der Netzgrenzen', NULL, 'Die Kommunikation an der externen Grenze des Systems und an wichtigen internen Grenzen überwachen, steuern und schützen.'),
  ('03.13.05', NULL, 'Netzwerkkommunikation: standardmäßig verweigern, ausnahmsweise erlauben', NULL, 'Netzwerkverkehr standardmäßig verweigern und nur im Ausnahmefall zulassen.'),
  ('03.13.08', NULL, 'Vertraulichkeit bei Übertragung und Speicherung', NULL, 'Kryptografische Mechanismen einsetzen, um die unbefugte Offenlegung von CUI bei der Übertragung und im gespeicherten Zustand zu verhindern.'),
  ('03.13.10', NULL, 'Erzeugung und Verwaltung kryptografischer Schlüssel', NULL, 'Kryptografische Schlüssel für die im System eingesetzte Kryptografie erzeugen und verwalten.'),
  ('03.13.11', NULL, 'Kryptografischer Schutz', NULL, 'Festgelegte Arten von Kryptografie einsetzen, um die Vertraulichkeit von CUI zu schützen.'),
  ('03.14', NULL, 'System- und Informationsintegrität (SI)', NULL, 'Behebung von Fehlern, Schutz vor Schadcode, Systemüberwachung sowie Sicherheitswarnungen und -hinweise.'),
  ('03.14.01', NULL, 'Behebung von Fehlern', NULL, 'Systemfehler zeitnah identifizieren, melden und beheben.'),
  ('03.14.02', NULL, 'Schutz vor Schadcode', NULL, 'An festgelegten Stellen innerhalb des Systems Schutz vor Schadcode bereitstellen.'),
  ('03.14.03', NULL, 'Sicherheitswarnungen, -hinweise und -anweisungen', NULL, 'Sicherheitswarnungen, -hinweise und -anweisungen externer Organisationen zum System fortlaufend empfangen.'),
  ('03.14.06', NULL, 'Systemüberwachung', NULL, 'Das System überwachen, um Angriffe und Anzeichen möglicher Angriffe zu erkennen.'),
  ('03.15', NULL, 'Planung (PL)', NULL, 'Richtlinien und Verfahren, System-Sicherheits- und Datenschutzpläne sowie Verhaltensregeln.'),
  ('03.15.01', NULL, 'Richtlinien und Verfahren', NULL, 'Für jede Sicherheitsfamilie Richtlinien und Verfahren entwickeln, dokumentieren und an festgelegte Personen verteilen.'),
  ('03.15.02', NULL, 'Systemsicherheitsplan', NULL, 'Den Systemsicherheitsplan für das System erstellen und aktualisieren.'),
  ('03.15.03', NULL, 'Verhaltensregeln', NULL, 'Regeln festlegen, die die Verantwortlichkeiten und das erwartete Verhalten beschreiben, und sie den Personen bereitstellen, die Zugriff auf das System benötigen.'),
  ('03.16', NULL, 'Beschaffung von Systemen und Dienstleistungen (SA)', NULL, 'Beschaffungsprozess, externe Systemdienste und Lebenszyklus der Systementwicklung.'),
  ('03.16.01', NULL, 'Externe Systemdienste', NULL, 'Von externen Dienstleistern verlangen, dieselben Sicherheitsanforderungen zu erfüllen, die für die Organisation gelten.'),
  ('03.16.02', NULL, 'Beschaffungsprozess', NULL, 'Festgelegte Anforderungen, Beschreibungen und Kriterien ausdrücklich in den Beschaffungsvertrag für das System, die Systemkomponente oder den Systemdienst aufnehmen.'),
  ('03.17', NULL, 'Risikomanagement in der Lieferkette (SR)', NULL, 'Plan, Maßnahmen und Prozesse für das Risikomanagement in der Lieferkette.'),
  ('03.17.01', NULL, 'Plan für das Risikomanagement in der Lieferkette', NULL, 'Einen Plan zur Steuerung der Lieferkettenrisiken im Zusammenhang mit dem System entwickeln und umsetzen.'),
  ('03.17.02', NULL, 'Beschaffungsstrategien, -instrumente und -methoden', NULL, 'Beschaffungsstrategien, vertragliche Instrumente und Beschaffungsmethoden einsetzen, um Lieferkettenrisiken zu identifizieren, sich davor zu schützen und sie zu mindern.'),
  ('03.17.03', NULL, 'Anforderungen und Prozesse für die Lieferkette', NULL, 'Anforderungen und Prozesse für das Risikomanagement in der Lieferkette festlegen, einschließlich eines Prozesses zur Identifizierung von Lieferanten und zur Bewertung der Sicherheit der von ihnen bereitgestellten Produkte, Dienstleistungen und Informationen.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'nist_800_171_r3'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
