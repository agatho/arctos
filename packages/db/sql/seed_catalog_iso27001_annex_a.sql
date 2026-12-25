-- ============================================================================
-- ARCTOS Seed: ISO/IEC 27001:2022 Annex A — Normative Control Reference
-- Source: ISO/IEC 27001:2022 Annex A (aligned with ISO/IEC 27002:2022)
-- 4 Themes → 93 Controls (Statement of Applicability reference)
-- ============================================================================

-- Create catalog container
INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-270010000006',
  'ISO/IEC 27001:2022 Annex A',
  'Normative Annex A control reference from ISO/IEC 27001:2022. 93 controls in 4 themes for Statement of Applicability (SoA). Aligned with ISO/IEC 27002:2022.',
  'control', 'platform', 'iso_27001_2022_annex_a', '2022', true, '{isms}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "iso_27001_2022_annex_a" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('iso_27001_2022_annex_a', 'ISO/IEC 27001:2022 Anhang A', 'Normativer Anhang A der ISO/IEC 27001:2022 als Referenz der Maßnahmen. 93 Maßnahmen in 4 Themen für die Erklärung zur Anwendbarkeit (SoA). Abgestimmt auf ISO/IEC 27002:2022.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Theme A.5: Organizational controls (37 controls)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270010000006', 'A.5', 'Organizational controls', 'Controls related to organizational policies, responsibilities, governance and management of information security', 0, 500, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.1', 'Policies for information security', 'The organisation sets out an overall security policy plus supporting topic policies, has leadership approve them, makes sure staff and relevant outside parties know and confirm them, and revisits them periodically or after major change.', 1, 501, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.2', 'Information security roles and responsibilities', 'Makes clear which security roles exist in the organisation and who holds each of them, so that every security task has a named owner.', 1, 502, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.3', 'Segregation of duties', 'Keeps tasks and areas of responsibility that conflict with one another in separate hands, reducing the chance of error, misuse or fraud going unnoticed.', 1, 503, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.4', 'Management responsibilities', 'Leadership expects and makes sure that everyone working for the organisation follows its security policy, the topic policies and the related procedures in their daily work.', 1, 504, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.5', 'Contact with authorities', 'The organisation builds and keeps up working relationships with the public authorities that matter for its security, such as regulators and law enforcement.', 1, 505, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.6', 'Contact with special interest groups', 'Maintains ongoing links with security forums, specialist interest groups and professional bodies to exchange knowledge and stay informed about security practice.', 1, 506, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.7', 'Threat intelligence', 'Gathers and evaluates information about threats to the organisation''s information security so that it gains usable insight into the current threat landscape.', 1, 507, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.8', 'Information security in project management', 'Ensures that security considerations are a built-in part of how projects are run, from initiation through delivery, regardless of project type.', 1, 508, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270010000006', 'A.5.9', 'Inventory of information and other associated assets', 'The organisation records its information and related assets, together with their owners, in an inventory and keeps that record current.', 1, 509, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.10', 'Acceptable use of information and other associated assets', 'Documents and applies rules on how information and related assets may be used and how they are to be handled, so permitted use is clear to everyone.', 1, 510, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.11', 'Return of assets', 'Makes sure that staff and other parties hand back all organisational assets they hold when their role changes or their employment, contract or agreement ends.', 1, 511, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.12', 'Classification of information', 'Information is sorted into protection levels according to the organisation''s needs for confidentiality, integrity and availability and the expectations of relevant interested parties.', 1, 512, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.13', 'Labelling of information', 'Puts into practice procedures for marking information that match the organisation''s chosen classification scheme, so its protection level is visible.', 1, 513, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.14', 'Information transfer', 'Defines rules, procedures or agreements covering every channel used to move information, both inside the organisation and to or from external parties.', 1, 514, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.15', 'Access control', 'Sets up and enforces rules governing physical and logical access to information and related assets, derived from business and security requirements.', 1, 515, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.16', 'Identity management', 'Governs identities across their whole life, from creation through changes to removal, so each identity can be traced to a person or system.', 1, 516, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270010000006', 'A.5.17', 'Authentication information', 'A managed process governs how passwords and other authentication secrets are issued and handled, including guidance to staff on keeping them safe.', 1, 517, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.18', 'Access rights', 'Access rights to information and related assets are granted, periodically checked, adjusted and revoked in line with the organisation''s access control policy and rules.', 1, 518, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.19', 'Information security in supplier relationships', 'The organisation establishes and follows processes to control security risks that arise from using products or services delivered by suppliers.', 1, 519, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.20', 'Addressing information security within supplier agreements', 'Agrees the security requirements that apply with each supplier, tailored to the kind of relationship, and records them in the arrangement with that supplier.', 1, 520, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.21', 'Managing information security in the ICT supply chain', 'Puts processes in place to handle security risks stemming from the supply chain behind the ICT products and services the organisation relies on.', 1, 521, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.22', 'Monitoring, review and change management of supplier services', 'Regularly tracks, reviews and assesses how suppliers deliver services and protect information, and manages changes to those practices.', 1, 522, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.23', 'Information security for use of cloud services', 'Sets up processes for obtaining, using, administering and leaving cloud services that reflect the organisation''s own security requirements.', 1, 523, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.24', 'Information security incident management planning and preparation', 'Prepares the organisation to handle security incidents by setting up and communicating an incident management process along with clear roles and responsibilities.', 1, 524, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270010000006', 'A.5.25', 'Assessment and decision on information security events', 'Each reported security event is evaluated by the organisation, which then decides whether it should be treated as a security incident.', 1, 525, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.26', 'Response to information security incidents', 'Handles security incidents by following documented response procedures, so that the organisation reacts in a consistent and controlled way.', 1, 526, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.27', 'Learning from information security incidents', 'Uses lessons learned from past security incidents to reinforce and improve the organisation''s security controls.', 1, 527, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.28', 'Collection of evidence', 'Defines and applies procedures for identifying, gathering, acquiring and preserving evidence connected with security events, so it remains usable for later action.', 1, 528, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.29', 'Information security during disruption', 'Plans how the organisation keeps information security at a suitable level while operations are disrupted, for example during a crisis or outage.', 1, 529, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.30', 'ICT readiness for business continuity', 'Plans, implements, maintains and tests the readiness of ICT services so they support the organisation''s business continuity objectives and ICT continuity needs.', 1, 530, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.31', 'Legal, statutory, regulatory and contractual requirements', 'Identifies and documents the legal, regulatory and contractual obligations relevant to security, together with how the organisation meets them, and keeps this record current.', 1, 531, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.32', 'Intellectual property rights', 'The organisation has suitable procedures in place to respect and safeguard intellectual property rights, such as licences and copyrights.', 1, 532, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270010000006', 'A.5.33', 'Protection of records', 'Protects records against being lost, destroyed, falsified, or accessed or disclosed without authorisation, keeping them reliable for as long as they are needed.', 1, 533, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.34', 'Privacy and protection of PII', 'Identifies and fulfils the privacy and personal data protection requirements that apply to the organisation through law, regulation and contracts.', 1, 534, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.35', 'Independent review of information security', 'Has the organisation''s approach to information security and its implementation, covering people, processes and technology, reviewed by an independent party periodically and after significant change.', 1, 535, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.36', 'Compliance with policies, rules and standards for information security', 'Regularly checks whether the security policy, topic policies, rules and standards adopted by the organisation are actually being followed.', 1, 536, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.5.37', 'Documented operating procedures', 'Documents the operating procedures for information processing facilities and makes them available to the staff who rely on them.', 1, 537, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Theme A.6: People controls (8 controls)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270010000006', 'A.6', 'People controls', 'Controls related to individual people including screening, terms of employment, awareness, training and disciplinary processes', 0, 600, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.6.1', 'Screening', 'Verifies the background of prospective staff before they join and on an ongoing basis, in line with law and ethics and proportionate to business needs, information sensitivity and assessed risk.', 1, 601, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.6.2', 'Terms and conditions of employment', 'Employment contracts set out the information security responsibilities of both the employee and the organisation, so obligations are agreed from the start.', 1, 602, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.6.3', 'Information security awareness, education and training', 'Gives staff and relevant interested parties security awareness, education and training suited to their role, together with regular updates on the security policies and procedures.', 1, 603, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.6.4', 'Disciplinary process', 'Establishes and communicates a formal disciplinary process for dealing with staff and other relevant parties who breach the security policy.', 1, 604, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.6.5', 'Responsibilities after termination or change of employment', 'Defines which security obligations continue after someone leaves or changes role, communicates them to the persons concerned and enforces them.', 1, 605, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.6.6', 'Confidentiality or non-disclosure agreements', 'Identifies and documents confidentiality or non-disclosure agreements that reflect the organisation''s protection needs, reviews them regularly and has staff and relevant parties sign them.', 1, 606, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.6.7', 'Remote working', 'Applies security measures for staff working away from the organisation''s premises, protecting information that is accessed, processed or stored remotely.', 1, 607, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.6.8', 'Information security event reporting', 'Gives staff a way to report observed or suspected security events promptly through suitable channels, so the organisation learns of them early.', 1, 608, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Theme A.7: Physical controls (14 controls)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270010000006', 'A.7', 'Physical controls', 'Controls related to physical security of premises, equipment and physical media', 0, 700, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.1', 'Physical security perimeters', 'The organisation draws clear boundaries around sites and zones that hold information or related assets and uses those boundaries as a physical barrier against unauthorised access.', 1, 701, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.2', 'Physical entry', 'Restricts who can physically enter protected areas by controlling doors, gates, delivery points and other access points, so only authorised people get in.', 1, 702, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.3', 'Securing offices, rooms and facilities', 'Plans and puts in place physical protection for individual offices, rooms and facilities so that the information and equipment inside them are kept safe.', 1, 703, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.4', 'Physical security monitoring', 'Keeps sites under ongoing surveillance, for example with alarms, cameras or guards, to detect and respond to attempts at unauthorised physical entry.', 1, 704, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.5', 'Protecting against physical and environmental threats', 'Assesses and guards infrastructure against natural hazards such as fire, flood or storms as well as deliberate or accidental physical harm, through planned and implemented protective measures.', 1, 705, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.6', 'Working in secure areas', 'Sets out and applies rules for people working inside protected areas so that their presence and activities do not put the information and assets there at risk.', 1, 706, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.7', 'Clear desk and clear screen', 'The organisation sets and enforces rules that papers and removable media are put away and that unattended screens are locked or cleared, preventing casual disclosure.', 1, 707, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.8', 'Equipment siting and protection', 'Places equipment in suitable, safe locations and shields it from environmental risks, damage and unauthorised access.', 1, 708, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.9', 'Security of assets off-premises', 'Ensures that devices and other assets used or kept outside the organisation''s own premises, such as laptops taken home or on travel, receive adequate protection.', 1, 709, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.10', 'Storage media', 'Handles storage media securely at every stage from purchase through use and transport to disposal, following the organisation''s classification and handling rules.', 1, 710, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.11', 'Supporting utilities', 'Protects information processing facilities against outages of power, cooling, telecommunications and other supporting services, for example through backup supplies and monitoring.', 1, 711, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.12', 'Cabling security', 'Routes and shields power and data cabling, including cables for supporting services, so that it cannot easily be tapped, disrupted or damaged.', 1, 712, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.13', 'Equipment maintenance', 'Services and maintains equipment properly, in line with requirements, so that it keeps information available and does not compromise its integrity or confidentiality.', 1, 713, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.7.14', 'Secure disposal or re-use of equipment', 'Before equipment with storage is thrown away or reused, checks are made that any sensitive data and licensed software on it have been removed or securely wiped.', 1, 714, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Theme A.8: Technological controls (34 controls)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270010000006', 'A.8', 'Technological controls', 'Controls related to technology including endpoint devices, access, authentication, cryptography, secure development and network security', 0, 800, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.1', 'User endpoint devices', 'Secures laptops, phones, desktops and other end-user devices so that the information they hold, process or give access to stays protected.', 1, 801, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.2', 'Privileged access rights', 'Limits elevated administrator and superuser rights to those who need them and controls how such rights are granted, used and reviewed.', 1, 802, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.3', 'Information access restriction', 'Grants access to information and related assets only as permitted by the organisation''s access control policy, preventing unauthorised use.', 1, 803, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.4', 'Access to source code', 'Controls who may read or change source code, development tools and software libraries, so that code cannot be altered or exposed without authorisation.', 1, 804, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.5', 'Secure authentication', 'Puts in place robust login methods and procedures, such as strong passwords or multi-factor authentication, matched to the sensitivity of what is accessed and the access control policy.', 1, 805, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.6', 'Capacity management', 'Tracks how computing, storage and network resources are used and scales them to meet present and anticipated demand, avoiding shortages that affect availability.', 1, 806, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.7', 'Protection against malware', 'Defends systems against viruses and other malicious software with technical safeguards, combined with user awareness so staff recognise and avoid malware threats.', 1, 807, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.8', 'Management of technical vulnerabilities', 'Collects information on technical weaknesses in the systems in use, assesses how exposed the organisation is to them and takes suitable action such as patching or mitigation.', 1, 808, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270010000006', 'A.8.9', 'Configuration management', 'Defines secure baseline settings for hardware, software, services and networks, documents and applies them, and keeps them under monitoring and periodic review.', 1, 809, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.10', 'Information deletion', 'Removes information from systems, devices and other storage once it is no longer needed, reducing the risk of unnecessary exposure.', 1, 810, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.11', 'Data masking', 'Hides or obscures sensitive data, for example through pseudonymisation or anonymisation, as required by access control and related policies, business needs and applicable law.', 1, 811, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.12', 'Data leakage prevention', 'Uses measures to detect and stop sensitive information from leaving the organisation without authorisation via systems, networks or other devices that handle it.', 1, 812, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.13', 'Information backup', 'Keeps backups of information, software and systems in line with the backup policy and tests them regularly to confirm they can be restored.', 1, 813, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.14', 'Redundancy of information processing facilities', 'Builds enough duplicate capacity into information processing facilities that services stay available when a component fails, in line with availability needs.', 1, 814, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.15', 'Logging', 'Records user activity, exceptions, faults and other relevant events in logs, which are kept, safeguarded against tampering and reviewed.', 1, 815, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.16', 'Monitoring activities', 'Watches networks, systems and applications for unusual behaviour and acts on what is found to assess whether a security incident may be occurring.', 1, 816, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270010000006', 'A.8.17', 'Clock synchronization', 'Aligns the system clocks of the organisation''s information processing systems with approved reference time sources, so that logs and events can be correlated reliably.', 1, 817, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.18', 'Use of privileged utility programs', 'Strictly limits and controls the use of utility programs that are able to bypass system or application security controls.', 1, 818, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.19', 'Installation of software on operational systems', 'Controls how software is installed on live systems through defined procedures and measures, preventing unauthorised or insecure installations.', 1, 819, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.20', 'Networks security', 'Protects networks and network devices through secure configuration, management and control, so that information in connected systems and applications is safeguarded.', 1, 820, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.21', 'Security of network services', 'Determines the security features, service levels and requirements for network services, whether in-house or outsourced, puts them in place and monitors them.', 1, 821, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.22', 'Segregation of networks', 'Divides networks into separate segments for different groups of services, users and systems to limit the spread of attacks and unauthorised access.', 1, 822, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.23', 'Web filtering', 'Controls which external websites can be reached, for example by blocking known malicious sites, to lower the risk of exposure to harmful content.', 1, 823, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.24', 'Use of cryptography', 'Establishes and applies rules on how encryption and other cryptographic techniques are used effectively, including how cryptographic keys are managed.', 1, 824, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-270010000006', 'A.8.25', 'Secure development life cycle', 'Sets and follows rules that build security into the whole process of developing software and systems.', 1, 825, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.26', 'Application security requirements', 'Determines, documents and approves the security requirements an application needs to meet, both when it is built in-house and when it is bought.', 1, 826, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.27', 'Secure system architecture and engineering principles', 'Defines and documents principles for designing and building secure systems, keeps them up to date and applies them in all system development work.', 1, 827, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.28', 'Secure coding', 'Developers follow secure coding practices when writing software, reducing the likelihood of security flaws in the code.', 1, 828, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.29', 'Security testing in development and acceptance', 'Defines security testing activities and carries them out as part of development and before systems are accepted into use.', 1, 829, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.30', 'Outsourced development', 'When system development is outsourced, the organisation steers the supplier''s work and monitors and reviews it to make sure its security needs are met.', 1, 830, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.31', 'Separation of development, test and production environments', 'Keeps development, test and live environments apart and protects each of them, so that work in one cannot compromise another.', 1, 831, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.32', 'Change management', 'Applies a controlled change management process to changes in information systems and processing facilities, so that changes are assessed, approved and tracked.', 1, 832, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.33', 'Test information', 'Chooses data used for testing carefully and protects and manages it, particularly where it is derived from real or sensitive information.', 1, 833, 'active'),
('c0000000-0000-0000-0000-270010000006', 'A.8.34', 'Protection of information systems during audit testing', 'Plans audits and other assurance tests on live systems and agrees them in advance between the testers and responsible management, minimising disruption to operations.', 1, 834, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "iso_27001_2022_annex_a" — generated from sql/catalog-i18n/iso_27001_2022_annex_a.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('A.5', NULL, 'Organisatorische Maßnahmen', NULL, 'Maßnahmen zu Leitlinien, Verantwortlichkeiten, Governance und zur Steuerung der Informationssicherheit in der Organisation.'),
  ('A.5.1', NULL, 'Informationssicherheitsrichtlinien', NULL, 'Die Organisation legt eine Informationssicherheitsleitlinie und themenspezifische Richtlinien fest, lässt sie von der Leitung freigeben, macht sie den Beschäftigten und relevanten interessierten Parteien bekannt und lässt sich die Kenntnisnahme bestätigen. Die Dokumente werden regelmäßig sowie bei wesentlichen Änderungen überprüft.'),
  ('A.5.2', NULL, 'Rollen und Verantwortlichkeiten für Informationssicherheit', NULL, 'Regelt, welche Rollen und Verantwortlichkeiten es für die Informationssicherheit gibt und wem sie zugewiesen sind.'),
  ('A.5.3', NULL, 'Aufgabentrennung', NULL, 'Stellt sicher, dass miteinander unvereinbare Aufgaben und Verantwortungsbereiche voneinander getrennt sind.'),
  ('A.5.4', NULL, 'Verantwortung der Leitung', NULL, 'Die Leitung sorgt dafür, dass alle Beschäftigten die Informationssicherheit gemäß der Leitlinie, den themenspezifischen Richtlinien und den Verfahren der Organisation umsetzen.'),
  ('A.5.5', NULL, 'Kontakt zu Behörden', NULL, 'Die Organisation baut Kontakte zu den für sie zuständigen Behörden auf und pflegt sie dauerhaft.'),
  ('A.5.6', NULL, 'Kontakt zu Interessengruppen', NULL, 'Die Organisation pflegt Kontakte zu Fachgruppen, Sicherheitsforen und Berufsverbänden, um sich fachlich auszutauschen.'),
  ('A.5.7', NULL, 'Threat Intelligence', NULL, 'Informationen über Bedrohungen der Informationssicherheit werden gesammelt und ausgewertet, um daraus verwertbare Erkenntnisse über die Bedrohungslage zu gewinnen.'),
  ('A.5.8', NULL, 'Informationssicherheit im Projektmanagement', NULL, 'Stellt sicher, dass Belange der Informationssicherheit fester Bestandteil des Projektmanagements sind.'),
  ('A.5.9', NULL, 'Inventar der Informationen und zugehörigen Werte', NULL, 'Die Organisation erfasst ihre Informationen und die damit verbundenen Werte einschließlich der jeweiligen Eigentümer in einem Inventar und hält dieses aktuell.'),
  ('A.5.10', NULL, 'Zulässige Nutzung von Informationen und zugehörigen Werten', NULL, 'Regelt in dokumentierter Form, wie Informationen und zugehörige Werte genutzt werden dürfen und wie mit ihnen umzugehen ist, und setzt diese Regeln in der Praxis um.'),
  ('A.5.11', NULL, 'Rückgabe von Werten', NULL, 'Stellt sicher, dass Beschäftigte und sonstige Beteiligte bei einem Wechsel oder am Ende ihres Beschäftigungs- oder Vertragsverhältnisses alle Werte der Organisation zurückgeben, die sie in Besitz haben.'),
  ('A.5.12', NULL, 'Klassifizierung von Informationen', NULL, 'Die Organisation stuft Informationen nach ihrem Schutzbedarf hinsichtlich Vertraulichkeit, Integrität und Verfügbarkeit sowie nach den Anforderungen relevanter interessierter Parteien ein.'),
  ('A.5.13', NULL, 'Kennzeichnung von Informationen', NULL, 'Die Organisation entwickelt passend zu ihrem Klassifizierungsschema Verfahren zur Kennzeichnung von Informationen und wendet sie an.'),
  ('A.5.14', NULL, 'Informationsübertragung', NULL, 'Für jede Art der Übermittlung von Informationen innerhalb der Organisation und im Austausch mit Dritten bestehen Regeln, Verfahren oder Vereinbarungen.'),
  ('A.5.15', NULL, 'Zugangssteuerung', NULL, 'Die Organisation legt auf Basis geschäftlicher und sicherheitsbezogener Anforderungen Regeln für den physischen und logischen Zugang zu Informationen und zugehörigen Werten fest und setzt sie um.'),
  ('A.5.16', NULL, 'Identitätsmanagement', NULL, 'Regelt die Verwaltung von Identitäten über ihren gesamten Lebenszyklus hinweg.'),
  ('A.5.17', NULL, 'Authentisierungsinformationen', NULL, 'Vergabe und Verwaltung von Authentisierungsinformationen wie Passwörtern folgen einem geregelten Prozess, der auch die Unterweisung der Beschäftigten im sachgerechten Umgang damit umfasst.'),
  ('A.5.18', NULL, 'Zugriffsrechte', NULL, 'Zugriffsrechte auf Informationen und zugehörige Werte werden gemäß der Richtlinie und den Regeln zur Zugangssteuerung vergeben, regelmäßig überprüft, angepasst und entzogen.'),
  ('A.5.19', NULL, 'Informationssicherheit in Lieferantenbeziehungen', NULL, 'Die Organisation führt Prozesse und Verfahren ein, mit denen sie die Informationssicherheitsrisiken aus der Nutzung von Produkten und Dienstleistungen ihrer Lieferanten steuert.'),
  ('A.5.20', NULL, 'Informationssicherheit in Lieferantenvereinbarungen', NULL, 'Mit jedem Lieferanten werden je nach Art der Geschäftsbeziehung die maßgeblichen Anforderungen an die Informationssicherheit festgelegt und vereinbart.'),
  ('A.5.21', NULL, 'Steuerung der Informationssicherheit in der IKT-Lieferkette', NULL, 'Die Organisation führt Prozesse und Verfahren ein, um Informationssicherheitsrisiken in der Lieferkette für IKT-Produkte und -Dienstleistungen zu steuern.'),
  ('A.5.22', NULL, 'Überwachung, Überprüfung und Änderungsmanagement von Lieferantenleistungen', NULL, 'Die Organisation überwacht und bewertet regelmäßig die Sicherheitspraxis und die Leistungserbringung ihrer Lieferanten und steuert Änderungen daran.'),
  ('A.5.23', NULL, 'Informationssicherheit bei der Nutzung von Cloud-Diensten', NULL, 'Die Organisation regelt Beschaffung, Nutzung, Verwaltung und Beendigung von Cloud-Diensten entsprechend ihren Anforderungen an die Informationssicherheit.'),
  ('A.5.24', NULL, 'Planung und Vorbereitung der Handhabung von Informationssicherheitsvorfällen', NULL, 'Die Organisation bereitet sich auf die Bewältigung von Informationssicherheitsvorfällen vor, indem sie Prozesse, Rollen und Verantwortlichkeiten dafür festlegt, einführt und bekannt macht.'),
  ('A.5.25', NULL, 'Bewertung von und Entscheidung über Informationssicherheitsereignisse', NULL, 'Informationssicherheitsereignisse werden bewertet, und es wird entschieden, ob sie als Informationssicherheitsvorfall einzustufen sind.'),
  ('A.5.26', NULL, 'Reaktion auf Informationssicherheitsvorfälle', NULL, 'Auf Informationssicherheitsvorfälle wird nach dokumentierten Verfahren reagiert.'),
  ('A.5.27', NULL, 'Lernen aus Informationssicherheitsvorfällen', NULL, 'Erkenntnisse aus bewältigten Informationssicherheitsvorfällen fließen in die Stärkung und Verbesserung der Sicherheitsmaßnahmen ein.'),
  ('A.5.28', NULL, 'Sammeln von Beweismaterial', NULL, 'Die Organisation legt Verfahren fest, nach denen Beweismaterial zu Informationssicherheitsereignissen identifiziert, gesammelt, gesichert und aufbewahrt wird, und wendet sie an.'),
  ('A.5.29', NULL, 'Informationssicherheit bei Störungen', NULL, 'Die Organisation plant, wie sie ein angemessenes Sicherheitsniveau auch während einer Störung oder Unterbrechung aufrechterhält.'),
  ('A.5.30', NULL, 'IKT-Bereitschaft für Business Continuity', NULL, 'Die Bereitschaft der IKT wird anhand der Business-Continuity-Ziele und der IKT-Kontinuitätsanforderungen geplant, umgesetzt, aufrechterhalten und getestet.'),
  ('A.5.31', NULL, 'Rechtliche, regulatorische und vertragliche Anforderungen', NULL, 'Die für die Informationssicherheit maßgeblichen rechtlichen, regulatorischen und vertraglichen Anforderungen sowie der Ansatz zu ihrer Erfüllung werden ermittelt, dokumentiert und aktuell gehalten.'),
  ('A.5.32', NULL, 'Geistige Eigentumsrechte', NULL, 'Die Organisation schützt geistige Eigentumsrechte durch geeignete Verfahren.'),
  ('A.5.33', NULL, 'Schutz von Aufzeichnungen', NULL, 'Aufzeichnungen werden vor Verlust, Vernichtung, Verfälschung sowie unbefugtem Zugriff und unbefugter Weitergabe geschützt.'),
  ('A.5.34', NULL, 'Privatsphäre und Schutz personenbezogener Daten', NULL, 'Die Organisation ermittelt die gesetzlichen, regulatorischen und vertraglichen Anforderungen an den Schutz der Privatsphäre und personenbezogener Daten (PII) und erfüllt sie.'),
  ('A.5.35', NULL, 'Unabhängige Überprüfung der Informationssicherheit', NULL, 'Der Ansatz der Organisation zur Steuerung der Informationssicherheit und seine Umsetzung in Bezug auf Personen, Prozesse und Technik werden in geplanten Abständen sowie bei wesentlichen Änderungen unabhängig überprüft.'),
  ('A.5.36', NULL, 'Einhaltung von Richtlinien, Regeln und Standards zur Informationssicherheit', NULL, 'Es wird regelmäßig überprüft, ob die Informationssicherheitsleitlinie, die themenspezifischen Richtlinien sowie die festgelegten Regeln und Standards eingehalten werden.'),
  ('A.5.37', NULL, 'Dokumentierte Betriebsabläufe', NULL, 'Betriebsverfahren für informationsverarbeitende Einrichtungen werden dokumentiert und den Beschäftigten, die sie benötigen, zur Verfügung gestellt.'),
  ('A.6', NULL, 'Personenbezogene Maßnahmen', NULL, 'Maßnahmen, die sich auf Personen beziehen, etwa Sicherheitsüberprüfung, Beschäftigungsbedingungen, Sensibilisierung, Schulung und Disziplinarverfahren.'),
  ('A.6.1', NULL, 'Sicherheitsüberprüfung', NULL, 'Bewerberinnen und Bewerber werden vor dem Eintritt und danach fortlaufend einer Hintergrundprüfung unterzogen, die rechtliche und ethische Vorgaben beachtet und in ihrem Umfang den geschäftlichen Anforderungen, der Klassifizierung der zugänglichen Informationen und den Risiken entspricht.'),
  ('A.6.2', NULL, 'Beschäftigungsbedingungen', NULL, 'In den Arbeitsverträgen sind die Verantwortlichkeiten der Beschäftigten und der Organisation für die Informationssicherheit festgehalten.'),
  ('A.6.3', NULL, 'Sensibilisierung, Ausbildung und Schulung zur Informationssicherheit', NULL, 'Beschäftigte und relevante interessierte Parteien werden ihrer Funktion entsprechend für Informationssicherheit sensibilisiert und geschult und regelmäßig über Leitlinie, Richtlinien und Verfahren auf dem Laufenden gehalten.'),
  ('A.6.4', NULL, 'Disziplinarverfahren', NULL, 'Die Organisation führt ein formelles und bekannt gemachtes Disziplinarverfahren für Verstöße von Beschäftigten und anderen Beteiligten gegen die Informationssicherheitsleitlinie ein.'),
  ('A.6.5', NULL, 'Verantwortlichkeiten nach Beendigung oder Wechsel der Beschäftigung', NULL, 'Regelt, welche Pflichten zur Informationssicherheit nach dem Ausscheiden oder einem Stellenwechsel fortbestehen, macht sie den Betroffenen bekannt und setzt sie durch.'),
  ('A.6.6', NULL, 'Vertraulichkeits- oder Geheimhaltungsvereinbarungen', NULL, 'Die Organisation ermittelt den Bedarf an Vertraulichkeits- und Geheimhaltungsvereinbarungen zum Schutz von Informationen, dokumentiert sie, überprüft sie regelmäßig und lässt sie von Beschäftigten und relevanten Parteien unterzeichnen.'),
  ('A.6.7', NULL, 'Mobiles Arbeiten', NULL, 'Für Tätigkeiten außerhalb der Räumlichkeiten der Organisation gelten Sicherheitsmaßnahmen, die die dort genutzten, verarbeiteten oder gespeicherten Informationen schützen.'),
  ('A.6.8', NULL, 'Meldung von Informationssicherheitsereignissen', NULL, 'Die Organisation bietet den Beschäftigten geeignete Kanäle, um beobachtete oder vermutete Informationssicherheitsereignisse zeitnah zu melden.'),
  ('A.7', NULL, 'Physische Maßnahmen', NULL, 'Maßnahmen zur physischen Sicherheit von Räumlichkeiten, Geräten und physischen Datenträgern.'),
  ('A.7.1', NULL, 'Physische Sicherheitsperimeter', NULL, 'Bereiche mit Informationen und zugehörigen Werten werden durch festgelegte Sicherheitsperimeter geschützt.'),
  ('A.7.2', NULL, 'Physischer Zutritt', NULL, 'Sicherheitsbereiche sind durch geeignete Zutrittskontrollen und kontrollierte Zugangspunkte geschützt.'),
  ('A.7.3', NULL, 'Sicherung von Büros, Räumen und Einrichtungen', NULL, 'Für Büros, Räume und Einrichtungen werden physische Schutzmaßnahmen geplant und umgesetzt.'),
  ('A.7.4', NULL, 'Physische Sicherheitsüberwachung', NULL, 'Die Räumlichkeiten werden laufend auf unbefugten physischen Zutritt überwacht.'),
  ('A.7.5', NULL, 'Schutz vor physischen und umweltbedingten Bedrohungen', NULL, 'Gegen physische und umweltbedingte Bedrohungen der Infrastruktur, etwa Naturkatastrophen oder vorsätzliche und unbeabsichtigte Einwirkungen, werden Schutzmaßnahmen geplant und umgesetzt.'),
  ('A.7.6', NULL, 'Arbeiten in Sicherheitsbereichen', NULL, 'Für die Arbeit in Sicherheitsbereichen werden eigene Schutzmaßnahmen geplant und umgesetzt.'),
  ('A.7.7', NULL, 'Aufgeräumter Arbeitsplatz und Bildschirmsperre', NULL, 'Regelt, dass Unterlagen und Wechseldatenträger nicht offen liegen bleiben und Bildschirme informationsverarbeitender Einrichtungen gesperrt werden, und setzt diese Regeln angemessen durch.'),
  ('A.7.8', NULL, 'Platzierung und Schutz von Geräten', NULL, 'Geräte werden an sicheren Standorten aufgestellt und vor Gefährdungen geschützt.'),
  ('A.7.9', NULL, 'Sicherheit von Werten außerhalb der Räumlichkeiten', NULL, 'Werte, die außerhalb der Räumlichkeiten der Organisation eingesetzt werden, sind geschützt.'),
  ('A.7.10', NULL, 'Speichermedien', NULL, 'Speichermedien werden über ihren gesamten Lebenszyklus von der Beschaffung über Nutzung und Transport bis zur Entsorgung gemäß Klassifizierungsschema und Handhabungsvorgaben verwaltet.'),
  ('A.7.11', NULL, 'Versorgungseinrichtungen', NULL, 'Informationsverarbeitende Einrichtungen sind gegen Stromausfälle und andere Störungen der unterstützenden Versorgungseinrichtungen geschützt.'),
  ('A.7.12', NULL, 'Sicherheit der Verkabelung', NULL, 'Strom-, Daten- und Versorgungskabel sind gegen Abhören, Störeinflüsse und Beschädigung geschützt.'),
  ('A.7.13', NULL, 'Instandhaltung von Geräten', NULL, 'Geräte werden ordnungsgemäß gewartet, damit Verfügbarkeit, Integrität und Vertraulichkeit der Informationen gewahrt bleiben.'),
  ('A.7.14', NULL, 'Sichere Entsorgung oder Wiederverwendung von Geräten', NULL, 'Vor Entsorgung oder Wiederverwendung von Geräten mit Speichermedien wird geprüft, dass sensible Daten und lizenzierte Software entfernt oder sicher überschrieben wurden.'),
  ('A.8', NULL, 'Technologische Maßnahmen', NULL, 'Maßnahmen im Bereich der Technik, darunter Endgeräte, Zugang, Authentisierung, Kryptografie, sichere Entwicklung und Netzwerksicherheit.'),
  ('A.8.1', NULL, 'Endgeräte der Benutzer', NULL, 'Informationen, die auf Endgeräten der Benutzer gespeichert, verarbeitet oder über sie zugänglich sind, werden geschützt.'),
  ('A.8.2', NULL, 'Privilegierte Zugriffsrechte', NULL, 'Vergabe und Nutzung privilegierter Zugriffsrechte werden eingeschränkt und gesteuert.'),
  ('A.8.3', NULL, 'Einschränkung des Informationszugriffs', NULL, 'Der Zugriff auf Informationen und zugehörige Werte wird gemäß der Richtlinie zur Zugangssteuerung beschränkt.'),
  ('A.8.4', NULL, 'Zugriff auf den Quellcode', NULL, 'Lese- und Schreibzugriffe auf Quellcode, Entwicklungswerkzeuge und Softwarebibliotheken werden angemessen gesteuert.'),
  ('A.8.5', NULL, 'Sichere Authentisierung', NULL, 'Die Organisation setzt sichere Authentisierungstechniken und -verfahren ein, die sich an den Zugriffsbeschränkungen und der Richtlinie zur Zugangssteuerung ausrichten.'),
  ('A.8.6', NULL, 'Kapazitätssteuerung', NULL, 'Die Nutzung von Ressourcen wird überwacht und an den aktuellen und erwarteten Kapazitätsbedarf angepasst.'),
  ('A.8.7', NULL, 'Schutz vor Schadsoftware', NULL, 'Schutzmaßnahmen gegen Schadsoftware werden umgesetzt und durch eine angemessene Sensibilisierung der Benutzer ergänzt.'),
  ('A.8.8', NULL, 'Handhabung technischer Schwachstellen', NULL, 'Die Organisation beschafft Informationen zu technischen Schwachstellen ihrer Systeme, bewertet, wie stark sie diesen ausgesetzt ist, und ergreift geeignete Gegenmaßnahmen.'),
  ('A.8.9', NULL, 'Konfigurationsmanagement', NULL, 'Konfigurationen einschließlich der Sicherheitseinstellungen von Hardware, Software, Diensten und Netzen werden festgelegt, dokumentiert, umgesetzt, überwacht und überprüft.'),
  ('A.8.10', NULL, 'Löschung von Informationen', NULL, 'Informationen in Systemen, auf Geräten und anderen Speichermedien werden gelöscht, sobald sie nicht mehr benötigt werden.'),
  ('A.8.11', NULL, 'Datenmaskierung', NULL, 'Daten werden entsprechend der Richtlinie zur Zugangssteuerung und weiteren themenspezifischen Richtlinien, den geschäftlichen Anforderungen und den gesetzlichen Vorgaben maskiert.'),
  ('A.8.12', NULL, 'Verhinderung von Datenabfluss', NULL, 'Systeme, Netze und Geräte, die sensible Informationen verarbeiten, speichern oder übertragen, werden durch Maßnahmen gegen Datenabfluss (Data Leakage Prevention) geschützt.'),
  ('A.8.13', NULL, 'Datensicherung', NULL, 'Sicherungskopien von Informationen, Software und Systemen werden gemäß der themenspezifischen Richtlinie zur Datensicherung erstellt, aufbewahrt und regelmäßig getestet.'),
  ('A.8.14', NULL, 'Redundanz informationsverarbeitender Einrichtungen', NULL, 'Informationsverarbeitende Einrichtungen sind so redundant ausgelegt, dass die Verfügbarkeitsanforderungen erfüllt werden.'),
  ('A.8.15', NULL, 'Protokollierung', NULL, 'Aktivitäten, Ausnahmen, Fehler und andere relevante Ereignisse werden protokolliert; die Protokolle werden gespeichert, geschützt und ausgewertet.'),
  ('A.8.16', NULL, 'Überwachung von Aktivitäten', NULL, 'Netze, Systeme und Anwendungen werden auf auffälliges Verhalten überwacht, und mögliche Informationssicherheitsvorfälle werden mit geeigneten Maßnahmen bewertet.'),
  ('A.8.17', NULL, 'Uhrensynchronisation', NULL, 'Die Systemuhren der informationsverarbeitenden Systeme werden mit freigegebenen Zeitquellen synchronisiert.'),
  ('A.8.18', NULL, 'Verwendung privilegierter Hilfsprogramme', NULL, 'Hilfsprogramme, mit denen sich System- und Anwendungskontrollen umgehen lassen, werden nur eingeschränkt und unter strenger Kontrolle eingesetzt.'),
  ('A.8.19', NULL, 'Installation von Software auf Systemen im Betrieb', NULL, 'Die Installation von Software auf Systemen im Betrieb erfolgt nach festgelegten Verfahren und Maßnahmen, die einen sicheren Ablauf gewährleisten.'),
  ('A.8.20', NULL, 'Netzwerksicherheit', NULL, 'Netze und Netzwerkgeräte werden abgesichert, verwaltet und kontrolliert, um Informationen in Systemen und Anwendungen zu schützen.'),
  ('A.8.21', NULL, 'Sicherheit von Netzwerkdiensten', NULL, 'Sicherheitsmechanismen, Dienstgüte und Anforderungen an Netzwerkdienste werden festgelegt, umgesetzt und überwacht.'),
  ('A.8.22', NULL, 'Trennung von Netzen', NULL, 'Gruppen von Informationsdiensten, Benutzern und Informationssystemen werden in voneinander getrennten Netzbereichen betrieben.'),
  ('A.8.23', NULL, 'Webfilterung', NULL, 'Der Zugriff auf externe Websites wird gesteuert, um die Gefährdung durch schädliche Inhalte zu verringern.'),
  ('A.8.24', NULL, 'Einsatz von Kryptografie', NULL, 'Regeln für den wirksamen Einsatz von Kryptografie einschließlich der Verwaltung kryptografischer Schlüssel werden festgelegt und umgesetzt.'),
  ('A.8.25', NULL, 'Lebenszyklus der sicheren Entwicklung', NULL, 'Für die sichere Entwicklung von Software und Systemen werden Regeln festgelegt und angewendet.'),
  ('A.8.26', NULL, 'Sicherheitsanforderungen an Anwendungen', NULL, 'Bei Entwicklung oder Beschaffung von Anwendungen werden die Anforderungen an die Informationssicherheit ermittelt, spezifiziert und freigegeben.'),
  ('A.8.27', NULL, 'Grundsätze für sichere Systemarchitektur und Systementwicklung', NULL, 'Grundsätze für die Entwicklung sicherer Systeme werden festgelegt, dokumentiert, gepflegt und in allen Entwicklungsvorhaben für Informationssysteme angewendet.'),
  ('A.8.28', NULL, 'Sichere Programmierung', NULL, 'Bei der Softwareentwicklung werden Grundsätze der sicheren Programmierung angewendet.'),
  ('A.8.29', NULL, 'Sicherheitstests in Entwicklung und Abnahme', NULL, 'Im Entwicklungslebenszyklus werden Prozesse für Sicherheitstests festgelegt und umgesetzt.'),
  ('A.8.30', NULL, 'Ausgelagerte Entwicklung', NULL, 'Die Organisation steuert, überwacht und überprüft die Tätigkeiten im Rahmen ausgelagerter Systementwicklung.'),
  ('A.8.31', NULL, 'Trennung von Entwicklungs-, Test- und Produktionsumgebungen', NULL, 'Entwicklungs-, Test- und Produktionsumgebungen werden voneinander getrennt und jeweils abgesichert.'),
  ('A.8.32', NULL, 'Änderungsmanagement', NULL, 'Änderungen an informationsverarbeitenden Einrichtungen und Informationssystemen unterliegen festgelegten Verfahren des Änderungsmanagements.'),
  ('A.8.33', NULL, 'Testdaten', NULL, 'Testdaten werden sorgfältig ausgewählt, geschützt und verwaltet.'),
  ('A.8.34', NULL, 'Schutz von Informationssystemen während Audittests', NULL, 'Audittests und andere Prüfaktivitäten an Systemen im Betrieb werden zwischen den Prüfenden und der zuständigen Leitung geplant und abgestimmt.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'iso_27001_2022_annex_a'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
