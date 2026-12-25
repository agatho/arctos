-- ============================================================================
-- ARCTOS Seed: TISAX / VDA ISA 6.0 — Trusted Information Security Assessment Exchange
-- Source: VDA Information Security Assessment (ISA) Version 6.0
-- Used by ISMS + TPRM: automotive industry information security assessment catalog
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-715a00000008',
  'TISAX / VDA ISA 6.0',
  'VDA Information Security Assessment (ISA) 6.0 — Assessment catalog for TISAX certification in the automotive industry',
  'control', 'platform', 'vda_isa_tisax', '6.0', true, '{isms,tprm}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "vda_isa_tisax" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('vda_isa_tisax', 'TISAX / VDA ISA 6.0', 'VDA Information Security Assessment (ISA) 6.0 – Prüfkatalog für die TISAX-Zertifizierung in der Automobilindustrie')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Module 1 — Information Security Policies
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '1', 'Information Security Policies', 'Policies, organization, and roles for information security management.', 0, 1, 'active'),
('c0000000-0000-0000-0000-715a00000008', '1.1', 'Information Security Policy', 'Management sets out the organisation''s information security direction in a written policy, signs it off and makes sure staff know about it.', 1, 2, 'active'),
('c0000000-0000-0000-0000-715a00000008', '1.1.1', 'IS Policy Documentation', 'The organisation writes down its security policy, has senior leadership approve it, and makes it available to every employee and to external parties who need to know it.', 2, 3, 'active'),
('c0000000-0000-0000-0000-715a00000008', '1.2', 'Organization of Information Security', 'Information security is organized with defined roles and responsibilities.', 1, 4, 'active'),
('c0000000-0000-0000-0000-715a00000008', '1.2.1', 'Roles and Responsibilities', 'Each security task has a named owner; the organisation documents who is accountable for what and assigns these duties to specific people or functions.', 2, 5, 'active'),
('c0000000-0000-0000-0000-715a00000008', '1.2.2', 'Segregation of Duties', 'Tasks that would create a conflict of interest are split between different people, so no single person can misuse or accidentally alter assets without detection.', 2, 6, 'active'),
('c0000000-0000-0000-0000-715a00000008', '1.3', 'Information Security Risk Management', 'An information security risk management process is established and maintained.', 1, 7, 'active'),
('c0000000-0000-0000-0000-715a00000008', '1.3.1', 'Risk Assessment Process', 'Information security risks are identified, analyzed, evaluated, and treated systematically.', 2, 8, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 2 — Human Resources
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '2', 'Human Resources', 'Security aspects related to human resources before, during, and after employment.', 0, 9, 'active'),
('c0000000-0000-0000-0000-715a00000008', '2.1', 'Prior to Employment', 'Background checks and terms of employment address information security responsibilities.', 1, 10, 'active'),
('c0000000-0000-0000-0000-715a00000008', '2.1.1', 'Screening and Background Checks', 'Before hiring, the organisation verifies candidates'' backgrounds to a depth that fits the role and the risks involved, staying within the limits of applicable law.', 2, 11, 'active'),
('c0000000-0000-0000-0000-715a00000008', '2.2', 'During Employment', 'Staff understand what security expects of them in their daily work and act on it throughout their employment.', 1, 12, 'active'),
('c0000000-0000-0000-0000-715a00000008', '2.2.1', 'Information Security Awareness and Training', 'Employees and relevant contractors get security awareness training suited to their role and are kept informed when policies or procedures that affect their work change.', 2, 13, 'active'),
('c0000000-0000-0000-0000-715a00000008', '2.3', 'Termination and Change of Employment', 'When someone leaves or changes role, the organisation takes steps so that the transition does not weaken the protection of its information.', 1, 14, 'active'),
('c0000000-0000-0000-0000-715a00000008', '2.3.1', 'Termination Responsibilities', 'The organisation spells out which security obligations continue after a person leaves or moves to another role, tells them so, and follows up on compliance.', 2, 15, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 3 — Asset Management
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '3', 'Asset Management', 'Inventory, classification, and handling of information assets and media.', 0, 16, 'active'),
('c0000000-0000-0000-0000-715a00000008', '3.1', 'Asset Inventory', 'Information assets are identified and an inventory is maintained.', 1, 17, 'active'),
('c0000000-0000-0000-0000-715a00000008', '3.1.1', 'Inventory of Assets', 'The organisation keeps an up-to-date register of its information and of the systems and facilities that process it, so that every asset is known and can be protected.', 2, 18, 'active'),
('c0000000-0000-0000-0000-715a00000008', '3.2', 'Information Classification', 'Information is rated by how valuable, sensitive and critical it is and by the legal demands on it, so that it gets protection matching its importance.', 1, 19, 'active'),
('c0000000-0000-0000-0000-715a00000008', '3.2.1', 'Classification Scheme', 'A classification scheme is established and information is classified according to its protection needs.', 2, 20, 'active'),
('c0000000-0000-0000-0000-715a00000008', '3.3', 'Media Handling', 'Media is managed, controlled, and disposed of securely.', 1, 21, 'active'),
('c0000000-0000-0000-0000-715a00000008', '3.3.1', 'Management of Removable Media', 'Removable media such as USB drives and external disks are handled under documented procedures that follow the protection levels set by the classification scheme.', 2, 22, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 4 — Access Control
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '4', 'Access Control', 'Business requirements for access control, user management, system and application access.', 0, 23, 'active'),
('c0000000-0000-0000-0000-715a00000008', '4.1', 'Business Requirements of Access Control', 'Who may reach information and the systems that process it is decided by business need and security considerations, and access is limited accordingly.', 1, 24, 'active'),
('c0000000-0000-0000-0000-715a00000008', '4.1.1', 'Access Control Policy', 'The organisation sets down its rules for granting and restricting access in a documented policy, grounded in business and security needs, and revisits it periodically.', 2, 25, 'active'),
('c0000000-0000-0000-0000-715a00000008', '4.2', 'User Access Management', 'Accounts and permissions are handled so that only approved users gain access to systems and services and others are kept out.', 1, 26, 'active'),
('c0000000-0000-0000-0000-715a00000008', '4.2.1', 'User Registration and Deregistration', 'A defined process creates and removes user accounts, providing the basis on which access rights are granted and later withdrawn.', 2, 27, 'active'),
('c0000000-0000-0000-0000-715a00000008', '4.2.2', 'Privileged Access Management', 'Administrator and other elevated rights are granted sparingly, only to those who need them, and their use is tightly supervised.', 2, 28, 'active'),
('c0000000-0000-0000-0000-715a00000008', '4.3', 'System and Application Access Control', 'Users must pass protected authentication steps before they can work with systems and applications.', 1, 29, 'active'),
('c0000000-0000-0000-0000-715a00000008', '4.3.1', 'Secure Log-on Procedures', 'Where the access policy calls for it, systems and applications require a protected sign-in process before granting entry.', 2, 30, 'active'),
('c0000000-0000-0000-0000-715a00000008', '4.3.2', 'Password Management System', 'Systems that manage passwords guide users interactively and enforce strength rules, so weak passwords cannot be set.', 2, 31, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 5 — Cryptography
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '5', 'Cryptography', 'Policy on the use of cryptographic controls and key management.', 0, 32, 'active'),
('c0000000-0000-0000-0000-715a00000008', '5.1', 'Cryptographic Controls', 'The organisation decides when and how encryption and related techniques are used to keep information confidential, authentic and intact.', 1, 33, 'active'),
('c0000000-0000-0000-0000-715a00000008', '5.1.1', 'Policy on the Use of Cryptographic Controls', 'A documented and applied set of rules states which cryptographic methods protect which information, giving teams consistent guidance on encryption use.', 2, 34, 'active'),
('c0000000-0000-0000-0000-715a00000008', '5.2', 'Key Management', 'Cryptographic keys are governed by rules that cover how they are used, how they are kept safe and how long they remain valid.', 1, 35, 'active'),
('c0000000-0000-0000-0000-715a00000008', '5.2.1', 'Key Management Policy', 'The organisation manages keys from generation through storage, distribution, use and renewal to retirement and destruction, following documented and applied rules.', 2, 36, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 6 — Physical and Environmental Security
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '6', 'Physical and Environmental Security', 'Secure areas and equipment protection to prevent unauthorized physical access, damage, and interference.', 0, 37, 'active'),
('c0000000-0000-0000-0000-715a00000008', '6.1', 'Secure Areas', 'Physical security perimeters and entry controls are defined to protect areas containing sensitive information.', 1, 38, 'active'),
('c0000000-0000-0000-0000-715a00000008', '6.1.1', 'Physical Security Perimeter', 'Areas holding sensitive or critical information or processing equipment are enclosed by defined physical boundaries such as walls, fences or controlled doors.', 2, 39, 'active'),
('c0000000-0000-0000-0000-715a00000008', '6.1.2', 'Physical Entry Controls', 'Entry to protected areas is controlled, for example by badges, locks or reception checks, so that only approved people can get in.', 2, 40, 'active'),
('c0000000-0000-0000-0000-715a00000008', '6.2', 'Equipment Protection', 'Equipment is protected from physical and environmental threats and unauthorized access.', 1, 41, 'active'),
('c0000000-0000-0000-0000-715a00000008', '6.2.1', 'Equipment Siting and Protection', 'Equipment is placed and shielded so that environmental hazards like fire, water or heat, and chances for unapproved access, are kept low.', 2, 42, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 7 — Operations Security
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '7', 'Operations Security', 'Operational procedures, malware protection, backup, logging, software management, vulnerability management, and audit considerations.', 0, 43, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.1', 'Operational Procedures and Responsibilities', 'IT operations run in a controlled and secure way, with clear responsibilities for the facilities that process information.', 1, 44, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.1.1', 'Documented Operating Procedures', 'Routine operating tasks are written down as procedures and made accessible to all staff who rely on them.', 2, 45, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.1.2', 'Change Management', 'Changes to systems, facilities, processes or the organisation that could affect security go through a controlled change process before they are made.', 2, 46, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.2', 'Protection from Malware', 'Systems and data are defended against viruses, ransomware and other malicious code.', 1, 47, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.2.1', 'Controls Against Malware', 'The organisation deploys tools to block, detect and recover from malicious software and pairs them with user awareness of how malware spreads.', 2, 48, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.3', 'Backup', 'Data, software and system images are copied regularly and the copies are checked to confirm they can be restored.', 1, 49, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.3.1', 'Information Backup', 'Following an agreed backup policy, the organisation backs up data, software and system images on a schedule and runs restore tests to prove the copies work.', 2, 50, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.4', 'Logging and Monitoring', 'Security-relevant activity is logged so that events can be traced and evidence is available when needed.', 1, 51, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.4.1', 'Event Logging', 'Logs capture user actions, errors, faults and security events; they are retained and looked at regularly to spot problems.', 2, 52, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.5', 'Control of Operational Software', 'Software running on production systems is kept under control so that those systems stay intact and trustworthy.', 1, 53, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.5.1', 'Installation of Software on Operational Systems', 'Installing software on production systems follows defined procedures, preventing unapproved or untested programs from being added.', 2, 54, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.6', 'Technical Vulnerability Management', 'Technical vulnerabilities are identified and remediated in a timely manner.', 1, 55, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.6.1', 'Management of Technical Vulnerabilities', 'The organisation tracks vulnerability information for the systems it uses, assesses how exposed it is, and acts promptly to reduce the risk.', 2, 56, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.7', 'Information Systems Audit Considerations', 'Audits that touch live systems are scheduled and coordinated so that they cause as little operational disruption as possible.', 1, 57, 'active'),
('c0000000-0000-0000-0000-715a00000008', '7.7.1', 'IS Audit Controls', 'Checks of production systems during audits are planned in advance and agreed with system owners, limiting their impact on business operations.', 2, 58, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 8 — Communications Security
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '8', 'Communications Security', 'Network security management and information transfer policies.', 0, 59, 'active'),
('c0000000-0000-0000-0000-715a00000008', '8.1', 'Network Security Management', 'Networks and the facilities that support them are protected so that information passing through them stays secure.', 1, 60, 'active'),
('c0000000-0000-0000-0000-715a00000008', '8.1.1', 'Network Controls', 'Networks are administered and secured to safeguard the information held in connected systems and applications.', 2, 61, 'active'),
('c0000000-0000-0000-0000-715a00000008', '8.1.2', 'Security of Network Services', 'For every network service, whether in-house or outsourced, the needed security features, service levels and management duties are identified and written into the service agreement.', 2, 62, 'active'),
('c0000000-0000-0000-0000-715a00000008', '8.2', 'Information Transfer', 'Exchanging information inside the organisation and with external parties is governed by rules, procedures and agreements that keep it secure.', 1, 63, 'active'),
('c0000000-0000-0000-0000-715a00000008', '8.2.1', 'Information Transfer Policies and Procedures', 'Documented rules and safeguards protect information sent via any communication channel, such as email, file transfer, phone or messaging.', 2, 64, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 9 — System Acquisition, Development and Maintenance
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '9', 'System Acquisition, Development and Maintenance', 'Security requirements for information systems, secure development, and test data protection.', 0, 65, 'active'),
('c0000000-0000-0000-0000-715a00000008', '9.1', 'Security Requirements of Information Systems', 'Security is built into information systems from the start and maintained throughout their life, from acquisition to retirement.', 1, 66, 'active'),
('c0000000-0000-0000-0000-715a00000008', '9.1.1', 'Information Security Requirements Analysis', 'When new systems are planned or existing ones extended, security needs are captured as part of the requirements from the outset.', 2, 67, 'active'),
('c0000000-0000-0000-0000-715a00000008', '9.2', 'Security in Development and Support Processes', 'Security is considered and built in at each phase of system development and support work.', 1, 68, 'active'),
('c0000000-0000-0000-0000-715a00000008', '9.2.1', 'Secure Development Policy', 'The organisation sets rules for developing software and systems securely and applies them to its own development work.', 2, 69, 'active'),
('c0000000-0000-0000-0000-715a00000008', '9.3', 'Test Data', 'Data used for testing is chosen with care and safeguarded against misuse or disclosure.', 1, 70, 'active'),
('c0000000-0000-0000-0000-715a00000008', '9.3.1', 'Protection of Test Data', 'The organisation selects test data deliberately, avoids or protects sensitive production data used in tests, and controls who can access it.', 2, 71, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 10 — Supplier Relationships
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '10', 'Supplier Relationships', 'Information security in supplier relationships and service delivery management.', 0, 72, 'active'),
('c0000000-0000-0000-0000-715a00000008', '10.1', 'Information Security in Supplier Relationships', 'Organisational assets that suppliers can reach are kept secure throughout the supplier relationship.', 1, 73, 'active'),
('c0000000-0000-0000-0000-715a00000008', '10.1.1', 'Information Security Policy for Supplier Relationships', 'Security requirements that limit the risks of supplier access to the organisation''s assets are agreed with each supplier and recorded in writing.', 2, 74, 'active'),
('c0000000-0000-0000-0000-715a00000008', '10.2', 'Supplier Service Delivery Management', 'Supplier performance on security and service delivery is kept at the level set in the agreements.', 1, 75, 'active'),
('c0000000-0000-0000-0000-715a00000008', '10.2.1', 'Monitoring and Review of Supplier Services', 'The organisation checks on a regular basis how suppliers deliver their services, reviewing their performance and auditing them where appropriate.', 2, 76, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 11 — Information Security Incident Management
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '11', 'Information Security Incident Management', 'Consistent and effective approach to the management of information security incidents, including communication on security events.', 0, 77, 'active'),
('c0000000-0000-0000-0000-715a00000008', '11.1', 'Management of Information Security Incidents and Improvements', 'Incidents are reported, assessed, responded to, and lessons learned are captured.', 1, 78, 'active'),
('c0000000-0000-0000-0000-715a00000008', '11.1.1', 'Responsibilities and Procedures', 'Responsibilities and procedures for handling security incidents are set up in advance so the organisation can react promptly, effectively and in an orderly way.', 2, 79, 'active'),
('c0000000-0000-0000-0000-715a00000008', '11.1.2', 'Reporting Information Security Events', 'Staff report suspected security events without delay through defined reporting channels to the appropriate management contacts.', 2, 80, 'active'),
('c0000000-0000-0000-0000-715a00000008', '11.1.3', 'Learning from Information Security Incidents', 'Lessons from analysing and resolving incidents are fed back into security measures so that similar incidents become less likely or less damaging.', 2, 81, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 12 — Business Continuity
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '12', 'Business Continuity', 'Information security continuity planning, redundancies, and verification.', 0, 82, 'active'),
('c0000000-0000-0000-0000-715a00000008', '12.1', 'Information Security Continuity', 'Keeping security in place during disruptions is treated as part of the organisation''s wider business continuity arrangements.', 1, 83, 'active'),
('c0000000-0000-0000-0000-715a00000008', '12.1.1', 'Planning Information Security Continuity', 'The organisation decides what level of security it needs to maintain, and how its security management keeps running, during crises or disasters.', 2, 84, 'active'),
('c0000000-0000-0000-0000-715a00000008', '12.2', 'Redundancies', 'Critical processing facilities have enough duplicate capacity to keep services available as required.', 1, 85, 'active'),
('c0000000-0000-0000-0000-715a00000008', '12.2.1', 'Availability of Information Processing Facilities', 'Systems and facilities are designed with backup components or duplicate setups so that agreed availability targets can be met even when parts fail.', 2, 86, 'active'),
('c0000000-0000-0000-0000-715a00000008', '12.3', 'Verification and Testing', 'Continuity arrangements are checked, reviewed and assessed periodically to confirm they still work.', 1, 87, 'active'),
('c0000000-0000-0000-0000-715a00000008', '12.3.1', 'Verify, Review, and Evaluate Business Continuity', 'At regular intervals the organisation tests and reviews its security continuity measures to confirm they remain valid and work as intended.', 2, 88, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Module 13 — Compliance
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', '13', 'Compliance', 'Compliance with legal and contractual requirements and information security reviews.', 0, 89, 'active'),
('c0000000-0000-0000-0000-715a00000008', '13.1', 'Compliance with Legal and Contractual Requirements', 'The organisation avoids violating laws, regulations, contracts and its own security requirements.', 1, 90, 'active'),
('c0000000-0000-0000-0000-715a00000008', '13.1.1', 'Identification of Applicable Legislation', 'The organisation lists the laws, regulations and contractual obligations that apply to it, documents how it meets them, and keeps this record current.', 2, 91, 'active'),
('c0000000-0000-0000-0000-715a00000008', '13.2', 'Information Security Reviews', 'Reviews confirm that security is actually implemented and run as the organisation''s own policies and procedures prescribe.', 1, 92, 'active'),
('c0000000-0000-0000-0000-715a00000008', '13.2.1', 'Independent Review of Information Security', 'An independent party periodically, and after major changes, reviews how the organisation manages information security and how well that approach is put into practice.', 2, 93, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Additional TISAX Labels — Prototype Protection
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', 'PP', 'Prototype Protection', 'Additional TISAX assessment criteria for protection of prototypes and pre-series vehicles.', 0, 94, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'PP.1', 'Physical and Environmental Protection of Prototypes', 'Prototypes and components are protected from unauthorized physical access, photography, and observation.', 1, 95, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'PP.1.1', 'Prototype Secure Areas', 'Prototype areas are secured with physical perimeter controls, access restrictions, visual shielding, and camouflage measures.', 2, 96, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'PP.2', 'Handling and Transport of Prototypes', 'The handling, transport, and shipping of prototypes are carried out in a controlled manner.', 1, 97, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'PP.2.1', 'Prototype Transport Controls', 'Prototypes are transported using defined procedures that ensure camouflage, secure packaging, and chain-of-custody documentation.', 2, 98, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'PP.3', 'Prototype Photography and Recording', 'Measures are in place to prevent unauthorized photography, filming, or recording of prototypes.', 1, 99, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'PP.3.1', 'Recording Device Controls', 'Use of recording devices (cameras, smartphones) is restricted in prototype areas and appropriate controls are enforced.', 2, 100, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Additional TISAX Labels — Data Protection
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', 'DP', 'Data Protection', 'Additional TISAX assessment criteria for the protection of personal data (GDPR compliance).', 0, 101, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'DP.1', 'Data Protection Organization', 'A data protection officer is appointed and data protection governance is established.', 1, 102, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'DP.1.1', 'Data Protection Officer and Governance', 'A data protection officer is designated, data protection policies are documented, and data processing activities are recorded in a register.', 2, 103, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'DP.2', 'Data Subject Rights and Processing', 'Data subject rights are ensured and personal data processing is compliant with applicable regulations.', 1, 104, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'DP.2.1', 'Data Subject Rights Management', 'Processes are established to ensure data subject rights (access, rectification, erasure, portability) are fulfilled within legal timeframes.', 2, 105, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Additional TISAX Labels — Vehicle Security (Connected / Autonomous Vehicles)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-715a00000008', 'VS', 'Vehicle Security', 'Additional TISAX assessment criteria for the security of connected and autonomous vehicles.', 0, 106, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'VS.1', 'Vehicle Communication Security', 'Communication interfaces and data flows of connected vehicles are secured.', 1, 107, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'VS.1.1', 'In-Vehicle Network Security', 'Security controls are implemented for in-vehicle networks (CAN, Ethernet) to prevent unauthorized access and manipulation of vehicle functions.', 2, 108, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'VS.2', 'Vehicle Software Security', 'Vehicle software including firmware and over-the-air updates is developed and managed securely.', 1, 109, 'active'),
('c0000000-0000-0000-0000-715a00000008', 'VS.2.1', 'Secure Software Update Mechanisms', 'Over-the-air and wired software update mechanisms for vehicle ECUs are authenticated, integrity-protected, and rollback-resistant.', 2, 110, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "vda_isa_tisax" — generated from sql/catalog-i18n/vda_isa_tisax.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('1', NULL, 'Informationssicherheitsrichtlinien', NULL, 'Behandelt Richtlinien, Organisation und Rollen des Informationssicherheitsmanagements.'),
  ('1.1', NULL, 'Informationssicherheitsleitlinie', NULL, 'Die Organisation legt eine Leitlinie zur Informationssicherheit fest, lässt sie von der Leitung freigeben und macht sie bekannt.'),
  ('1.1.1', NULL, 'Dokumentation der Informationssicherheitsleitlinie', NULL, 'Die Leitlinie zur Informationssicherheit ist schriftlich festgehalten, von der obersten Leitung freigegeben, veröffentlicht und allen Beschäftigten sowie relevanten externen Parteien bekannt gemacht.'),
  ('1.2', NULL, 'Organisation der Informationssicherheit', NULL, 'Die Informationssicherheit ist mit festgelegten Rollen und Verantwortlichkeiten organisiert.'),
  ('1.2.1', NULL, 'Rollen und Verantwortlichkeiten', NULL, 'Rollen und Verantwortlichkeiten für die Informationssicherheit sind eindeutig beschrieben und zugewiesen.'),
  ('1.2.2', NULL, 'Funktionstrennung', NULL, 'Miteinander unvereinbare Aufgaben und Verantwortungsbereiche werden getrennt, damit unbefugte oder versehentliche Änderungen und Missbrauch erschwert werden.'),
  ('1.3', NULL, 'Informationssicherheits-Risikomanagement', NULL, 'Ein Prozess für das Management von Informationssicherheitsrisiken ist eingerichtet und wird gepflegt.'),
  ('1.3.1', NULL, 'Prozess der Risikobeurteilung', NULL, 'Informationssicherheitsrisiken werden systematisch identifiziert, analysiert, bewertet und behandelt.'),
  ('2', NULL, 'Personal', NULL, 'Behandelt Sicherheitsaspekte im Personalbereich vor, während und nach dem Beschäftigungsverhältnis.'),
  ('2.1', NULL, 'Vor der Beschäftigung', NULL, 'Hintergrundprüfungen und Beschäftigungsbedingungen berücksichtigen die Pflichten zur Informationssicherheit.'),
  ('2.1.1', NULL, 'Überprüfung von Bewerbern', NULL, 'Bewerber werden im Einklang mit Gesetzen und Vorschriften und angemessen zu den geschäftlichen Anforderungen überprüft.'),
  ('2.2', NULL, 'Während der Beschäftigung', NULL, 'Beschäftigte kennen ihre Pflichten zur Informationssicherheit und kommen ihnen nach.'),
  ('2.2.1', NULL, 'Sensibilisierung und Schulung zur Informationssicherheit', NULL, 'Beschäftigte und relevante Auftragnehmer werden angemessen sensibilisiert und regelmäßig über die für ihre Tätigkeit relevanten Richtlinien und Verfahren informiert.'),
  ('2.3', NULL, 'Beendigung und Wechsel der Beschäftigung', NULL, 'Die Belange der Informationssicherheit bleiben bei Ausscheiden oder Stellenwechsel gewahrt.'),
  ('2.3.1', NULL, 'Pflichten bei Beendigung der Beschäftigung', NULL, 'Pflichten zur Informationssicherheit, die über das Ausscheiden oder einen Stellenwechsel hinaus fortgelten, sind festgelegt, mitgeteilt und werden durchgesetzt.'),
  ('3', NULL, 'Asset-Management', NULL, 'Behandelt Inventarisierung, Klassifizierung und Handhabung von Informationswerten und Datenträgern.'),
  ('3.1', NULL, 'Inventar der Informationswerte', NULL, 'Informationswerte werden identifiziert und in einem gepflegten Inventar erfasst.'),
  ('3.1.1', NULL, 'Inventarisierung der Assets', NULL, 'Werte im Zusammenhang mit Informationen und informationsverarbeitenden Einrichtungen werden ermittelt und in einem Inventar erfasst, das laufend gepflegt wird.'),
  ('3.2', NULL, 'Klassifizierung von Informationen', NULL, 'Informationen werden nach Wert, rechtlichen Anforderungen, Sensibilität und Kritikalität eingestuft.'),
  ('3.2.1', NULL, 'Klassifizierungsschema', NULL, 'Es gibt ein Klassifizierungsschema, nach dem Informationen entsprechend ihrem Schutzbedarf eingestuft werden.'),
  ('3.3', NULL, 'Umgang mit Datenträgern', NULL, 'Datenträger werden verwaltet, kontrolliert und sicher entsorgt.'),
  ('3.3.1', NULL, 'Verwaltung von Wechseldatenträgern', NULL, 'Verfahren regeln den Umgang mit Wechseldatenträgern gemäß dem Klassifizierungsschema.'),
  ('4', NULL, 'Zugangs- und Zugriffssteuerung', NULL, 'Behandelt geschäftliche Anforderungen an die Zugriffssteuerung, die Benutzerverwaltung sowie den Zugang zu Systemen und Anwendungen.'),
  ('4.1', NULL, 'Geschäftliche Anforderungen an die Zugriffssteuerung', NULL, 'Der Zugriff auf Informationen und informationsverarbeitende Einrichtungen wird anhand geschäftlicher und sicherheitsbezogener Anforderungen gesteuert.'),
  ('4.1.1', NULL, 'Richtlinie zur Zugriffssteuerung', NULL, 'Eine Richtlinie zur Zugriffssteuerung ist auf Basis geschäftlicher und sicherheitsbezogener Anforderungen festgelegt, dokumentiert und wird regelmäßig überprüft.'),
  ('4.2', NULL, 'Benutzerzugangsverwaltung', NULL, 'Benutzerzugänge werden so verwaltet, dass nur berechtigte Zugriffe auf Systeme und Dienste möglich sind und unbefugte verhindert werden.'),
  ('4.2.1', NULL, 'Registrierung und Deregistrierung von Benutzern', NULL, 'Ein formaler Prozess für das Anlegen und Entfernen von Benutzern bildet die Grundlage für die Vergabe von Zugriffsrechten.'),
  ('4.2.2', NULL, 'Verwaltung privilegierter Zugriffsrechte', NULL, 'Vergabe und Nutzung privilegierter Zugriffsrechte sind eingeschränkt und werden kontrolliert.'),
  ('4.3', NULL, 'Zugangssteuerung für Systeme und Anwendungen', NULL, 'Der Zugang zu Systemen und Anwendungen wird durch sichere Anmeldeverfahren gesteuert.'),
  ('4.3.1', NULL, 'Sichere Anmeldeverfahren', NULL, 'Soweit die Richtlinie zur Zugriffssteuerung es verlangt, erfolgt der Zugang zu Systemen und Anwendungen über ein sicheres Anmeldeverfahren.'),
  ('4.3.2', NULL, 'System zur Passwortverwaltung', NULL, 'Systeme zur Passwortverwaltung arbeiten interaktiv und sorgen für Passwörter ausreichender Qualität.'),
  ('5', NULL, 'Kryptografie', NULL, 'Behandelt die Richtlinie zum Einsatz kryptografischer Maßnahmen sowie das Schlüsselmanagement.'),
  ('5.1', NULL, 'Kryptografische Maßnahmen', NULL, 'Für den Einsatz kryptografischer Verfahren zum Schutz von Informationen gibt es eine Richtlinie, die umgesetzt wird.'),
  ('5.1.1', NULL, 'Richtlinie zum Einsatz kryptografischer Maßnahmen', NULL, 'Die Organisation legt in einer Richtlinie fest, wie kryptografische Verfahren zum Schutz von Informationen eingesetzt werden, und setzt diese um.'),
  ('5.2', NULL, 'Schlüsselmanagement', NULL, 'Für Nutzung, Schutz und Lebensdauer kryptografischer Schlüssel gibt es eine Richtlinie, die umgesetzt wird.'),
  ('5.2.1', NULL, 'Richtlinie zum Schlüsselmanagement', NULL, 'Eine Richtlinie regelt Nutzung, Schutz und Lebensdauer kryptografischer Schlüssel über ihren gesamten Lebenszyklus und wird umgesetzt.'),
  ('6', NULL, 'Physische und umgebungsbezogene Sicherheit', NULL, 'Behandelt Sicherheitsbereiche und den Schutz von Betriebsmitteln gegen unbefugten physischen Zutritt, Beschädigung und Störungen.'),
  ('6.1', NULL, 'Sicherheitsbereiche', NULL, 'Physische Sicherheitszonen und Zutrittskontrollen sind festgelegt, um Bereiche mit sensiblen Informationen zu schützen.'),
  ('6.1.1', NULL, 'Physische Sicherheitszonen', NULL, 'Sicherheitszonen sind festgelegt und werden genutzt, um Bereiche mit sensiblen oder kritischen Informationen und informationsverarbeitenden Einrichtungen zu schützen.'),
  ('6.1.2', NULL, 'Physische Zutrittskontrolle', NULL, 'Sicherheitsbereiche sind durch angemessene Zutrittskontrollen geschützt, sodass nur berechtigtes Personal Zutritt erhält.'),
  ('6.2', NULL, 'Schutz von Betriebsmitteln', NULL, 'Betriebsmittel sind gegen physische und umweltbedingte Bedrohungen sowie unbefugten Zugriff geschützt.'),
  ('6.2.1', NULL, 'Aufstellung und Schutz von Betriebsmitteln', NULL, 'Betriebsmittel werden so aufgestellt und geschützt, dass Risiken durch Umweltbedrohungen, Gefahren und unbefugten Zugriff verringert werden.'),
  ('7', NULL, 'Betriebssicherheit', NULL, 'Behandelt Betriebsverfahren, Schutz vor Schadsoftware, Datensicherung, Protokollierung, Softwareverwaltung, Schwachstellenmanagement und Prüfungsaspekte.'),
  ('7.1', NULL, 'Betriebsverfahren und Verantwortlichkeiten', NULL, 'Der ordnungsgemäße und sichere Betrieb informationsverarbeitender Einrichtungen ist gewährleistet.'),
  ('7.1.1', NULL, 'Dokumentierte Betriebsverfahren', NULL, 'Betriebsverfahren sind dokumentiert und allen Benutzern zugänglich, die sie benötigen.'),
  ('7.1.2', NULL, 'Änderungsmanagement', NULL, 'Änderungen an Organisation, Geschäftsprozessen, informationsverarbeitenden Einrichtungen und Systemen, die die Informationssicherheit berühren, werden gesteuert.'),
  ('7.2', NULL, 'Schutz vor Schadsoftware', NULL, 'Informationen und informationsverarbeitende Einrichtungen sind gegen Schadsoftware geschützt.'),
  ('7.2.1', NULL, 'Maßnahmen gegen Schadsoftware', NULL, 'Maßnahmen zur Erkennung, Vorbeugung und Wiederherstellung schützen vor Schadsoftware und werden durch eine angemessene Sensibilisierung der Benutzer ergänzt.'),
  ('7.3', NULL, 'Datensicherung', NULL, 'Von Informationen, Software und Systemabbildern werden regelmäßig Sicherungskopien erstellt und getestet.'),
  ('7.3.1', NULL, 'Sicherung von Informationen', NULL, 'Sicherungskopien von Informationen, Software und Systemabbildern werden gemäß einer vereinbarten Datensicherungsrichtlinie regelmäßig erstellt und getestet.'),
  ('7.4', NULL, 'Protokollierung und Überwachung', NULL, 'Ereignisse werden aufgezeichnet, sodass Nachweise entstehen.'),
  ('7.4.1', NULL, 'Ereignisprotokollierung', NULL, 'Ereignisprotokolle zu Benutzeraktivitäten, Ausnahmen, Fehlern und Informationssicherheitsereignissen werden erzeugt, aufbewahrt und regelmäßig ausgewertet.'),
  ('7.5', NULL, 'Steuerung von Software im Betrieb', NULL, 'Die Integrität der Systeme im Betrieb ist sichergestellt.'),
  ('7.5.1', NULL, 'Softwareinstallation auf Systemen im Betrieb', NULL, 'Verfahren regeln und kontrollieren die Installation von Software auf produktiven Systemen.'),
  ('7.6', NULL, 'Management technischer Schwachstellen', NULL, 'Technische Schwachstellen werden erkannt und zeitnah behoben.'),
  ('7.6.1', NULL, 'Umgang mit technischen Schwachstellen', NULL, 'Informationen über technische Schwachstellen eingesetzter Systeme werden zeitnah beschafft, die Gefährdung wird bewertet und es werden angemessene Maßnahmen ergriffen.'),
  ('7.7', NULL, 'Berücksichtigung von Audits der Informationssysteme', NULL, 'Prüfungstätigkeiten an Systemen im Betrieb werden geplant und abgestimmt, um Störungen gering zu halten.'),
  ('7.7.1', NULL, 'Maßnahmen für Audits von Informationssystemen', NULL, 'Prüfungsanforderungen und -tätigkeiten an produktiven Systemen werden sorgfältig geplant und abgestimmt, damit Geschäftsprozesse möglichst wenig beeinträchtigt werden.'),
  ('8', NULL, 'Kommunikationssicherheit', NULL, 'Behandelt das Management der Netzwerksicherheit und Richtlinien für die Informationsübertragung.'),
  ('8.1', NULL, 'Management der Netzwerksicherheit', NULL, 'Informationen in Netzwerken und den unterstützenden informationsverarbeitenden Einrichtungen sind geschützt.'),
  ('8.1.1', NULL, 'Netzwerksteuerung', NULL, 'Netzwerke werden so verwaltet und gesteuert, dass Informationen in Systemen und Anwendungen geschützt sind.'),
  ('8.1.2', NULL, 'Sicherheit von Netzwerkdiensten', NULL, 'Sicherheitsmechanismen, Service-Level und Managementanforderungen aller Netzwerkdienste werden ermittelt und in die Vereinbarungen zu Netzwerkdiensten aufgenommen.'),
  ('8.2', NULL, 'Informationsübertragung', NULL, 'Richtlinien, Verfahren und Vereinbarungen schützen die Übertragung von Informationen.'),
  ('8.2.1', NULL, 'Richtlinien und Verfahren zur Informationsübertragung', NULL, 'Formale Richtlinien, Verfahren und Maßnahmen schützen die Übertragung von Informationen über sämtliche Arten von Kommunikationseinrichtungen.'),
  ('9', NULL, 'Anschaffung, Entwicklung und Instandhaltung von Systemen', NULL, 'Behandelt Sicherheitsanforderungen an Informationssysteme, sichere Entwicklung und den Schutz von Testdaten.'),
  ('9.1', NULL, 'Sicherheitsanforderungen an Informationssysteme', NULL, 'Informationssicherheit ist über den gesamten Lebenszyklus fester Bestandteil der Informationssysteme.'),
  ('9.1.1', NULL, 'Analyse der Informationssicherheitsanforderungen', NULL, 'Anforderungen an die Informationssicherheit werden in die Anforderungen an neue Informationssysteme und an Erweiterungen bestehender Systeme aufgenommen.'),
  ('9.2', NULL, 'Sicherheit in Entwicklungs- und Unterstützungsprozessen', NULL, 'Sicherheit wird im Entwicklungslebenszyklus von Informationssystemen konzipiert und umgesetzt.'),
  ('9.2.1', NULL, 'Richtlinie für sichere Entwicklung', NULL, 'Regeln für die Entwicklung von Software und Systemen sind festgelegt und werden bei Entwicklungen innerhalb der Organisation angewendet.'),
  ('9.3', NULL, 'Testdaten', NULL, 'Testdaten werden sorgfältig ausgewählt, geschützt und kontrolliert.'),
  ('9.3.1', NULL, 'Schutz von Testdaten', NULL, 'Die Organisation wählt Testdaten mit Bedacht aus, schützt sie und kontrolliert ihre Verwendung.'),
  ('10', NULL, 'Lieferantenbeziehungen', NULL, 'Behandelt Informationssicherheit in Lieferantenbeziehungen und die Steuerung der Leistungserbringung.'),
  ('10.1', NULL, 'Informationssicherheit in Lieferantenbeziehungen', NULL, 'Werte der Organisation, auf die Lieferanten zugreifen können, sind geschützt.'),
  ('10.1.1', NULL, 'Informationssicherheitsrichtlinie für Lieferantenbeziehungen', NULL, 'Anforderungen an die Informationssicherheit zur Verringerung der Risiken aus dem Zugriff von Lieferanten auf Werte der Organisation werden mit dem Lieferanten vereinbart und dokumentiert.'),
  ('10.2', NULL, 'Steuerung der Dienstleistungserbringung durch Lieferanten', NULL, 'Ein vereinbartes Niveau an Informationssicherheit und Leistungserbringung wird entsprechend den Lieferantenvereinbarungen aufrechterhalten.'),
  ('10.2.1', NULL, 'Überwachung und Überprüfung von Lieferantenleistungen', NULL, 'Die Organisation überwacht, überprüft und auditiert die Leistungserbringung ihrer Lieferanten regelmäßig.'),
  ('11', NULL, 'Management von Informationssicherheitsvorfällen', NULL, 'Behandelt eine einheitliche und wirksame Vorgehensweise beim Umgang mit Informationssicherheitsvorfällen einschließlich der Kommunikation über Sicherheitsereignisse.'),
  ('11.1', NULL, 'Handhabung von Informationssicherheitsvorfällen und Verbesserungen', NULL, 'Vorfälle werden gemeldet, bewertet und bearbeitet, und gewonnene Erkenntnisse werden festgehalten.'),
  ('11.1.1', NULL, 'Verantwortlichkeiten und Verfahren', NULL, 'Verantwortlichkeiten der Leitung und Verfahren sind festgelegt, damit auf Informationssicherheitsvorfälle schnell, wirksam und geordnet reagiert wird.'),
  ('11.1.2', NULL, 'Meldung von Informationssicherheitsereignissen', NULL, 'Informationssicherheitsereignisse werden über geeignete Meldewege so schnell wie möglich gemeldet.'),
  ('11.1.3', NULL, 'Lernen aus Informationssicherheitsvorfällen', NULL, 'Erkenntnisse aus der Analyse und Behebung von Vorfällen werden genutzt, um Wahrscheinlichkeit und Auswirkungen künftiger Vorfälle zu verringern.'),
  ('12', NULL, 'Business Continuity', NULL, 'Behandelt die Planung der Kontinuität der Informationssicherheit, Redundanzen und deren Überprüfung.'),
  ('12.1', NULL, 'Kontinuität der Informationssicherheit', NULL, 'Die Kontinuität der Informationssicherheit ist in das Business-Continuity-Management der Organisation eingebunden.'),
  ('12.1.1', NULL, 'Planung der Kontinuität der Informationssicherheit', NULL, 'Die Organisation bestimmt ihre Anforderungen an die Informationssicherheit und an die Fortführung des Informationssicherheitsmanagements in Krisensituationen.'),
  ('12.2', NULL, 'Redundanzen', NULL, 'Informationsverarbeitende Einrichtungen sind mit ausreichender Redundanz ausgelegt, um die Verfügbarkeitsanforderungen zu erfüllen.'),
  ('12.2.1', NULL, 'Verfügbarkeit informationsverarbeitender Einrichtungen', NULL, 'Informationsverarbeitende Einrichtungen werden redundant genug ausgelegt, damit die geforderte Verfügbarkeit erreicht wird.'),
  ('12.3', NULL, 'Überprüfung und Test', NULL, 'Business-Continuity-Pläne werden in regelmäßigen Abständen überprüft, bewertet und auf ihre Eignung getestet.'),
  ('12.3.1', NULL, 'Überprüfung und Bewertung der Business Continuity', NULL, 'Die Organisation überprüft die eingeführten Maßnahmen zur Kontinuität der Informationssicherheit regelmäßig auf Gültigkeit und Wirksamkeit.'),
  ('13', NULL, 'Compliance', NULL, 'Behandelt die Einhaltung gesetzlicher und vertraglicher Anforderungen sowie Überprüfungen der Informationssicherheit.'),
  ('13.1', NULL, 'Einhaltung gesetzlicher und vertraglicher Anforderungen', NULL, 'Verstöße gegen gesetzliche, behördliche oder vertragliche Verpflichtungen sowie gegen Sicherheitsanforderungen werden vermieden.'),
  ('13.1.1', NULL, 'Ermittlung anwendbarer Rechtsvorschriften', NULL, 'Alle relevanten gesetzlichen, behördlichen und vertraglichen Anforderungen und das Vorgehen der Organisation zu ihrer Erfüllung sind ausdrücklich ermittelt, dokumentiert und aktuell gehalten.'),
  ('13.2', NULL, 'Überprüfungen der Informationssicherheit', NULL, 'Informationssicherheit wird gemäß den Richtlinien und Verfahren der Organisation umgesetzt und betrieben.'),
  ('13.2.1', NULL, 'Unabhängige Überprüfung der Informationssicherheit', NULL, 'Der Ansatz der Organisation für das Informationssicherheitsmanagement und dessen Umsetzung werden in geplanten Abständen oder bei wesentlichen Änderungen unabhängig überprüft.'),
  ('PP', NULL, 'Prototypenschutz', NULL, 'Zusätzliche TISAX-Prüfkriterien zum Schutz von Prototypen und Vorserienfahrzeugen.'),
  ('PP.1', NULL, 'Physischer und umgebungsbezogener Schutz von Prototypen', NULL, 'Prototypen und Bauteile sind gegen unbefugten physischen Zugang, Fotografieren und Beobachtung geschützt.'),
  ('PP.1.1', NULL, 'Sicherheitsbereiche für Prototypen', NULL, 'Prototypenbereiche sind durch physische Abgrenzung, Zutrittsbeschränkungen, Sichtschutz und Tarnmaßnahmen gesichert.'),
  ('PP.2', NULL, 'Umgang mit und Transport von Prototypen', NULL, 'Handhabung, Transport und Versand von Prototypen erfolgen kontrolliert.'),
  ('PP.2.1', NULL, 'Kontrollen beim Prototypentransport', NULL, 'Prototypen werden nach festgelegten Verfahren transportiert, die Tarnung, sichere Verpackung und eine lückenlose Dokumentation der Verwahrkette gewährleisten.'),
  ('PP.3', NULL, 'Foto- und Filmaufnahmen von Prototypen', NULL, 'Maßnahmen verhindern unbefugtes Fotografieren, Filmen oder sonstiges Aufzeichnen von Prototypen.'),
  ('PP.3.1', NULL, 'Kontrolle von Aufnahmegeräten', NULL, 'Die Nutzung von Aufnahmegeräten wie Kameras und Smartphones ist in Prototypenbereichen eingeschränkt, und entsprechende Kontrollen werden durchgesetzt.'),
  ('DP', NULL, 'Datenschutz', NULL, 'Zusätzliche TISAX-Prüfkriterien zum Schutz personenbezogener Daten (Einhaltung der DSGVO).'),
  ('DP.1', NULL, 'Datenschutzorganisation', NULL, 'Ein Datenschutzbeauftragter ist benannt, und eine Datenschutz-Governance ist eingerichtet.'),
  ('DP.1.1', NULL, 'Datenschutzbeauftragter und Datenschutz-Governance', NULL, 'Ein Datenschutzbeauftragter ist benannt, Datenschutzrichtlinien sind dokumentiert, und Verarbeitungstätigkeiten werden in einem Verzeichnis geführt.'),
  ('DP.2', NULL, 'Betroffenenrechte und Verarbeitung', NULL, 'Die Rechte betroffener Personen werden gewahrt, und die Verarbeitung personenbezogener Daten entspricht den geltenden Vorschriften.'),
  ('DP.2.1', NULL, 'Management der Betroffenenrechte', NULL, 'Prozesse stellen sicher, dass Rechte betroffener Personen wie Auskunft, Berichtigung, Löschung und Datenübertragbarkeit innerhalb der gesetzlichen Fristen erfüllt werden.'),
  ('VS', NULL, 'Fahrzeugsicherheit', NULL, 'Zusätzliche TISAX-Prüfkriterien zur Sicherheit vernetzter und autonomer Fahrzeuge.'),
  ('VS.1', NULL, 'Sicherheit der Fahrzeugkommunikation', NULL, 'Kommunikationsschnittstellen und Datenflüsse vernetzter Fahrzeuge sind abgesichert.'),
  ('VS.1.1', NULL, 'Sicherheit fahrzeuginterner Netzwerke', NULL, 'Für fahrzeuginterne Netzwerke (CAN, Ethernet) sind Sicherheitsmaßnahmen umgesetzt, die unbefugten Zugriff auf Fahrzeugfunktionen und deren Manipulation verhindern.'),
  ('VS.2', NULL, 'Sicherheit der Fahrzeugsoftware', NULL, 'Fahrzeugsoftware einschließlich Firmware und Over-the-Air-Updates wird sicher entwickelt und verwaltet.'),
  ('VS.2.1', NULL, 'Sichere Mechanismen für Softwareupdates', NULL, 'Mechanismen für Softwareupdates von Fahrzeugsteuergeräten (ECUs), drahtlos (Over-the-Air) oder kabelgebunden, sind authentifiziert, integritätsgeschützt und gegen Rücksetzen auf ältere Versionen gesichert.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'vda_isa_tisax'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
