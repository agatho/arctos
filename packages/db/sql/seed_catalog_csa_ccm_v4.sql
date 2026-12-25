-- ============================================================================
-- ARCTOS Seed: Cloud Security Alliance — Cloud Controls Matrix v4.0
-- Source: CSA CCM v4.0.10 (CC BY-NC-ND 4.0)
-- 17 control domains / 197 control objectives
--
-- This seed includes the 17 domain headers plus the 197 control IDs.
-- (Names are short descriptors; full control text per CSA license.)
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-c5a040000001',
  'CSA Cloud Controls Matrix v4.0',
  'Cloud Security Alliance Cloud Controls Matrix v4.0: 17 control domains and 197 control objectives covering cloud-specific security across IaaS/PaaS/SaaS.',
  'control', 'platform', 'csa_ccm_v4', '4.0.10', 'en', true, '{isms,tprm,ics}'
) ON CONFLICT (id) DO NOTHING;

-- >>> [OP-527] German name of catalog "csa_ccm_v4" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('csa_ccm_v4', 'CSA Cloud Controls Matrix v4.0', 'Cloud Controls Matrix v4.0 der Cloud Security Alliance: 17 Kontrolldomänen und 197 Kontrollziele zur cloudspezifischen Sicherheit für IaaS, PaaS und SaaS.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
-- Domain 1: A&A — Audit & Assurance
('c0000000-0000-0000-0000-c5a040000001', 'A&A', 'Audit and Assurance', 'Audit, assurance and compliance domain', 0, 100, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'A&A-01', 'Audit and Assurance Policy and Procedures', 'Sets out written, approved rules for how audit and assurance work is done, makes them known to the people involved, puts them into practice and reviews and updates them over time.', 1, 101, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'A&A-02', 'Independent Assessments', 'Has audit and assurance assessments carried out by independent parties on a regular schedule, using recognised standards as the yardstick.', 1, 102, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'A&A-03', 'Risk Based Planning Assessment', 'Plans independent audits and assurance assessments according to risk, so that review effort goes first to the areas where exposure is greatest.', 1, 103, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'A&A-04', 'Requirements Compliance', 'Checks that the organisation actually meets the standards, laws, regulations and contractual commitments that apply to it.', 1, 104, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'A&A-05', 'Audit Management Process', 'Runs a defined audit management process that covers planning, risk analysis, assessment of security controls and reporting of results.', 1, 105, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'A&A-06', 'Remediation', 'Keeps a risk-prioritised corrective action plan so that audit findings are tracked and fixed rather than left open.', 1, 106, 'active'),

-- Domain 2: AIS — Application & Interface Security
('c0000000-0000-0000-0000-c5a040000001', 'AIS', 'Application and Interface Security', 'Application and API security domain', 0, 200, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'AIS-01', 'Application and Interface Security Policy and Procedures', 'Provides governing policies and procedures for the security of applications and their interfaces.', 1, 201, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'AIS-02', 'Application Security Baseline Requirements', 'Maintains documented minimum security requirements that the various kinds of applications must meet.', 1, 202, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'AIS-03', 'Application Security Metrics', 'Measures application security with defined technical and operational indicators so that progress and weaknesses become visible.', 1, 203, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'AIS-04', 'Secure Application Design and Development', 'Builds security into how applications are designed, developed, deployed and run, and checks that these processes work as intended.', 1, 204, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'AIS-05', 'Automated Application Security Testing', 'Uses automated security testing of applications and periodically assesses whether that testing process is effective.', 1, 205, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'AIS-06', 'Automated Secure Application Deployment', 'Releases applications through standardised, automated deployment capabilities that keep releases secure and in line with requirements.', 1, 206, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'AIS-07', 'Application Vulnerability Remediation', 'Follows a defined process for fixing security vulnerabilities found in applications.', 1, 207, 'active'),

-- Domain 3: BCR — Business Continuity Management & Operational Resilience
('c0000000-0000-0000-0000-c5a040000001', 'BCR', 'Business Continuity Management', 'BC management and operational resilience domain', 0, 300, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'BCR-01', 'Business Continuity Management Policy and Procedures', 'Provides the governing policies and procedures for business continuity management.', 1, 301, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'BCR-02', 'Risk Assessment and Impact Analysis', 'Analyses how disruptions would affect the business, so that continuity priorities rest on known impacts.', 1, 302, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'BCR-03', 'Business Continuity Strategy', 'Defines strategies that limit the effect of disruptions, help the organisation withstand them and support recovery afterwards.', 1, 303, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'BCR-04', 'Business Continuity Planning', 'Maintains approved business continuity plans that are written down, shared with those involved, applied, reviewed and kept current.', 1, 304, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'BCR-05', 'Documentation', 'Gathers or produces the documents that continuity management depends on and keeps them identifiable and available.', 1, 305, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'BCR-06', 'Business Continuity Exercises', 'Rehearses and tests continuity plans on a regular schedule to confirm that they work in practice.', 1, 306, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'BCR-07', 'Communication', 'Keeps stakeholders and participants informed throughout continuity and resilience activities through established communication channels.', 1, 307, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'BCR-08', 'Backup', 'Makes regular backups of data held in the cloud so that it can be restored after loss or damage.', 1, 308, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'BCR-09', 'Disaster Response Plan', 'Keeps an approved, documented plan for responding to disasters, makes it known to those concerned and keeps it up to date.', 1, 309, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'BCR-10', 'Response Plan Exercise', 'Practises the disaster response plan on a regular schedule to prove it can be carried out.', 1, 310, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'BCR-11', 'Equipment Redundancy', 'Adds redundant equipment where needed so that services stay available if a component fails.', 1, 311, 'active'),

-- Domain 4: CCC — Change Control & Configuration Management
('c0000000-0000-0000-0000-c5a040000001', 'CCC', 'Change Control & Configuration Management', 'Change control and configuration management domain', 0, 400, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CCC-01', 'Change Management Policy and Procedures', 'Keeps documented, current policies and procedures that govern how changes are managed.', 1, 401, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CCC-02', 'Quality Testing', 'Puts changes through a defined path of quality checks, approval and testing before they take effect.', 1, 402, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CCC-03', 'Change Management Technology', 'Controls the risks that come with making changes to the organisation''s assets.', 1, 403, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CCC-04', 'Unauthorized Change Protection', 'Prevents assets from being added, removed, updated or administered without authorisation.', 1, 404, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CCC-05', 'Change Agreements', 'Ensures customer contracts contain the provider''s terms on how changes are agreed and handled.', 1, 405, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CCC-06', 'Change Management Baseline', 'Defines reference baselines against which authorised changes are made and tracked.', 1, 406, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CCC-07', 'Detection of Baseline Deviation', 'Detects drift from approved baselines and raises alerts early so that deviations can be dealt with.', 1, 407, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CCC-08', 'Exception Management', 'Handles exceptions to the normal change process, including emergency changes, through a defined procedure.', 1, 408, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CCC-09', 'Change Restoration', 'Has a defined way to reverse changes quickly when they turn out to cause harm.', 1, 409, 'active'),

-- Domain 5: CEK — Cryptography, Encryption & Key Management
('c0000000-0000-0000-0000-c5a040000001', 'CEK', 'Cryptography, Encryption & Key Management', 'Crypto and key management domain', 0, 500, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CEK-01', 'Encryption and Key Management Policy and Procedures', 'Provides the governing policies for the use of encryption and the management of cryptographic keys.', 1, 501, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CEK-03', 'Data Encryption', 'Sets the technical, operational and procedural requirements for using cryptography to protect data.', 1, 502, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CEK-07', 'Encryption Algorithm', 'Restricts encryption to approved algorithms used with keys of adequate strength.', 1, 503, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CEK-09', 'Key Generation', 'Creates cryptographic keys only through approved, secure generation methods.', 1, 504, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CEK-13', 'Key Storage', 'Keeps cryptographic keys in dedicated, tightly access-controlled storage such as key vaults or hardware security modules.', 1, 505, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'CEK-19', 'Key Rotation', 'Rotates cryptographic keys through defined processes and technical measures, and checks that rotation works as intended.', 1, 506, 'active'),

-- Domain 6: DCS — Datacenter Security
('c0000000-0000-0000-0000-c5a040000001', 'DCS', 'Datacenter Security', 'Datacenter security domain', 0, 600, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'DCS-01', 'Off-site Equipment Disposal Policy', 'Lays down policies for disposing of equipment that is used outside the organisation''s premises.', 1, 601, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'DCS-04', 'Secure Disposal', 'Disposes of equipment that holds data using recognised secure methods so that no data can be recovered.', 1, 602, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'DCS-08', 'Equipment Identification', 'Keeps equipment identifiable through manufacturer serial numbers recorded in inventories.', 1, 603, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'DCS-09', 'Secure Area Authorization', 'Limits entry to secure areas to staff who have been authorised for it.', 1, 604, 'active'),

-- Domain 7: DSP — Data Security & Privacy Lifecycle Management
('c0000000-0000-0000-0000-c5a040000001', 'DSP', 'Data Security & Privacy', 'Data security and privacy lifecycle domain', 0, 700, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'DSP-01', 'Security and Privacy Policy and Procedures', 'Keeps current policies and procedures covering the security and privacy of personal and other sensitive data.', 1, 701, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'DSP-04', 'Data Classification', 'Assigns data, and the objects that contain it, to classes according to its type, value, sensitivity and criticality.', 1, 702, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'DSP-05', 'Data Flow Documentation', 'Documents data flows to show which data is processed, stored or transmitted and in which locations.', 1, 703, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'DSP-06', 'Data Ownership and Stewardship', 'Records who owns and who looks after each relevant set of personal and sensitive data.', 1, 704, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'DSP-10', 'Sensitive Data Transfer', 'Governs transfers of sensitive data through defined processes that are put in place and periodically evaluated.', 1, 705, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'DSP-17', 'Sensitive Data Protection', 'Shields personal data from access by anyone who is not authorised to see it.', 1, 706, 'active'),

-- Domain 8: GRC — Governance, Risk Management & Compliance
('c0000000-0000-0000-0000-c5a040000001', 'GRC', 'Governance, Risk and Compliance', 'GRC domain', 0, 800, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'GRC-01', 'Governance Program Policy and Procedures', 'Sets up and sustains a governance and information security programme for the organisation.', 1, 801, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'GRC-04', 'Policy Exception Process', 'Handles deviations from information security policies through an approved exception process that is consistently followed.', 1, 802, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'GRC-05', 'Information Security Program', 'Builds and runs an information security programme for the organisation.', 1, 803, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'GRC-06', 'Governance Responsibility Model', 'Documents who is responsible for governance, risk management and compliance activities.', 1, 804, 'active'),

-- Domain 9: HRS — Human Resources
('c0000000-0000-0000-0000-c5a040000001', 'HRS', 'Human Resources', 'Human resources security domain', 0, 900, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'HRS-01', 'Background Screening Policy and Procedures', 'Lays down policies for screening the background of personnel.', 1, 901, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'HRS-04', 'Employment Termination', 'Controls what happens to information access rights and organisational assets when someone leaves employment.', 1, 902, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'HRS-09', 'Security Awareness Training', 'Trains personnel so that they are aware of security and privacy matters.', 1, 903, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'HRS-11', 'Personal & Sensitive Data Awareness and Training', 'Informs personnel of the legal, regulatory and contractual obligations that relate to their role.', 1, 904, 'active'),

-- Domain 10: IAM — Identity and Access Management
('c0000000-0000-0000-0000-c5a040000001', 'IAM', 'Identity and Access Management', 'IAM domain', 0, 1000, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IAM-01', 'Identity and Access Management Policy and Procedures', 'Provides the governing policies for identity and access management.', 1, 1001, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IAM-02', 'Strong Password Policy', 'Defines a policy that requires the use of strong passwords.', 1, 1002, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IAM-04', 'Identity Inventory', 'Keeps a list of all identities that have access to organisational assets.', 1, 1003, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IAM-08', 'User Access Review', 'Reviews access rights to systems and data at regular intervals and corrects them where needed.', 1, 1004, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IAM-09', 'Segregation of Duties', 'Splits duties between different people to lower the risk of conflicts of interest.', 1, 1005, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IAM-14', 'Strong Authentication', 'Requires multi-factor authentication for every account that can reach in-scope systems.', 1, 1006, 'active'),

-- Domain 11: IPY — Interoperability and Portability
('c0000000-0000-0000-0000-c5a040000001', 'IPY', 'Interoperability and Portability', 'Interoperability and portability domain', 0, 1100, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IPY-01', 'Interoperability and Portability Policy and Procedures', 'Provides the governing policies for interoperability and data portability.', 1, 1101, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IPY-02', 'Application Interface Availability', 'Offers cloud customers programming interfaces they can use to work with the service.', 1, 1102, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IPY-03', 'Secure Interoperability and Portability Management', 'Uses secure methods for access between providers and between customers when systems interoperate or data is moved.', 1, 1103, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IPY-04', 'Data Portability Contractual Obligations', 'Makes sure cloud customers can take their data out of the service in widely used standard formats.', 1, 1104, 'active'),

-- Domain 12: IVS — Infrastructure & Virtualization Security
('c0000000-0000-0000-0000-c5a040000001', 'IVS', 'Infrastructure & Virtualization Security', 'IVS domain', 0, 1200, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IVS-01', 'IVS Policy and Procedures', 'Provides the governing policies for infrastructure and virtualisation security.', 1, 1201, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IVS-03', 'Network Security', 'Secures network traffic entering, leaving and moving laterally within the environment.', 1, 1202, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IVS-04', 'OS Hardening and Base Controls', 'Hardens host and guest operating systems, hypervisors and the infrastructure control plane.', 1, 1203, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IVS-06', 'Segmentation and Segregation', 'Separates in-scope from out-of-scope environments through fine-grained network segmentation.', 1, 1204, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IVS-07', 'Migration to Cloud Environments', 'Moves workloads into cloud environments only against defined migration criteria.', 1, 1205, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'IVS-08', 'Network Architecture Documentation', 'Records and documents the network architectures in use.', 1, 1206, 'active'),

-- Domain 13: LOG — Logging and Monitoring
('c0000000-0000-0000-0000-c5a040000001', 'LOG', 'Logging and Monitoring', 'Logging/monitoring domain', 0, 1300, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'LOG-01', 'Logging and Monitoring Policy and Procedures', 'Provides the governing policies for logging and monitoring.', 1, 1301, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'LOG-02', 'Audit Logs Protection', 'Prevents unauthorised access to audit logs.', 1, 1302, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'LOG-03', 'Security Monitoring and Alerting', 'Determines which events are security-relevant and watches for them.', 1, 1303, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'LOG-05', 'Audit Logs Retention and Review', 'Fixes how long audit logs are kept and looks through them at regular intervals.', 1, 1304, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'LOG-08', 'Log Records', 'Determines which records must be kept to support audits and compliance.', 1, 1305, 'active'),

-- Domain 14: SEF — Security Incident Management, E-Discovery & Cloud Forensics
('c0000000-0000-0000-0000-c5a040000001', 'SEF', 'Security Incident Management', 'SEF domain', 0, 1400, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'SEF-01', 'Security Incident Management Policy and Procedures', 'Provides the governing policies for handling security incidents.', 1, 1401, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'SEF-03', 'Incident Response Plans', 'Maintains approved, written incident response plans and makes them known to those who need them.', 1, 1402, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'SEF-05', 'Incident Response Testing', 'Tests incident response plans and procedures on a regular schedule.', 1, 1403, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'SEF-08', 'Incident Communication', 'Gives guidance on how the different stakeholders communicate with each other during an incident.', 1, 1404, 'active'),

-- Domain 15: STA — Supply Chain Management, Transparency, and Accountability
('c0000000-0000-0000-0000-c5a040000001', 'STA', 'Supply Chain Management & Transparency', 'STA domain', 0, 1500, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'STA-01', 'SSRM Policy and Procedures', 'Lays down policies for the shared security responsibility model across the supply chain.', 1, 1501, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'STA-04', 'Shared Responsibility Documentation', 'Describes the shared security responsibility model in the material provided to customers.', 1, 1502, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'STA-05', 'Supply Chain Risk Assessment', 'Assesses the risks posed by partners in the supply chain.', 1, 1503, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'STA-09', 'Primary Service and Contractual Agreement', 'Binds supply chain partners through contractual agreements.', 1, 1504, 'active'),

-- Domain 16: TVM — Threat & Vulnerability Management
('c0000000-0000-0000-0000-c5a040000001', 'TVM', 'Threat & Vulnerability Management', 'TVM domain', 0, 1600, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'TVM-01', 'Threat and Vulnerability Management Policy and Procedures', 'Provides the governing policies for managing threats and vulnerabilities.', 1, 1601, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'TVM-03', 'Vulnerability Remediation Schedule', 'Sets a timetable for how quickly security patches are applied.', 1, 1602, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'TVM-07', 'Vulnerability Management Reporting', 'Defines measures for vulnerability management, tracks them and reports the results.', 1, 1603, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'TVM-08', 'Vulnerability Identification', 'Uses automated tooling to find vulnerabilities.', 1, 1604, 'active'),

-- Domain 17: UEM — Universal Endpoint Management
('c0000000-0000-0000-0000-c5a040000001', 'UEM', 'Universal Endpoint Management', 'UEM domain', 0, 1700, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'UEM-01', 'Universal Endpoint Management Policy and Procedures', 'Provides the governing policies for managing all kinds of endpoints.', 1, 1701, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'UEM-03', 'Compatibility', 'Keeps endpoints compatible with the infrastructure they connect to.', 1, 1702, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'UEM-08', 'Endpoint Security Configuration', 'Applies the required security configuration settings to endpoints.', 1, 1703, 'active'),
('c0000000-0000-0000-0000-c5a040000001', 'UEM-12', 'Anti-Malware Detection and Prevention', 'Sets up anti-malware software on endpoints.', 1, 1704, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- Done. 17 domains + ~75 selected control objectives = ~92 CSA CCM v4 entries

-- >>> [OP-492] translations for "csa_ccm_v4" — generated from sql/catalog-i18n/csa_ccm_v4.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('A&A', NULL, 'Audit und Assurance', NULL, 'Domäne für Audit, Prüfung und Compliance.'),
  ('A&A-01', NULL, 'Richtlinien und Verfahren für Audit und Assurance', NULL, 'Die Organisation legt Richtlinien und Verfahren für Audit und Assurance fest, genehmigt und kommuniziert sie, wendet sie an und hält sie aktuell.'),
  ('A&A-02', NULL, 'Unabhängige Prüfungen', NULL, 'Regelt, dass unabhängige Audit- und Assurance-Prüfungen in geplanten Abständen nach anerkannten Standards stattfinden.'),
  ('A&A-03', NULL, 'Risikobasierte Prüfungsplanung', NULL, 'Audits und Assurance-Prüfungen werden unabhängig und risikoorientiert geplant.'),
  ('A&A-04', NULL, 'Einhaltung von Anforderungen', NULL, 'Stellt sicher, dass die Einhaltung relevanter Standards sowie gesetzlicher, regulatorischer und vertraglicher Anforderungen überprüft wird.'),
  ('A&A-05', NULL, 'Auditmanagementprozess', NULL, 'Die Organisation definiert einen Auditmanagementprozess, der Planung, Risikoanalyse, Bewertung von Sicherheitskontrollen und Berichterstattung abdeckt, und setzt ihn um.'),
  ('A&A-06', NULL, 'Behebung von Feststellungen', NULL, 'Ein risikobasierter Plan für Korrekturmaßnahmen zur Behebung von Prüfungsfeststellungen wird eingerichtet, umgesetzt und gepflegt.'),
  ('AIS', NULL, 'Anwendungs- und Schnittstellensicherheit', NULL, 'Domäne für die Sicherheit von Anwendungen und APIs.'),
  ('AIS-01', NULL, 'Richtlinien und Verfahren zur Anwendungs- und Schnittstellensicherheit', NULL, 'Die Organisation legt Richtlinien und Verfahren zur Sicherheit von Anwendungen und Schnittstellen fest.'),
  ('AIS-02', NULL, 'Sicherheitsanforderungen für Anwendungen (Baseline)', NULL, 'Grundlegende Sicherheitsanforderungen für die verschiedenen Anwendungen werden festgelegt, dokumentiert und aktuell gehalten.'),
  ('AIS-03', NULL, 'Kennzahlen zur Anwendungssicherheit', NULL, 'Regelt die Festlegung und Nutzung technischer und betrieblicher Kennzahlen zur Anwendungssicherheit.'),
  ('AIS-04', NULL, 'Sichere Anwendungsentwicklung', NULL, 'Prozesse für Entwurf, Entwicklung, Bereitstellung und Betrieb sicherer Anwendungen werden definiert, umgesetzt und regelmäßig bewertet.'),
  ('AIS-05', NULL, 'Automatisierte Sicherheitstests für Anwendungen', NULL, 'Stellt sicher, dass Prozesse für automatisierte Sicherheitstests eingeführt und bewertet werden.'),
  ('AIS-06', NULL, 'Automatisierte sichere Anwendungsbereitstellung', NULL, 'Die Organisation schafft Strategien und Fähigkeiten, um Anwendungen sicher, standardisiert und regelkonform bereitzustellen.'),
  ('AIS-07', NULL, 'Behebung von Anwendungsschwachstellen', NULL, 'Ein Prozess zur Behebung von Schwachstellen in Anwendungen wird definiert und umgesetzt.'),
  ('BCR', NULL, 'Business Continuity Management', NULL, 'Domäne für Business Continuity Management und operative Resilienz.'),
  ('BCR-01', NULL, 'Richtlinien und Verfahren für das Business Continuity Management', NULL, 'Die Organisation legt Richtlinien und Verfahren für das Business Continuity Management fest.'),
  ('BCR-02', NULL, 'Risikobeurteilung und Business-Impact-Analyse', NULL, 'Die Auswirkungen von Geschäftsunterbrechungen werden mittels Analyse ermittelt.'),
  ('BCR-03', NULL, 'Business-Continuity-Strategie', NULL, 'Regelt Strategien, mit denen die Auswirkungen von Geschäftsunterbrechungen verringert, ausgehalten und überwunden werden.'),
  ('BCR-04', NULL, 'Business-Continuity-Planung', NULL, 'Business-Continuity-Pläne werden erstellt, dokumentiert, genehmigt, kommuniziert, angewendet, bewertet und gepflegt.'),
  ('BCR-05', NULL, 'Dokumentation', NULL, 'Stellt sicher, dass die zur Unterstützung des BCM-Programms relevante Dokumentation erstellt, ermittelt und beschafft wird.'),
  ('BCR-06', NULL, 'Business-Continuity-Übungen', NULL, 'Business-Continuity-Pläne werden in geplanten Abständen geübt und getestet.'),
  ('BCR-07', NULL, 'Kommunikation', NULL, 'Regelt die Kommunikation mit Stakeholdern und Beteiligten während Business-Continuity- und Resilienzverfahren.'),
  ('BCR-08', NULL, 'Datensicherung', NULL, 'In der Cloud gespeicherte Daten werden regelmäßig gesichert.'),
  ('BCR-09', NULL, 'Notfallplan für Katastrophenfälle', NULL, 'Ein Plan zur Reaktion auf Katastrophenfälle wird erstellt, dokumentiert, genehmigt, kommuniziert und gepflegt.'),
  ('BCR-10', NULL, 'Übung des Notfallplans', NULL, 'Der Plan zur Reaktion auf Katastrophenfälle wird in geplanten Abständen geübt.'),
  ('BCR-11', NULL, 'Redundanz von Betriebsmitteln', NULL, 'Stellt die Verfügbarkeit sicher, indem Betriebsmittel redundant ausgelegt werden.'),
  ('CCC', NULL, 'Änderungssteuerung und Konfigurationsmanagement', NULL, 'Domäne für Änderungssteuerung und Konfigurationsmanagement.'),
  ('CCC-01', NULL, 'Richtlinien und Verfahren für das Änderungsmanagement', NULL, 'Die Organisation legt Richtlinien und Verfahren für das Änderungsmanagement fest, dokumentiert sie und hält sie aktuell.'),
  ('CCC-02', NULL, 'Qualitätsprüfung', NULL, 'Änderungen durchlaufen einen festgelegten Prozess für Qualitätssicherung, Genehmigung und Test.'),
  ('CCC-03', NULL, 'Technologie für das Änderungsmanagement', NULL, 'Regelt den Umgang mit Risiken, die bei Änderungen an Assets der Organisation entstehen.'),
  ('CCC-04', NULL, 'Schutz vor unautorisierten Änderungen', NULL, 'Stellt sicher, dass Assets der Organisation nicht unautorisiert hinzugefügt, entfernt, aktualisiert oder verwaltet werden können.'),
  ('CCC-05', NULL, 'Änderungsvereinbarungen', NULL, 'Vereinbarungen über Änderungen durch den Dienstleister werden in die Kundenverträge aufgenommen.'),
  ('CCC-06', NULL, 'Baseline für das Änderungsmanagement', NULL, 'Für alle relevanten genehmigten Änderungen werden Baselines im Änderungsmanagement festgelegt.'),
  ('CCC-07', NULL, 'Erkennung von Baseline-Abweichungen', NULL, 'Abweichungen von Baselines werden durch Erkennungsmaßnahmen mit proaktiver Benachrichtigung festgestellt.'),
  ('CCC-08', NULL, 'Ausnahmemanagement', NULL, 'Regelt ein Verfahren für den Umgang mit Ausnahmen einschließlich Notfalländerungen.'),
  ('CCC-09', NULL, 'Rücknahme von Änderungen', NULL, 'Ein Prozess, um Änderungen mit negativen Auswirkungen proaktiv zurückzunehmen, wird definiert und umgesetzt.'),
  ('CEK', NULL, 'Kryptografie, Verschlüsselung und Schlüsselmanagement', NULL, 'Domäne für Kryptografie und Schlüsselmanagement.'),
  ('CEK-01', NULL, 'Richtlinien und Verfahren für Verschlüsselung und Schlüsselmanagement', NULL, 'Die Organisation legt Richtlinien für Verschlüsselung und Schlüsselmanagement fest.'),
  ('CEK-03', NULL, 'Datenverschlüsselung', NULL, 'Regelt technische, betriebliche und organisatorische Anforderungen an den kryptografischen Schutz von Daten.'),
  ('CEK-07', NULL, 'Verschlüsselungsalgorithmen', NULL, 'Stellt sicher, dass ausschließlich zugelassene Verschlüsselungsalgorithmen mit ausreichender Schlüssellänge verwendet werden.'),
  ('CEK-09', NULL, 'Schlüsselerzeugung', NULL, 'Schlüssel werden mit zugelassenen Verfahren sicher erzeugt.'),
  ('CEK-13', NULL, 'Schlüsselspeicherung', NULL, 'Schlüssel werden in dedizierten Schlüsseltresoren bzw. HSMs mit strengen Zugriffskontrollen sicher aufbewahrt.'),
  ('CEK-19', NULL, 'Schlüsselrotation', NULL, 'Prozesse, Verfahren und technische Maßnahmen zum Wechsel kryptografischer Schlüssel werden definiert, umgesetzt und bewertet.'),
  ('DCS', NULL, 'Rechenzentrumssicherheit', NULL, 'Domäne für die Sicherheit von Rechenzentren.'),
  ('DCS-01', NULL, 'Richtlinie zur Entsorgung externer Betriebsmittel', NULL, 'Die Organisation legt Richtlinien für die Entsorgung von Betriebsmitteln außerhalb ihrer Standorte fest.'),
  ('DCS-04', NULL, 'Sichere Entsorgung', NULL, 'Betriebsmittel, die Daten enthalten, werden mit branchenüblichen Verfahren sicher entsorgt.'),
  ('DCS-08', NULL, 'Identifizierung von Betriebsmitteln', NULL, 'Betriebsmittel werden über Seriennummern der Hersteller und Inventare eindeutig identifiziert.'),
  ('DCS-09', NULL, 'Zutrittsberechtigung für Sicherheitsbereiche', NULL, 'Stellt sicher, dass nur autorisiertes Personal Zutritt zu Sicherheitsbereichen erhält.'),
  ('DSP', NULL, 'Datensicherheit und Datenschutz', NULL, 'Domäne für Datensicherheit und Datenschutz über den Lebenszyklus der Daten.'),
  ('DSP-01', NULL, 'Richtlinien und Verfahren zu Sicherheit und Datenschutz', NULL, 'Die Organisation legt Richtlinien und Verfahren zu Sicherheit und Datenschutz für personenbezogene und sensible Daten fest und hält sie aktuell.'),
  ('DSP-04', NULL, 'Datenklassifizierung', NULL, 'Daten und datenhaltende Objekte werden nach Datentyp, Wert, Sensibilität und Kritikalität klassifiziert.'),
  ('DSP-05', NULL, 'Dokumentation der Datenflüsse', NULL, 'Datenflüsse werden dokumentiert, damit erkennbar ist, welche Daten wo verarbeitet, gespeichert oder übertragen werden.'),
  ('DSP-06', NULL, 'Dateneigentümerschaft und Datenverantwortung', NULL, 'Eigentümerschaft und Verantwortung für alle relevanten personenbezogenen und sensiblen Daten werden dokumentiert.'),
  ('DSP-10', NULL, 'Übermittlung sensibler Daten', NULL, 'Regelt Prozesse für die Übermittlung sensibler Daten und deren regelmäßige Bewertung.'),
  ('DSP-17', NULL, 'Schutz sensibler Daten', NULL, 'Stellt sicher, dass schutzbedürftige Daten vor unbefugtem Zugriff geschützt sind.'),
  ('GRC', NULL, 'Governance, Risiko und Compliance', NULL, 'Domäne für Governance, Risikomanagement und Compliance.'),
  ('GRC-01', NULL, 'Richtlinien und Verfahren für das Governance-Programm', NULL, 'Die Organisation richtet ein Programm für Informationssicherheit und Governance ein und hält es aktuell.'),
  ('GRC-04', NULL, 'Ausnahmeprozess für Richtlinien', NULL, 'Regelt einen genehmigten Prozess für Ausnahmen von Informationssicherheitsrichtlinien, der eingehalten wird.'),
  ('GRC-05', NULL, 'Informationssicherheitsprogramm', NULL, 'Ein Informationssicherheitsprogramm wird entwickelt und umgesetzt.'),
  ('GRC-06', NULL, 'Verantwortlichkeitsmodell für Governance', NULL, 'Verantwortlichkeiten für Governance, Risikomanagement und Compliance werden festgelegt und dokumentiert.'),
  ('HRS', NULL, 'Personalwesen', NULL, 'Domäne für Sicherheit im Personalbereich.'),
  ('HRS-01', NULL, 'Richtlinien und Verfahren zur Hintergrundüberprüfung', NULL, 'Die Organisation legt Richtlinien für Hintergrundüberprüfungen von Personal fest.'),
  ('HRS-04', NULL, 'Beendigung des Beschäftigungsverhältnisses', NULL, 'Regelt den Umgang mit Informationszugängen und Assets bei Beendigung eines Beschäftigungsverhältnisses.'),
  ('HRS-09', NULL, 'Schulung zur Sicherheitssensibilisierung', NULL, 'Die Beschäftigten erhalten Sensibilisierungsschulungen zu Informationssicherheit und Datenschutz.'),
  ('HRS-11', NULL, 'Sensibilisierung und Schulung zu personenbezogenen und sensiblen Daten', NULL, 'Stellt sicher, dass die Beschäftigten die für ihre Rolle geltenden gesetzlichen, regulatorischen und vertraglichen Anforderungen kennen.'),
  ('IAM', NULL, 'Identitäts- und Zugriffsmanagement', NULL, 'Domäne für Identitäts- und Zugriffsmanagement (IAM).'),
  ('IAM-01', NULL, 'Richtlinien und Verfahren für das Identitäts- und Zugriffsmanagement', NULL, 'Die Organisation legt Richtlinien für das Identitäts- und Zugriffsmanagement fest.'),
  ('IAM-02', NULL, 'Richtlinie für starke Passwörter', NULL, 'Regelt Vorgaben für starke Passwörter in einer eigenen Richtlinie.'),
  ('IAM-04', NULL, 'Identitätsinventar', NULL, 'Ein Inventar der Identitäten, die auf Assets der Organisation zugreifen, wird gepflegt.'),
  ('IAM-08', NULL, 'Überprüfung von Benutzerzugriffen', NULL, 'Zugriffsrechte auf Systeme und Daten werden regelmäßig überprüft und angepasst.'),
  ('IAM-09', NULL, 'Funktionstrennung', NULL, 'Durch Funktionstrennung werden Interessenkonflikte verringert.'),
  ('IAM-14', NULL, 'Starke Authentisierung', NULL, 'Stellt sicher, dass alle Konten mit Zugriff auf Systeme im Geltungsbereich durch Multi-Faktor-Authentisierung (MFA) geschützt sind.'),
  ('IPY', NULL, 'Interoperabilität und Portabilität', NULL, 'Domäne für Interoperabilität und Portabilität.'),
  ('IPY-01', NULL, 'Richtlinien und Verfahren zu Interoperabilität und Portabilität', NULL, 'Die Organisation legt Richtlinien zu Interoperabilität und Portabilität fest.'),
  ('IPY-02', NULL, 'Verfügbarkeit von Anwendungsschnittstellen', NULL, 'Cloud-Kunden werden Programmierschnittstellen (APIs) zur Nutzung bereitgestellt.'),
  ('IPY-03', NULL, 'Sicheres Management von Interoperabilität und Portabilität', NULL, 'Regelt den Einsatz sicherer Zugriffsmethoden zwischen Anbietern und zwischen Kunden.'),
  ('IPY-04', NULL, 'Vertragliche Pflichten zur Datenportabilität', NULL, 'Stellt sicher, dass Daten von Cloud-Kunden in branchenüblichen Formaten exportiert werden können.'),
  ('IVS', NULL, 'Infrastruktur- und Virtualisierungssicherheit', NULL, 'Domäne für die Sicherheit von Infrastruktur und Virtualisierung.'),
  ('IVS-01', NULL, 'Richtlinien und Verfahren zur Infrastruktur- und Virtualisierungssicherheit', NULL, 'Die Organisation legt Richtlinien zur Sicherheit von Infrastruktur und Virtualisierung fest.'),
  ('IVS-03', NULL, 'Netzwerksicherheit', NULL, 'Eingehender, ausgehender und interner (Ost-West-)Netzwerkverkehr wird durch Netzwerksicherheitsmaßnahmen kontrolliert.'),
  ('IVS-04', NULL, 'Härtung von Betriebssystemen und Basiskontrollen', NULL, 'Host- und Gast-Betriebssysteme, Hypervisoren und die Steuerungsebene der Infrastruktur werden gehärtet.'),
  ('IVS-06', NULL, 'Segmentierung und Trennung', NULL, 'Umgebungen innerhalb und außerhalb des Geltungsbereichs werden durch Mikrosegmentierung voneinander getrennt.'),
  ('IVS-07', NULL, 'Migration in Cloud-Umgebungen', NULL, 'Regelt festgelegte Kriterien für die Migration von Workloads in Cloud-Umgebungen.'),
  ('IVS-08', NULL, 'Dokumentation der Netzwerkarchitektur', NULL, 'Netzwerkarchitekturen werden ermittelt und dokumentiert.'),
  ('LOG', NULL, 'Protokollierung und Überwachung', NULL, 'Domäne für Protokollierung und Überwachung.'),
  ('LOG-01', NULL, 'Richtlinien und Verfahren zu Protokollierung und Überwachung', NULL, 'Die Organisation legt Richtlinien für die Protokollierung fest.'),
  ('LOG-02', NULL, 'Schutz von Audit-Protokollen', NULL, 'Stellt sicher, dass Audit-Protokolle vor unbefugtem Zugriff geschützt sind.'),
  ('LOG-03', NULL, 'Sicherheitsüberwachung und Alarmierung', NULL, 'Sicherheitsrelevante Ereignisse werden identifiziert und überwacht.'),
  ('LOG-05', NULL, 'Aufbewahrung und Auswertung von Audit-Protokollen', NULL, 'Für Audit-Protokolle wird eine Aufbewahrungsfrist festgelegt, und die Protokolle werden regelmäßig ausgewertet.'),
  ('LOG-08', NULL, 'Protokolldatensätze', NULL, 'Regelt, welche Protokolldatensätze für Audit- und Compliance-Zwecke erforderlich sind.'),
  ('SEF', NULL, 'Management von Sicherheitsvorfällen', NULL, 'Domäne für das Management von Sicherheitsvorfällen.'),
  ('SEF-01', NULL, 'Richtlinien und Verfahren für das Management von Sicherheitsvorfällen', NULL, 'Die Organisation legt Richtlinien für das Management von Sicherheitsvorfällen fest.'),
  ('SEF-03', NULL, 'Pläne zur Reaktion auf Sicherheitsvorfälle', NULL, 'Pläne zur Reaktion auf Sicherheitsvorfälle werden erstellt, dokumentiert, genehmigt und kommuniziert.'),
  ('SEF-05', NULL, 'Test der Vorfallsreaktion', NULL, 'Plan und Verfahren zur Reaktion auf Sicherheitsvorfälle werden in geplanten Abständen getestet.'),
  ('SEF-08', NULL, 'Kommunikation bei Sicherheitsvorfällen', NULL, 'Regelt Vorgaben für die Kommunikation zwischen den Beteiligten bei Sicherheitsvorfällen.'),
  ('STA', NULL, 'Lieferkettenmanagement und Transparenz', NULL, 'Domäne für Lieferkettenmanagement, Transparenz und Verantwortlichkeit.'),
  ('STA-01', NULL, 'Richtlinien und Verfahren zum Modell der geteilten Verantwortung (SSRM)', NULL, 'Die Organisation legt Richtlinien zum Modell der geteilten Sicherheitsverantwortung in der Lieferkette fest.'),
  ('STA-04', NULL, 'Dokumentation der geteilten Verantwortung', NULL, 'Das Modell der geteilten Verantwortung wird in den Unterlagen für Kunden dokumentiert.'),
  ('STA-05', NULL, 'Risikobeurteilung der Lieferkette', NULL, 'Für Partner in der Lieferkette werden Risikobeurteilungen durchgeführt.'),
  ('STA-09', NULL, 'Haupt- und Vertragsvereinbarungen zu Dienstleistungen', NULL, 'Stellt sicher, dass mit Partnern in der Lieferkette vertragliche Vereinbarungen bestehen und angewendet werden.'),
  ('TVM', NULL, 'Bedrohungs- und Schwachstellenmanagement', NULL, 'Domäne für das Management von Bedrohungen und Schwachstellen.'),
  ('TVM-01', NULL, 'Richtlinien und Verfahren für das Bedrohungs- und Schwachstellenmanagement', NULL, 'Die Organisation legt Richtlinien für das Bedrohungs- und Schwachstellenmanagement fest.'),
  ('TVM-03', NULL, 'Zeitplan für die Schwachstellenbehebung', NULL, 'Regelt einen Zeitplan, innerhalb dessen Sicherheitspatches eingespielt werden.'),
  ('TVM-07', NULL, 'Berichterstattung zum Schwachstellenmanagement', NULL, 'Kennzahlen zum Schwachstellenmanagement werden festgelegt, überwacht und berichtet.'),
  ('TVM-08', NULL, 'Identifizierung von Schwachstellen', NULL, 'Zur Identifizierung von Schwachstellen werden automatisierte Werkzeuge eingesetzt.'),
  ('UEM', NULL, 'Universelles Endgerätemanagement', NULL, 'Domäne für das übergreifende Management von Endgeräten.'),
  ('UEM-01', NULL, 'Richtlinien und Verfahren für das universelle Endgerätemanagement', NULL, 'Die Organisation legt Richtlinien für das Management von Endgeräten fest.'),
  ('UEM-03', NULL, 'Kompatibilität', NULL, 'Stellt sicher, dass Endgeräte mit der Infrastruktur kompatibel bleiben.'),
  ('UEM-08', NULL, 'Sicherheitskonfiguration von Endgeräten', NULL, 'Endgeräte werden mit verbindlich vorgegebenen Sicherheitskonfigurationen eingerichtet.'),
  ('UEM-12', NULL, 'Erkennung und Abwehr von Schadsoftware', NULL, 'Auf Endgeräten wird Anti-Malware-Software eingerichtet und konfiguriert.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'csa_ccm_v4'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
