-- ============================================================================
-- ARCTOS Seed: CIS Critical Security Controls v8
-- Source: Center for Internet Security (CIS Controls v8, May 2021)
-- 18 Controls + Key Safeguards with Implementation Group (IG1/IG2/IG3) metadata.
-- Used for cross-framework mapping to ISO 27002 and NIST CSF.
--
-- Metadata convention:
--   metadata.ig1 / ig2 / ig3 : boolean — in which IG is this safeguard
--     mandatory? (IG2 includes IG1, IG3 includes IG1+IG2.)
--   metadata.ig_scope       : 'all' (Level-0 Control) | 'ig1' | 'ig2' | 'ig3'
--   metadata.framework      : 'cis_controls_v8'
--
-- This allows checklists to be generated per IG and controls to be shown in the
-- catalogue UI with IG badges. See also migration
-- 0289_cis_ig_metadata.sql (backfill for old installations).
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active)
VALUES ('c0000000-0000-0000-0000-c150c74201a8', 'CIS Critical Security Controls v8', 'CIS Controls v8 — 18 Controls with 153 Safeguards in 3 Implementation Groups (IG1/IG2/IG3)', 'control', 'platform', 'cis_controls_v8', '8.0', true)
ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "cis_controls_v8" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('cis_controls_v8', 'CIS Critical Security Controls v8', 'CIS Controls v8 – 18 Controls mit 153 Safeguards in 3 Implementierungsgruppen (IG1/IG2/IG3)')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ── Level-0 controls (all IGs relevant) ────────────────────────────────────
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-01', 'Inventory and Control of Enterprise Assets', 'Actively manage all enterprise assets connected to the infrastructure to accurately know the totality of assets that need to be monitored and protected.', 0, 1, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-02', 'Inventory and Control of Software Assets', 'Actively manage all software on the network so that only authorized software is installed and can execute.', 0, 2, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03', 'Data Protection', 'Develop processes and technical controls to identify, classify, securely handle, retain, and dispose of data.', 0, 3, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04', 'Secure Configuration of Enterprise Assets and Software', 'Establish and maintain the secure configuration of enterprise assets and software.', 0, 4, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-05', 'Account Management', 'Use processes and tools to assign and manage authorization to credentials for user accounts.', 0, 5, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-06', 'Access Control Management', 'Use processes and tools to create, assign, manage, and revoke access credentials and privileges.', 0, 6, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-07', 'Continuous Vulnerability Management', 'Develop a plan to continuously assess and track vulnerabilities on all enterprise assets.', 0, 7, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08', 'Audit Log Management', 'Collect, alert, review, and retain audit logs of events that could help detect, understand, or recover from an attack.', 0, 8, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-09', 'Email and Web Browser Protections', 'Improve protections and detections of threats from email and web vectors.', 0, 9, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-10', 'Malware Defenses', 'Prevent or control the installation, spread, and execution of malicious applications, code, or scripts.', 0, 10, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-11', 'Data Recovery', 'Establish and maintain data recovery practices sufficient to restore in-scope enterprise assets to a pre-incident and trusted state.', 0, 11, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-12', 'Network Infrastructure Management', 'Establish and maintain the secure configuration and management of network infrastructure.', 0, 12, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13', 'Network Monitoring and Defense', 'Operate processes and tooling to establish and maintain comprehensive network monitoring and defense.', 0, 13, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-14', 'Security Awareness and Skills Training', 'Establish and maintain a security awareness program to influence behavior to be security conscious.', 0, 14, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-15', 'Service Provider Management', 'Develop a process to evaluate service providers who hold sensitive data or are responsible for critical IT platforms.', 0, 15, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16', 'Application Software Security', 'Manage the security life cycle of in-house developed, hosted, or acquired software.', 0, 16, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-17', 'Incident Response Management', 'Establish a program to develop and maintain an incident response capability.', 0, 17, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-18', 'Penetration Testing', 'Test the effectiveness and resiliency of enterprise assets through identifying and exploiting weaknesses in controls.', 0, 18, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'all', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ── Level-1-Safeguards IG1 (Essential Cyber Hygiene) ───────────────────────
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-01.1', 'Establish and Maintain Detailed Enterprise Asset Inventory', 'Maintain an accurate, detailed, and up-to-date inventory of all enterprise assets with the potential to store or process data. IG1.', 1, 101, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.1', 'Establish and Maintain a Secure Configuration Process', 'Establish and maintain a secure configuration process for enterprise assets and software. IG1.', 1, 401, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-05.3', 'Disable Dormant Accounts', 'Delete or disable any dormant accounts after a period of 45 days of inactivity. IG1.', 1, 503, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-06.3', 'Require MFA for Externally-Exposed Applications', 'Require all externally-exposed enterprise or third-party applications to enforce MFA. IG1.', 1, 603, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-06.4', 'Require MFA for Remote Network Access', 'Require MFA for remote network access. IG1.', 1, 604, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-06.5', 'Require MFA for Administrative Access', 'Require MFA for all administrative access accounts. IG1.', 1, 605, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-07.1', 'Establish and Maintain a Vulnerability Management Process', 'Establish and maintain a documented vulnerability management process for enterprise assets. IG1.', 1, 701, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-07.3', 'Perform Automated Operating System Patch Management', 'Perform OS updates on enterprise assets through automated patch management. IG1.', 1, 703, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.2', 'Collect Audit Logs', 'Collect audit logs from enterprise assets. IG1.', 1, 802, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-10.1', 'Deploy and Maintain Anti-Malware Software', 'Deploy and maintain anti-malware software on all enterprise assets. IG1.', 1, 1001, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-11.1', 'Establish and Maintain a Data Recovery Process', 'Establish and maintain a data recovery process. IG1.', 1, 1101, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-14.1', 'Establish and Maintain a Security Awareness Program', 'Establish and maintain a security awareness program. IG1.', 1, 1401, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-15.1', 'Establish and Maintain an Inventory of Service Providers', 'Establish and maintain an inventory of service providers. IG1.', 1, 1501, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-17.1', 'Designate Personnel to Manage Incident Handling', 'Designate one key person and at least one backup for incident handling. IG1.', 1, 1701, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ── Level-1-Safeguards IG2 (Risk-Based Approach) ───────────────────────────
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.11', 'Encrypt Sensitive Data at Rest', 'Encrypt sensitive data at rest on servers, applications, and databases. IG2.', 1, 311, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.12', 'Segment Data Processing and Storage Based on Sensitivity', 'Separate the processing and storage of data by sensitivity level, so that sensitive data is not handled on assets meant for less sensitive data. IG2.', 1, 312, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-01.3', 'Utilize an Active Discovery Tool', 'Utilize an active discovery tool to identify assets connected to the enterprise''s network. IG2.', 1, 103, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-02.3', 'Address Unauthorized Software', 'Ensure that unauthorized software is either removed or the inventory is updated. IG2.', 1, 203, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.6', 'Securely Manage Enterprise Assets and Software', 'Securely manage enterprise assets and software using secure network protocols. IG2.', 1, 406, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-05.4', 'Restrict Administrator Privileges', 'Restrict administrator privileges to dedicated administrator accounts. IG2.', 1, 504, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-06.8', 'Define and Maintain Role-Based Access Control', 'Define and maintain role-based access control (RBAC) via access grants mapped to roles. IG2.', 1, 608, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-07.5', 'Perform Automated Vulnerability Scans of Internal Assets', 'Perform automated vulnerability scans of internal enterprise assets on a quarterly or more frequent basis. IG2.', 1, 705, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.10', 'Retain Audit Logs', 'Retain audit logs across enterprise assets for a minimum of 90 days. IG2.', 1, 810, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-11.3', 'Protect Recovery Data', 'Protect recovery data with equivalent controls to the original data. IG2.', 1, 1103, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-12.2', 'Establish and Maintain a Secure Network Architecture', 'Establish and maintain a secure network architecture, with segmentation and separation of duties. IG2.', 1, 1202, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13.6', 'Collect Network Traffic Flow Logs', 'Collect network traffic flow logs and/or network traffic to review and alert upon from network devices. IG2.', 1, 1306, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-14.4', 'Train Workforce on Data Handling Best Practices', 'Train workforce members on how to identify and properly store, transfer, archive, and destroy sensitive data. IG2.', 1, 1404, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.1', 'Establish and Maintain a Secure Application Development Process', 'Establish and maintain a secure application development process. IG2.', 1, 1601, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-17.4', 'Establish and Maintain an Incident Response Process', 'Establish and maintain an incident response process that addresses roles, compliance and a communication plan. IG2.', 1, 1704, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-18.1', 'Establish and Maintain a Penetration Testing Program', 'Establish and maintain a penetration testing program appropriate to the size, complexity, and maturity of the enterprise. IG2.', 1, 1801, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ── Level-1-Safeguards IG3 (Mature Cybersecurity Program) ──────────────────
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-01.5', 'Use a Passive Asset Discovery Tool', 'Use a passive discovery tool to identify assets connected to the enterprise network. IG3.', 1, 105, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-02.7', 'Allowlist Authorized Scripts', 'Use technical controls, such as digital signatures and version control, to ensure that only authorized scripts can execute. IG3.', 1, 207, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.14', 'Log Sensitive Data Access', 'Log sensitive data access, including modification and disposal. IG3.', 1, 314, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13.10', 'Perform Application Layer Filtering', 'Perform application-layer filtering at enterprise-defined perimeter. IG3.', 1, 1310, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8')),
('c0000000-0000-0000-0000-c150c74201a8', 'CIS-18.5', 'Perform Periodic Internal Penetration Tests', 'Perform periodic internal penetration tests based on program requirements, no less than annually. IG3.', 1, 1805, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ── Complete CIS v8 safeguard list (all 153 safeguards) ────────────────────
-- Consolidated from migration 0294. Idempotent via ON CONFLICT — for already
-- existing codes (e.g. after a migration run) no double insert.


INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-01.2', 'Address Unauthorized Assets', 'Ensure that a process exists to address unauthorized assets on a weekly basis. IG1.', 1, 102, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-01.4', 'Use Dynamic Host Configuration Protocol (DHCP) Logging', 'Use DHCP logging on all DHCP servers or IP address management tools to update the enterprise asset inventory. IG2.', 1, 104, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-02.1', 'Establish and Maintain a Software Inventory', 'Establish and maintain a detailed inventory of all licensed software installed on enterprise assets. IG1.', 1, 201, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-02.2', 'Ensure Authorized Software is Currently Supported', 'Ensure that only currently supported software is designated as authorized in the software inventory. IG1.', 1, 202, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-02.4', 'Utilize Automated Software Inventory Tools', 'Utilize software inventory tools to automate the discovery and documentation of installed software. IG2.', 1, 204, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-02.5', 'Allowlist Authorized Software', 'Use technical controls, such as application allowlisting, to ensure that only authorized software can execute. IG2.', 1, 205, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-02.6', 'Allowlist Authorized Libraries', 'Use technical controls to ensure that only authorized software libraries can be loaded. IG2.', 1, 206, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.1', 'Establish and Maintain a Data Management Process', 'Establish and maintain a documented data management process. IG1.', 1, 301, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.2', 'Establish and Maintain a Data Inventory', 'Establish and maintain a data inventory, based on the enterprise''s data management process. IG1.', 1, 302, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.3', 'Configure Data Access Control Lists', 'Configure data access control lists based on a user''s need to know. IG1.', 1, 303, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.4', 'Enforce Data Retention', 'Retain data according to the enterprise''s data management process. IG1.', 1, 304, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.5', 'Securely Dispose of Data', 'Securely dispose of data as outlined in the data management process. IG1.', 1, 305, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.6', 'Encrypt Data on End-User Devices', 'Encrypt data on end-user devices containing sensitive data. IG1.', 1, 306, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.7', 'Establish and Maintain a Data Classification Scheme', 'Establish and maintain an overall data classification scheme for the enterprise. IG2.', 1, 307, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.8', 'Document Data Flows', 'Document data flows including data on third-party connections. IG2.', 1, 308, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.9', 'Encrypt Data on Removable Media', 'Encrypt data on removable media. IG2.', 1, 309, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.10', 'Encrypt Sensitive Data in Transit', 'Encrypt sensitive data in transit. IG2.', 1, 310, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-03.13', 'Deploy a Data Loss Prevention Solution', 'Deploy a DLP solution on enterprise assets. IG3.', 1, 313, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.2', 'Establish and Maintain a Secure Configuration Process for Network Infrastructure', 'Establish and maintain a secure configuration process for network devices. IG1.', 1, 402, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.3', 'Configure Automatic Session Locking on Enterprise Assets', 'Configure automatic session locking on enterprise assets after a defined period of inactivity. IG1.', 1, 403, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.4', 'Implement and Manage a Firewall on Servers', 'Implement and manage a firewall on servers, where supported. IG1.', 1, 404, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.5', 'Implement and Manage a Firewall on End-User Devices', 'Implement and manage a host-based firewall or port-filtering tool on end-user devices. IG1.', 1, 405, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.7', 'Manage Default Accounts on Enterprise Assets and Software', 'Manage default accounts on enterprise assets and software, such as root, administrator, and other pre-configured vendor accounts. IG1.', 1, 407, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.8', 'Uninstall or Disable Unnecessary Services on Enterprise Assets and Software', 'Uninstall or disable unnecessary services on enterprise assets and software. IG2.', 1, 408, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.9', 'Configure Trusted DNS Servers on Enterprise Assets', 'Configure trusted DNS servers on enterprise assets. IG2.', 1, 409, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.10', 'Enforce Automatic Device Lockout on Portable End-User Devices', 'Enforce automatic device lockout after a pre-defined number of failed authentication attempts. IG2.', 1, 410, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.11', 'Enforce Remote Wipe Capability on Portable End-User Devices', 'Remotely wipe enterprise data from enterprise-owned portable end-user devices when deemed appropriate. IG2.', 1, 411, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-04.12', 'Separate Enterprise Workspaces on Mobile End-User Devices', 'Ensure separate enterprise workspaces are used on mobile end-user devices. IG3.', 1, 412, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-05.1', 'Establish and Maintain an Inventory of Accounts', 'Establish and maintain an inventory of all accounts managed in the enterprise. IG1.', 1, 501, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-05.2', 'Use Unique Passwords', 'Use unique passwords for all enterprise assets. IG1.', 1, 502, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-05.5', 'Establish and Maintain an Inventory of Service Accounts', 'Establish and maintain an inventory of service accounts. IG2.', 1, 505, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-05.6', 'Centralize Account Management', 'Centralize account management through a directory or identity service. IG2.', 1, 506, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-06.1', 'Establish an Access Granting Process', 'Establish and follow a process for granting access. IG1.', 1, 601, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-06.2', 'Establish an Access Revoking Process', 'Establish and follow a process for revoking access. IG1.', 1, 602, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-06.6', 'Establish and Maintain an Inventory of Authentication and Authorization Systems', 'Establish and maintain an inventory of authentication and authorization systems. IG2.', 1, 606, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-06.7', 'Centralize Access Control', 'Centralize access control for all enterprise assets through a directory or SSO provider. IG2.', 1, 607, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-07.2', 'Establish and Maintain a Remediation Process', 'Establish and maintain a risk-based remediation strategy documented in a remediation process. IG1.', 1, 702, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-07.4', 'Perform Automated Application Patch Management', 'Perform application updates on enterprise assets through automated patch management. IG1.', 1, 704, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-07.6', 'Perform Automated Vulnerability Scans of Externally-Exposed Enterprise Assets', 'Perform automated vulnerability scans of externally-exposed enterprise assets. IG2.', 1, 706, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-07.7', 'Remediate Detected Vulnerabilities', 'Remediate detected vulnerabilities in software through processes and tooling. IG2.', 1, 707, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.1', 'Establish and Maintain an Audit Log Management Process', 'Establish and maintain an audit log management process. IG1.', 1, 801, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.3', 'Ensure Adequate Audit Log Storage', 'Ensure adequate audit log storage capacity to avoid log loss. IG1.', 1, 803, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.4', 'Standardize Time Synchronization', 'Standardize time synchronization across enterprise assets. IG2.', 1, 804, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.5', 'Collect Detailed Audit Logs', 'Configure detailed audit logging for enterprise assets containing sensitive data. IG2.', 1, 805, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.6', 'Collect DNS Query Audit Logs', 'Collect DNS query audit logs on enterprise assets. IG2.', 1, 806, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.7', 'Collect URL Request Audit Logs', 'Collect URL request audit logs on enterprise assets. IG2.', 1, 807, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.8', 'Collect Command-Line Audit Logs', 'Collect command-line audit logs. IG2.', 1, 808, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.9', 'Centralize Audit Logs', 'Centralize, to the extent possible, audit log collection and retention. IG2.', 1, 809, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.11', 'Conduct Audit Log Reviews', 'Conduct reviews of audit logs to detect anomalies or abnormal events. IG2.', 1, 811, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-08.12', 'Collect Service Provider Logs', 'Collect service provider logs, where supported. IG3.', 1, 812, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-09.1', 'Ensure Use of Only Fully Supported Browsers and Email Clients', 'Ensure only fully supported browsers and email clients are allowed to execute. IG1.', 1, 901, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-09.2', 'Use DNS Filtering Services', 'Use DNS filtering services on all enterprise assets. IG1.', 1, 902, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-09.3', 'Maintain and Enforce Network-Based URL Filters', 'Enforce network-based URL filters. IG2.', 1, 903, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-09.4', 'Restrict Unnecessary or Unauthorized Browser and Email Client Extensions', 'Restrict unauthorized browser and email client extensions. IG2.', 1, 904, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-09.5', 'Implement DMARC', 'Implement DMARC to lower the chance of spoofed email. IG2.', 1, 905, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-09.6', 'Block Unnecessary File Types', 'Block unnecessary file types attempting to enter the enterprise''s email gateway. IG2.', 1, 906, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-09.7', 'Deploy and Maintain Email Server Anti-Malware Protections', 'Deploy and maintain email server anti-malware protections, such as attachment scanning and/or sandboxing. IG3.', 1, 907, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-10.2', 'Configure Automatic Anti-Malware Signature Updates', 'Configure automatic updates for anti-malware signature files. IG1.', 1, 1002, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-10.3', 'Disable Autorun and Autoplay for Removable Media', 'Disable autorun and autoplay auto-execute functionality for removable media. IG1.', 1, 1003, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-10.4', 'Configure Automatic Anti-Malware Scanning of Removable Media', 'Configure automatic anti-malware scanning of removable media. IG2.', 1, 1004, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-10.5', 'Enable Anti-Exploitation Features', 'Enable anti-exploitation features on enterprise assets and software. IG2.', 1, 1005, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-10.6', 'Centrally Manage Anti-Malware Software', 'Centrally manage anti-malware software. IG2.', 1, 1006, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-10.7', 'Use Behavior-Based Anti-Malware Software', 'Use behavior-based anti-malware software. IG2.', 1, 1007, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-11.2', 'Perform Automated Backups', 'Perform automated backups of in-scope enterprise assets. IG1.', 1, 1102, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-11.4', 'Establish and Maintain an Isolated Instance of Recovery Data', 'Establish and maintain an isolated instance of recovery data (e.g., offline, on-prem, cloud-isolated). IG2.', 1, 1104, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-11.5', 'Test Data Recovery', 'Test backup recovery quarterly, or more frequently. IG2.', 1, 1105, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-12.1', 'Ensure Network Infrastructure is Up-to-Date', 'Ensure network infrastructure is kept up-to-date with security patches. IG1.', 1, 1201, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-12.3', 'Securely Manage Network Infrastructure', 'Securely manage network infrastructure: version-controlled config, access via secure protocols. IG2.', 1, 1203, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-12.4', 'Establish and Maintain Architecture Diagram(s)', 'Establish and maintain network architecture diagrams. IG2.', 1, 1204, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-12.5', 'Centralize Network Authentication, Authorization, and Auditing (AAA)', 'Centralize network AAA. IG2.', 1, 1205, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-12.6', 'Use of Secure Network Management and Communication Protocols', 'Use secure network management and communication protocols (e.g., 802.1X, WPA2-Enterprise). IG2.', 1, 1206, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-12.7', 'Ensure Remote Devices Utilize a VPN and are Connecting to an Enterprise''s AAA Infrastructure', 'Remote devices must route traffic through enterprise AAA. IG2.', 1, 1207, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-12.8', 'Establish and Maintain Dedicated Computing Resources for All Administrative Work', 'Administrators use dedicated workstations for admin tasks. IG3.', 1, 1208, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13.1', 'Centralize Security Event Alerting', 'Centralize security event alerting across enterprise assets. IG2.', 1, 1301, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13.2', 'Deploy a Host-Based Intrusion Detection Solution', 'Deploy a host-based intrusion detection solution (HIDS). IG2.', 1, 1302, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13.3', 'Deploy a Network Intrusion Detection Solution', 'Deploy a NIDS. IG2.', 1, 1303, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13.4', 'Perform Traffic Filtering Between Network Segments', 'Perform traffic filtering between network segments, where appropriate. IG2.', 1, 1304, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13.5', 'Manage Access Control for Remote Assets', 'Manage access control for assets remotely connecting to enterprise resources. IG2.', 1, 1305, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13.7', 'Deploy a Host-Based Intrusion Prevention Solution', 'Deploy a host-based intrusion prevention solution (HIPS). IG3.', 1, 1307, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13.8', 'Deploy a Network Intrusion Prevention Solution', 'Deploy a NIPS. IG3.', 1, 1308, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13.9', 'Deploy Port-Level Access Control', 'Deploy port-level access control using 802.1X or similar. IG3.', 1, 1309, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-13.11', 'Tune Security Event Alerting Thresholds', 'Tune SIEM event thresholds regularly. IG3.', 1, 1311, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-14.2', 'Train Workforce Members to Recognize Social Engineering Attacks', 'Train workforce to recognize social engineering attacks (e.g., phishing, pretexting, tailgating). IG1.', 1, 1402, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-14.3', 'Train Workforce Members on Authentication Best Practices', 'Train workforce on authentication best practices (MFA, strong passwords). IG1.', 1, 1403, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-14.5', 'Train Workforce Members on Causes of Unintentional Data Exposure', 'Train workforce on causes of unintentional data exposure. IG1.', 1, 1405, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-14.6', 'Train Workforce Members on Recognizing and Reporting Security Incidents', 'Train workforce to recognize and report potential security incidents. IG1.', 1, 1406, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-14.7', 'Train Workforce on How to Identify and Report if Their Enterprise Assets are Missing Security Updates', 'Train workforce on identifying and reporting missing security updates. IG1.', 1, 1407, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-14.8', 'Train Workforce on the Dangers of Connecting to and Transmitting Enterprise Data Over Insecure Networks', 'Train workforce on risks of connecting to insecure networks (public Wi-Fi). IG1.', 1, 1408, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-14.9', 'Conduct Role-Specific Security Awareness and Skills Training', 'Conduct role-specific security awareness training (devs, admins, execs). IG2.', 1, 1409, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-15.2', 'Establish and Maintain a Service Provider Management Policy', 'Establish and maintain a SPM policy. IG1.', 1, 1502, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-15.3', 'Classify Service Providers', 'Classify service providers by data sensitivity, volume, and availability requirements. IG2.', 1, 1503, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-15.4', 'Ensure Service Provider Contracts Include Security Requirements', 'Ensure service provider contracts include security requirements. IG2.', 1, 1504, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-15.5', 'Assess Service Providers', 'Assess service providers on a schedule consistent with the provider''s classification. IG3.', 1, 1505, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-15.6', 'Monitor Service Providers', 'Monitor service providers for compliance with the enterprise''s SPM policy. IG3.', 1, 1506, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-15.7', 'Securely Decommission Service Providers', 'Securely decommission service providers on termination. IG3.', 1, 1507, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.2', 'Establish and Maintain a Process to Accept and Address Software Vulnerabilities', 'Establish and maintain a process to accept and address software vulnerabilities. IG2.', 1, 1602, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.3', 'Perform Root Cause Analysis on Security Vulnerabilities', 'Perform root cause analysis on security vulnerabilities. IG2.', 1, 1603, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.4', 'Establish and Manage an Inventory of Third-Party Software Components', 'Establish and manage an SBOM for in-house developed software. IG2.', 1, 1604, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.5', 'Use Up-to-Date and Trusted Third-Party Software Components', 'Use up-to-date and trusted third-party software components. IG2.', 1, 1605, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.6', 'Establish and Maintain a Severity Rating System for Application Vulnerabilities', 'Establish and maintain a severity rating system and process for software vulnerabilities. IG2.', 1, 1606, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.7', 'Use Standard Hardening Configuration Templates for Application Infrastructure', 'Use standard hardening configuration templates for application infrastructure. IG2.', 1, 1607, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.8', 'Separate Production and Non-Production Systems', 'Separate production and non-production systems. IG2.', 1, 1608, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.9', 'Train Developers in Application Security Concepts and Secure Coding', 'Train developers in secure coding. IG2.', 1, 1609, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.10', 'Apply Secure Design Principles in Application Architectures', 'Apply secure design principles in application architectures. IG2.', 1, 1610, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.11', 'Leverage Vetted Modules or Services for Application Security Components', 'Leverage vetted modules/services for security components (auth, encryption, logging). IG2.', 1, 1611, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.12', 'Implement Code-Level Security Checks', 'Implement code-level security checks (SAST, SCA) in CI. IG3.', 1, 1612, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.13', 'Conduct Application Penetration Testing', 'Conduct application penetration testing. IG3.', 1, 1613, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-16.14', 'Conduct Threat Modeling', 'Conduct threat modeling for in-house developed applications. IG3.', 1, 1614, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-17.2', 'Establish and Maintain Contact Information for Reporting Security Incidents', 'Maintain a contact list for reporting security incidents (internal + external). IG1.', 1, 1702, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-17.3', 'Establish and Maintain an Enterprise Process for Reporting Incidents', 'Establish and maintain a workflow for reporting security incidents. IG1.', 1, 1703, 'active', jsonb_build_object('ig1', true, 'ig2', true, 'ig3', true, 'ig_scope', 'ig1', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-17.5', 'Assign Key Roles and Responsibilities', 'Assign IR roles/responsibilities (incident commander, communications, etc.). IG2.', 1, 1705, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-17.6', 'Define Mechanisms for Communicating During Incident Response', 'Define out-of-band IR comms mechanisms. IG2.', 1, 1706, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-17.7', 'Conduct Routine Incident Response Exercises', 'Conduct routine IR exercises (tabletop, tech). IG2.', 1, 1707, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-17.8', 'Conduct Post-Incident Reviews', 'Conduct post-incident reviews (lessons learned). IG2.', 1, 1708, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-17.9', 'Establish and Maintain Security Incident Thresholds', 'Establish and maintain security incident thresholds. IG3.', 1, 1709, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status, metadata) VALUES
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-18.2', 'Perform Periodic External Penetration Tests', 'Perform periodic external penetration tests. IG2.', 1, 1802, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-18.3', 'Remediate Penetration Test Findings', 'Remediate penetration test findings based on risk and priority. IG2.', 1, 1803, 'active', jsonb_build_object('ig1', false, 'ig2', true, 'ig3', true, 'ig_scope', 'ig2', 'framework', 'cis_controls_v8')),
  ('c0000000-0000-0000-0000-c150c74201a8', 'CIS-18.4', 'Validate Security Measures', 'Validate security measures after pentest corrections. IG3.', 1, 1804, 'active', jsonb_build_object('ig1', false, 'ig2', false, 'ig3', true, 'ig_scope', 'ig3', 'framework', 'cis_controls_v8'))
ON CONFLICT (catalog_id, code) DO NOTHING;

-- Parent linkage: safeguards under their control
UPDATE catalog_entry ce SET parent_entry_id = parent.id
FROM catalog_entry parent
WHERE ce.catalog_id = 'c0000000-0000-0000-0000-c150c74201a8'
  AND parent.catalog_id = 'c0000000-0000-0000-0000-c150c74201a8'
  AND ce.level = 1 AND parent.level = 0
  AND ce.parent_entry_id IS NULL
  AND ce.code LIKE parent.code || '.%';

-- Summary: 18 Controls + ~150 Safeguards (IG1 ≈ 50, IG2 ≈ 75, IG3 ≈ 25)
-- Consolidated from migration 0294 — fresh tenants thus get the full CIS v8
-- scope from a single seed run. Migration 0294 is kept for
-- existing organisations (idempotent, both paths yield the same
-- end result thanks to ON CONFLICT (catalog_id, code) DO NOTHING).

-- >>> [OP-492] translations for "cis_controls_v8" — generated from sql/catalog-i18n/cis_controls_v8.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('CIS-01', NULL, 'Inventarisierung und Steuerung der Unternehmenswerte', NULL, 'Regelt die aktive Verwaltung aller an die Infrastruktur angeschlossenen Unternehmenswerte, damit vollständig bekannt ist, was überwacht und geschützt werden muss.'),
  ('CIS-02', NULL, 'Inventarisierung und Steuerung der Software', NULL, 'Regelt die aktive Verwaltung der Software im Netz, sodass nur zugelassene Software installiert ist und ausgeführt werden kann.'),
  ('CIS-03', NULL, 'Datenschutz und Datensicherheit', NULL, 'Umfasst Prozesse und technische Maßnahmen, mit denen Daten erkannt, klassifiziert, sicher gehandhabt, aufbewahrt und entsorgt werden.'),
  ('CIS-04', NULL, 'Sichere Konfiguration von Unternehmenswerten und Software', NULL, 'Stellt sicher, dass Unternehmenswerte und Software sicher konfiguriert werden und diese Konfiguration erhalten bleibt.'),
  ('CIS-05', NULL, 'Kontenverwaltung', NULL, 'Regelt, wie Berechtigungen an Zugangsdaten von Benutzerkonten mit Prozessen und Werkzeugen vergeben und verwaltet werden.'),
  ('CIS-06', NULL, 'Verwaltung der Zugriffssteuerung', NULL, 'Regelt das Anlegen, Zuweisen, Verwalten und Entziehen von Zugangsdaten und Berechtigungen mit Prozessen und Werkzeugen.'),
  ('CIS-07', NULL, 'Kontinuierliches Schwachstellenmanagement', NULL, 'Die Organisation legt einen Plan fest, um Schwachstellen auf allen Unternehmenswerten laufend zu bewerten und nachzuverfolgen.'),
  ('CIS-08', NULL, 'Verwaltung von Audit-Protokollen', NULL, 'Regelt Erfassung, Alarmierung, Auswertung und Aufbewahrung von Ereignisprotokollen, die helfen, Angriffe zu erkennen, nachzuvollziehen oder sich davon zu erholen.'),
  ('CIS-09', NULL, 'Schutz von E-Mail und Webbrowser', NULL, 'Verbessert Schutz und Erkennung bei Bedrohungen, die über E-Mail und Web eintreffen.'),
  ('CIS-10', NULL, 'Abwehr von Schadsoftware', NULL, 'Verhindert oder steuert Installation, Verbreitung und Ausführung schädlicher Anwendungen, Codes oder Skripte.'),
  ('CIS-11', NULL, 'Datenwiederherstellung', NULL, 'Stellt Verfahren zur Datenwiederherstellung sicher, mit denen betroffene Unternehmenswerte in einen vertrauenswürdigen Zustand vor dem Vorfall zurückversetzt werden können.'),
  ('CIS-12', NULL, 'Verwaltung der Netzinfrastruktur', NULL, 'Stellt die sichere Konfiguration und Verwaltung der Netzinfrastruktur dauerhaft sicher.'),
  ('CIS-13', NULL, 'Netzüberwachung und -abwehr', NULL, 'Umfasst Prozesse und Werkzeuge für eine umfassende Überwachung und Verteidigung des Netzes.'),
  ('CIS-14', NULL, 'Sicherheitsbewusstsein und Kompetenzschulung', NULL, 'Die Organisation betreibt ein Sensibilisierungsprogramm, das das Verhalten der Beschäftigten in Richtung Sicherheitsbewusstsein lenkt.'),
  ('CIS-15', NULL, 'Steuerung von Dienstleistern', NULL, 'Legt einen Prozess fest, um Dienstleister zu bewerten, die sensible Daten halten oder für kritische IT-Plattformen verantwortlich sind.'),
  ('CIS-16', NULL, 'Sicherheit von Anwendungssoftware', NULL, 'Regelt den Sicherheitslebenszyklus selbst entwickelter, gehosteter oder zugekaufter Software.'),
  ('CIS-17', NULL, 'Management der Reaktion auf Sicherheitsvorfälle', NULL, 'Die Organisation richtet ein Programm ein, um eine Fähigkeit zur Reaktion auf Sicherheitsvorfälle aufzubauen und zu erhalten.'),
  ('CIS-18', NULL, 'Penetrationstests', NULL, 'Prüft Wirksamkeit und Widerstandsfähigkeit der Unternehmenswerte, indem Schwächen in den Maßnahmen gesucht und ausgenutzt werden.'),
  ('CIS-01.1', NULL, 'Detailliertes Inventar der Unternehmenswerte', NULL, 'Ein genaues, detailliertes und aktuelles Verzeichnis aller Unternehmenswerte führen, die Daten speichern oder verarbeiten können. IG1.'),
  ('CIS-01.2', NULL, 'Umgang mit nicht autorisierten Werten', NULL, 'Ein Prozess sorgt dafür, dass nicht autorisierte Werte wöchentlich behandelt werden. IG1.'),
  ('CIS-01.3', NULL, 'Einsatz eines aktiven Erkennungswerkzeugs', NULL, 'Mit einem aktiven Erkennungswerkzeug werden die mit dem Unternehmensnetz verbundenen Werte ermittelt. IG2.'),
  ('CIS-01.4', NULL, 'DHCP-Protokollierung nutzen', NULL, 'Protokolle aller DHCP-Server bzw. IP-Adressverwaltungswerkzeuge dienen zur Aktualisierung des Inventars der Unternehmenswerte. IG2.'),
  ('CIS-01.5', NULL, 'Einsatz eines passiven Erkennungswerkzeugs', NULL, 'Mit einem passiven Erkennungswerkzeug werden die mit dem Unternehmensnetz verbundenen Werte ermittelt. IG3.'),
  ('CIS-02.1', NULL, 'Softwareinventar', NULL, 'Ein detailliertes Verzeichnis aller auf Unternehmenswerten installierten lizenzierten Software anlegen und pflegen. IG1.'),
  ('CIS-02.2', NULL, 'Nur unterstützte Software zulassen', NULL, 'Im Softwareinventar wird nur Software als zugelassen geführt, für die aktuell noch Herstellerunterstützung besteht. IG1.'),
  ('CIS-02.3', NULL, 'Umgang mit nicht autorisierter Software', NULL, 'Nicht autorisierte Software wird entfernt oder das Inventar entsprechend nachgeführt. IG2.'),
  ('CIS-02.4', NULL, 'Automatisierte Softwareinventarisierung', NULL, 'Werkzeuge erkennen und dokumentieren installierte Software automatisiert. IG2.'),
  ('CIS-02.5', NULL, 'Allowlisting zugelassener Software', NULL, 'Technische Maßnahmen wie Application Allowlisting stellen sicher, dass nur zugelassene Software ausgeführt wird. IG2.'),
  ('CIS-02.6', NULL, 'Allowlisting zugelassener Bibliotheken', NULL, 'Technische Maßnahmen stellen sicher, dass nur zugelassene Softwarebibliotheken geladen werden. IG2.'),
  ('CIS-02.7', NULL, 'Allowlisting zugelassener Skripte', NULL, 'Technische Maßnahmen wie digitale Signaturen und Versionsverwaltung stellen sicher, dass nur zugelassene Skripte laufen. IG3.'),
  ('CIS-03.1', NULL, 'Datenmanagementprozess', NULL, 'Die Organisation legt einen dokumentierten Prozess für das Datenmanagement fest und hält ihn aktuell. IG1.'),
  ('CIS-03.2', NULL, 'Dateninventar', NULL, 'Auf Grundlage des Datenmanagementprozesses wird ein Verzeichnis der Daten geführt. IG1.'),
  ('CIS-03.3', NULL, 'Zugriffssteuerungslisten für Daten', NULL, 'Zugriffe auf Daten werden über Zugriffssteuerungslisten nach dem Need-to-know-Prinzip geregelt. IG1.'),
  ('CIS-03.4', NULL, 'Durchsetzung der Datenaufbewahrung', NULL, 'Daten werden entsprechend den Vorgaben des Datenmanagementprozesses aufbewahrt. IG1.'),
  ('CIS-03.5', NULL, 'Sichere Datenentsorgung', NULL, 'Daten werden gemäß Datenmanagementprozess sicher entsorgt. IG1.'),
  ('CIS-03.6', NULL, 'Verschlüsselung auf Endgeräten', NULL, 'Sensible Daten auf Endgeräten der Benutzer werden verschlüsselt. IG1.'),
  ('CIS-03.7', NULL, 'Schema zur Datenklassifizierung', NULL, 'Die Organisation legt ein unternehmensweites Klassifizierungsschema für Daten fest und hält es aktuell. IG2.'),
  ('CIS-03.8', NULL, 'Dokumentation von Datenflüssen', NULL, 'Datenflüsse werden dokumentiert, einschließlich der Daten über Verbindungen zu Dritten. IG2.'),
  ('CIS-03.9', NULL, 'Verschlüsselung auf Wechseldatenträgern', NULL, 'Daten auf Wechseldatenträgern werden verschlüsselt. IG2.'),
  ('CIS-03.10', NULL, 'Verschlüsselung sensibler Daten bei der Übertragung', NULL, 'Sensible Daten werden bei der Übertragung verschlüsselt. IG2.'),
  ('CIS-03.11', NULL, 'Verschlüsselung gespeicherter sensibler Daten', NULL, 'Sensible Daten werden auf Servern, in Anwendungen und Datenbanken im gespeicherten Zustand verschlüsselt. IG2.'),
  ('CIS-03.12', NULL, 'Segmentierung der Datenverarbeitung und -speicherung nach Sensibilität', NULL, 'Daten werden nach ihrer Sensibilität getrennt verarbeitet und gespeichert, sodass sensible Daten nicht auf Systemen für weniger sensible Daten verarbeitet werden. IG2.'),
  ('CIS-03.13', NULL, 'Einsatz einer DLP-Lösung', NULL, 'Auf Unternehmenswerten wird eine Lösung zur Verhinderung von Datenabfluss (DLP) eingesetzt. IG3.'),
  ('CIS-03.14', NULL, 'Protokollierung von Zugriffen auf sensible Daten', NULL, 'Zugriffe auf sensible Daten werden protokolliert, einschließlich Änderung und Entsorgung. IG3.'),
  ('CIS-04.1', NULL, 'Prozess für sichere Konfiguration', NULL, 'Die Organisation legt einen Prozess für die sichere Konfiguration von Unternehmenswerten und Software fest und hält ihn aktuell. IG1.'),
  ('CIS-04.2', NULL, 'Prozess für sichere Konfiguration der Netzinfrastruktur', NULL, 'Für Netzwerkgeräte besteht ein gepflegter Prozess zur sicheren Konfiguration. IG1.'),
  ('CIS-04.3', NULL, 'Automatische Sitzungssperre', NULL, 'Unternehmenswerte sperren Sitzungen nach einer festgelegten Inaktivitätsdauer automatisch. IG1.'),
  ('CIS-04.4', NULL, 'Firewall auf Servern', NULL, 'Auf Servern wird, soweit unterstützt, eine Firewall eingesetzt und verwaltet. IG1.'),
  ('CIS-04.5', NULL, 'Firewall auf Endgeräten', NULL, 'Auf Endgeräten wird eine hostbasierte Firewall oder ein Portfilter eingesetzt und verwaltet. IG1.'),
  ('CIS-04.6', NULL, 'Sichere Verwaltung von Unternehmenswerten und Software', NULL, 'Unternehmenswerte und Software werden ausschließlich über sichere Netzwerkprotokolle verwaltet. IG2.'),
  ('CIS-04.7', NULL, 'Verwaltung von Standardkonten', NULL, 'Standardkonten wie root, Administrator und andere vom Hersteller vorkonfigurierte Konten werden gezielt verwaltet. IG1.'),
  ('CIS-04.8', NULL, 'Deinstallation oder Deaktivierung unnötiger Dienste', NULL, 'Nicht benötigte Dienste auf Unternehmenswerten und in Software werden entfernt oder abgeschaltet. IG2.'),
  ('CIS-04.9', NULL, 'Vertrauenswürdige DNS-Server konfigurieren', NULL, 'Unternehmenswerte verwenden ausschließlich vertrauenswürdige DNS-Server. IG2.'),
  ('CIS-04.10', NULL, 'Automatische Gerätesperre auf mobilen Endgeräten', NULL, 'Nach einer festgelegten Anzahl fehlgeschlagener Anmeldeversuche wird das Gerät automatisch gesperrt. IG2.'),
  ('CIS-04.11', NULL, 'Fernlöschung auf mobilen Endgeräten', NULL, 'Unternehmensdaten auf unternehmenseigenen mobilen Endgeräten können bei Bedarf aus der Ferne gelöscht werden. IG2.'),
  ('CIS-04.12', NULL, 'Getrennte Unternehmensbereiche auf Mobilgeräten', NULL, 'Auf mobilen Endgeräten wird ein separater Arbeitsbereich für Unternehmensdaten genutzt. IG3.'),
  ('CIS-05.1', NULL, 'Kontenverzeichnis', NULL, 'Alle im Unternehmen verwalteten Konten werden in einem gepflegten Verzeichnis geführt. IG1.'),
  ('CIS-05.2', NULL, 'Eindeutige Passwörter', NULL, 'Für jeden Unternehmenswert werden eigene, nicht wiederverwendete Passwörter genutzt. IG1.'),
  ('CIS-05.3', NULL, 'Deaktivierung ruhender Konten', NULL, 'Konten, die 45 Tage lang nicht genutzt wurden, werden gelöscht oder deaktiviert. IG1.'),
  ('CIS-05.4', NULL, 'Beschränkung von Administratorrechten', NULL, 'Administratorrechte werden nur über dedizierte Administratorkonten vergeben. IG2.'),
  ('CIS-05.5', NULL, 'Verzeichnis der Dienstkonten', NULL, 'Dienstkonten werden in einem gepflegten Verzeichnis geführt. IG2.'),
  ('CIS-05.6', NULL, 'Zentrale Kontenverwaltung', NULL, 'Konten werden zentral über einen Verzeichnis- oder Identitätsdienst verwaltet. IG2.'),
  ('CIS-06.1', NULL, 'Prozess zur Vergabe von Zugriffen', NULL, 'Für die Vergabe von Zugriffen besteht ein festgelegter Prozess, der eingehalten wird. IG1.'),
  ('CIS-06.2', NULL, 'Prozess zum Entzug von Zugriffen', NULL, 'Für den Entzug von Zugriffen besteht ein festgelegter Prozess, der eingehalten wird. IG1.'),
  ('CIS-06.3', NULL, 'MFA für extern erreichbare Anwendungen', NULL, 'Alle von außen erreichbaren Anwendungen des Unternehmens oder von Drittanbietern verlangen MFA. IG1.'),
  ('CIS-06.4', NULL, 'MFA für Netzwerk-Fernzugriff', NULL, 'Fernzugriffe auf das Netz erfordern MFA. IG1.'),
  ('CIS-06.5', NULL, 'MFA für administrativen Zugriff', NULL, 'Alle Konten mit administrativem Zugriff erfordern MFA. IG1.'),
  ('CIS-06.6', NULL, 'Verzeichnis der Authentisierungs- und Autorisierungssysteme', NULL, 'Die eingesetzten Authentisierungs- und Autorisierungssysteme werden in einem gepflegten Verzeichnis geführt. IG2.'),
  ('CIS-06.7', NULL, 'Zentrale Zugriffssteuerung', NULL, 'Der Zugriff auf alle Unternehmenswerte wird zentral über einen Verzeichnisdienst oder SSO-Anbieter gesteuert. IG2.'),
  ('CIS-06.8', NULL, 'Rollenbasierte Zugriffssteuerung', NULL, 'Zugriffsrechte werden über Rollen vergeben (RBAC); die Rollenzuordnung wird festgelegt und gepflegt. IG2.'),
  ('CIS-07.1', NULL, 'Prozess für Schwachstellenmanagement', NULL, 'Für Unternehmenswerte besteht ein dokumentierter, gepflegter Prozess zum Umgang mit Schwachstellen. IG1.'),
  ('CIS-07.2', NULL, 'Prozess zur Behebung', NULL, 'Eine risikobasierte Strategie zur Behebung von Schwachstellen ist in einem Prozess dokumentiert und wird gepflegt. IG1.'),
  ('CIS-07.3', NULL, 'Automatisiertes Patch-Management für Betriebssysteme', NULL, 'Betriebssystem-Updates auf Unternehmenswerten werden über automatisiertes Patch-Management eingespielt. IG1.'),
  ('CIS-07.4', NULL, 'Automatisiertes Patch-Management für Anwendungen', NULL, 'Anwendungsupdates auf Unternehmenswerten werden über automatisiertes Patch-Management eingespielt. IG1.'),
  ('CIS-07.5', NULL, 'Automatisierte Schwachstellenscans interner Werte', NULL, 'Interne Unternehmenswerte werden mindestens vierteljährlich automatisiert auf Schwachstellen gescannt. IG2.'),
  ('CIS-07.6', NULL, 'Automatisierte Schwachstellenscans extern erreichbarer Werte', NULL, 'Von außen erreichbare Unternehmenswerte werden automatisiert auf Schwachstellen gescannt. IG2.'),
  ('CIS-07.7', NULL, 'Behebung erkannter Schwachstellen', NULL, 'Erkannte Schwachstellen in Software werden mit Prozessen und Werkzeugen behoben. IG2.'),
  ('CIS-08.1', NULL, 'Prozess für die Verwaltung von Audit-Protokollen', NULL, 'Für den Umgang mit Audit-Protokollen besteht ein festgelegter, gepflegter Prozess. IG1.'),
  ('CIS-08.2', NULL, 'Erfassung von Audit-Protokollen', NULL, 'Audit-Protokolle der Unternehmenswerte werden gesammelt. IG1.'),
  ('CIS-08.3', NULL, 'Ausreichender Speicher für Audit-Protokolle', NULL, 'Es steht genügend Speicherkapazität bereit, damit keine Protokolldaten verloren gehen. IG1.'),
  ('CIS-08.4', NULL, 'Einheitliche Zeitsynchronisation', NULL, 'Alle Unternehmenswerte synchronisieren ihre Uhrzeit nach einem einheitlichen Verfahren. IG2.'),
  ('CIS-08.5', NULL, 'Detaillierte Audit-Protokolle', NULL, 'Für Unternehmenswerte mit sensiblen Daten wird eine detaillierte Protokollierung eingerichtet. IG2.'),
  ('CIS-08.6', NULL, 'Protokollierung von DNS-Abfragen', NULL, 'DNS-Abfragen auf Unternehmenswerten werden protokolliert. IG2.'),
  ('CIS-08.7', NULL, 'Protokollierung von URL-Aufrufen', NULL, 'URL-Aufrufe auf Unternehmenswerten werden protokolliert. IG2.'),
  ('CIS-08.8', NULL, 'Protokollierung von Kommandozeilenbefehlen', NULL, 'Auf der Kommandozeile ausgeführte Befehle werden protokolliert. IG2.'),
  ('CIS-08.9', NULL, 'Zentralisierung von Audit-Protokollen', NULL, 'Erfassung und Aufbewahrung von Audit-Protokollen erfolgen soweit möglich zentral. IG2.'),
  ('CIS-08.10', NULL, 'Aufbewahrung von Audit-Protokollen', NULL, 'Audit-Protokolle aller Unternehmenswerte werden mindestens 90 Tage aufbewahrt. IG2.'),
  ('CIS-08.11', NULL, 'Auswertung von Audit-Protokollen', NULL, 'Audit-Protokolle werden ausgewertet, um Anomalien und auffällige Ereignisse zu erkennen. IG2.'),
  ('CIS-08.12', NULL, 'Erfassung von Dienstleister-Protokollen', NULL, 'Protokolle von Dienstleistern werden, soweit möglich, eingesammelt. IG3.'),
  ('CIS-09.1', NULL, 'Nur unterstützte Browser und E-Mail-Clients', NULL, 'Ausführen dürfen nur Browser und E-Mail-Clients, die vollständig vom Hersteller unterstützt werden. IG1.'),
  ('CIS-09.2', NULL, 'DNS-Filterdienste', NULL, 'Auf allen Unternehmenswerten werden DNS-Filterdienste genutzt. IG1.'),
  ('CIS-09.3', NULL, 'Netzbasierte URL-Filter', NULL, 'URL-Filter auf Netzebene werden gepflegt und durchgesetzt. IG2.'),
  ('CIS-09.4', NULL, 'Beschränkung von Browser- und E-Mail-Erweiterungen', NULL, 'Nicht autorisierte oder unnötige Erweiterungen für Browser und E-Mail-Clients werden unterbunden. IG2.'),
  ('CIS-09.5', NULL, 'DMARC einführen', NULL, 'DMARC wird eingesetzt, um das Risiko gefälschter E-Mails zu senken. IG2.'),
  ('CIS-09.6', NULL, 'Blockieren unnötiger Dateitypen', NULL, 'Nicht benötigte Dateitypen werden am E-Mail-Gateway des Unternehmens abgewiesen. IG2.'),
  ('CIS-09.7', NULL, 'Malware-Schutz auf E-Mail-Servern', NULL, 'E-Mail-Server werden mit Malware-Schutz wie Anhangscans oder Sandboxing ausgestattet und dieser wird gepflegt. IG3.'),
  ('CIS-10.1', NULL, 'Anti-Malware-Software', NULL, 'Auf allen Unternehmenswerten ist Anti-Malware-Software installiert und wird gepflegt. IG1.'),
  ('CIS-10.2', NULL, 'Automatische Signaturaktualisierung', NULL, 'Signaturdateien der Anti-Malware-Software werden automatisch aktualisiert. IG1.'),
  ('CIS-10.3', NULL, 'Autorun und Autoplay für Wechseldatenträger deaktivieren', NULL, 'Die automatische Ausführung von Inhalten auf Wechseldatenträgern wird abgeschaltet. IG1.'),
  ('CIS-10.4', NULL, 'Automatischer Malware-Scan von Wechseldatenträgern', NULL, 'Wechseldatenträger werden automatisch auf Schadsoftware geprüft. IG2.'),
  ('CIS-10.5', NULL, 'Exploit-Schutzfunktionen aktivieren', NULL, 'Funktionen zum Schutz gegen Exploits werden auf Unternehmenswerten und in Software eingeschaltet. IG2.'),
  ('CIS-10.6', NULL, 'Zentrale Verwaltung der Anti-Malware-Software', NULL, 'Anti-Malware-Software wird zentral verwaltet. IG2.'),
  ('CIS-10.7', NULL, 'Verhaltensbasierte Anti-Malware-Software', NULL, 'Es wird Anti-Malware-Software eingesetzt, die Schadsoftware anhand ihres Verhaltens erkennt. IG2.'),
  ('CIS-11.1', NULL, 'Prozess zur Datenwiederherstellung', NULL, 'Für die Wiederherstellung von Daten besteht ein festgelegter, gepflegter Prozess. IG1.'),
  ('CIS-11.2', NULL, 'Automatisierte Datensicherungen', NULL, 'Die betroffenen Unternehmenswerte werden automatisiert gesichert. IG1.'),
  ('CIS-11.3', NULL, 'Schutz der Sicherungsdaten', NULL, 'Sicherungsdaten erhalten denselben Schutz wie die Originaldaten. IG2.'),
  ('CIS-11.4', NULL, 'Isolierte Kopie der Sicherungsdaten', NULL, 'Eine isolierte Kopie der Sicherungsdaten wird vorgehalten, z. B. offline, lokal oder in einer abgeschotteten Cloud. IG2.'),
  ('CIS-11.5', NULL, 'Test der Datenwiederherstellung', NULL, 'Die Wiederherstellung aus Sicherungen wird mindestens vierteljährlich getestet. IG2.'),
  ('CIS-12.1', NULL, 'Aktuelle Netzinfrastruktur', NULL, 'Die Netzinfrastruktur wird mit Sicherheitspatches auf aktuellem Stand gehalten. IG1.'),
  ('CIS-12.2', NULL, 'Sichere Netzarchitektur', NULL, 'Die Organisation legt eine sichere Netzarchitektur mit Segmentierung und Funktionstrennung fest und hält sie aktuell. IG2.'),
  ('CIS-12.3', NULL, 'Sichere Verwaltung der Netzinfrastruktur', NULL, 'Die Netzinfrastruktur wird sicher verwaltet, mit versionierter Konfiguration und Zugriff nur über sichere Protokolle. IG2.'),
  ('CIS-12.4', NULL, 'Architekturdiagramme', NULL, 'Diagramme der Netzarchitektur werden erstellt und aktuell gehalten. IG2.'),
  ('CIS-12.5', NULL, 'Zentrale Netzwerk-Authentisierung, -Autorisierung und -Protokollierung (AAA)', NULL, 'AAA-Funktionen für das Netz werden zentral bereitgestellt. IG2.'),
  ('CIS-12.6', NULL, 'Sichere Protokolle für Netzverwaltung und Kommunikation', NULL, 'Für Netzverwaltung und Kommunikation werden sichere Protokolle eingesetzt (z. B. 802.1X, WPA2-Enterprise). IG2.'),
  ('CIS-12.7', NULL, 'VPN und AAA-Anbindung für entfernte Geräte', NULL, 'Entfernte Geräte leiten ihren Datenverkehr über die AAA-Infrastruktur des Unternehmens. IG2.'),
  ('CIS-12.8', NULL, 'Dedizierte Rechner für administrative Tätigkeiten', NULL, 'Administratoren erledigen administrative Aufgaben auf eigens dafür vorgesehenen Arbeitsplätzen. IG3.'),
  ('CIS-13.1', NULL, 'Zentrale Alarmierung bei Sicherheitsereignissen', NULL, 'Alarme zu Sicherheitsereignissen aller Unternehmenswerte laufen zentral zusammen. IG2.'),
  ('CIS-13.2', NULL, 'Hostbasierte Angriffserkennung', NULL, 'Es wird ein hostbasiertes System zur Angriffserkennung (HIDS) eingesetzt. IG2.'),
  ('CIS-13.3', NULL, 'Netzbasierte Angriffserkennung', NULL, 'Es wird ein netzbasiertes System zur Angriffserkennung (NIDS) eingesetzt. IG2.'),
  ('CIS-13.4', NULL, 'Filterung zwischen Netzsegmenten', NULL, 'Der Datenverkehr zwischen Netzsegmenten wird, wo sinnvoll, gefiltert. IG2.'),
  ('CIS-13.5', NULL, 'Zugriffssteuerung für entfernte Werte', NULL, 'Der Zugriff von Werten, die sich aus der Ferne mit Unternehmensressourcen verbinden, wird gesteuert. IG2.'),
  ('CIS-13.6', NULL, 'Erfassung von Netzwerkfluss-Protokollen', NULL, 'Flussdaten bzw. Netzwerkverkehr von Netzwerkgeräten werden erfasst, ausgewertet und für Alarme genutzt. IG2.'),
  ('CIS-13.7', NULL, 'Hostbasierte Angriffsverhinderung', NULL, 'Es wird ein hostbasiertes System zur Angriffsverhinderung (HIPS) eingesetzt. IG3.'),
  ('CIS-13.8', NULL, 'Netzbasierte Angriffsverhinderung', NULL, 'Es wird ein netzbasiertes System zur Angriffsverhinderung (NIPS) eingesetzt. IG3.'),
  ('CIS-13.9', NULL, 'Zugriffssteuerung auf Portebene', NULL, 'Der Netzzugang wird auf Portebene gesteuert, etwa mit 802.1X oder vergleichbaren Verfahren. IG3.'),
  ('CIS-13.10', NULL, 'Filterung auf Anwendungsebene', NULL, 'Am vom Unternehmen festgelegten Perimeter wird Datenverkehr auf Anwendungsebene gefiltert. IG3.'),
  ('CIS-13.11', NULL, 'Feinjustierung der Alarmschwellen', NULL, 'Die Schwellenwerte für Ereignisse im SIEM werden regelmäßig angepasst. IG3.'),
  ('CIS-14.1', NULL, 'Programm zur Sicherheitssensibilisierung', NULL, 'Die Organisation betreibt ein gepflegtes Programm zur Sensibilisierung für Informationssicherheit. IG1.'),
  ('CIS-14.2', NULL, 'Schulung zum Erkennen von Social Engineering', NULL, 'Beschäftigte lernen, Social-Engineering-Angriffe wie Phishing, Pretexting oder Tailgating zu erkennen. IG1.'),
  ('CIS-14.3', NULL, 'Schulung zu bewährten Authentisierungspraktiken', NULL, 'Beschäftigte werden zu guter Authentisierungspraxis geschult, etwa MFA und starke Passwörter. IG1.'),
  ('CIS-14.4', NULL, 'Schulung zum Umgang mit Daten', NULL, 'Beschäftigte lernen, sensible Daten zu erkennen und richtig zu speichern, zu übermitteln, zu archivieren und zu vernichten. IG2.'),
  ('CIS-14.5', NULL, 'Schulung zu Ursachen unbeabsichtigter Datenpreisgabe', NULL, 'Beschäftigte werden darüber aufgeklärt, wodurch Daten unbeabsichtigt offengelegt werden können. IG1.'),
  ('CIS-14.6', NULL, 'Schulung zum Erkennen und Melden von Sicherheitsvorfällen', NULL, 'Beschäftigte lernen, mögliche Sicherheitsvorfälle zu erkennen und zu melden. IG1.'),
  ('CIS-14.7', NULL, 'Schulung zum Erkennen fehlender Sicherheitsupdates', NULL, 'Beschäftigte lernen zu erkennen und zu melden, wenn auf ihren Geräten Sicherheitsupdates fehlen. IG1.'),
  ('CIS-14.8', NULL, 'Schulung zu Risiken unsicherer Netze', NULL, 'Beschäftigte werden über die Gefahren aufgeklärt, die mit der Nutzung unsicherer Netze wie öffentlichem WLAN verbunden sind. IG1.'),
  ('CIS-14.9', NULL, 'Rollenspezifische Sensibilisierung und Kompetenzschulung', NULL, 'Für bestimmte Rollen (z. B. Entwickler, Administratoren, Führungskräfte) gibt es zugeschnittene Sicherheitsschulungen. IG2.'),
  ('CIS-15.1', NULL, 'Verzeichnis der Dienstleister', NULL, 'Die eingesetzten Dienstleister werden in einem gepflegten Verzeichnis geführt. IG1.'),
  ('CIS-15.2', NULL, 'Richtlinie zur Steuerung von Dienstleistern', NULL, 'Die Organisation legt eine Richtlinie für die Steuerung von Dienstleistern fest und hält sie aktuell. IG1.'),
  ('CIS-15.3', NULL, 'Klassifizierung von Dienstleistern', NULL, 'Dienstleister werden nach Sensibilität und Umfang der Daten sowie nach Verfügbarkeitsanforderungen eingestuft. IG2.'),
  ('CIS-15.4', NULL, 'Sicherheitsanforderungen in Dienstleisterverträgen', NULL, 'Verträge mit Dienstleistern enthalten Sicherheitsanforderungen. IG2.'),
  ('CIS-15.5', NULL, 'Bewertung von Dienstleistern', NULL, 'Dienstleister werden in einem Rhythmus bewertet, der ihrer Einstufung entspricht. IG3.'),
  ('CIS-15.6', NULL, 'Überwachung von Dienstleistern', NULL, 'Es wird überwacht, ob Dienstleister die Richtlinie zur Dienstleistersteuerung einhalten. IG3.'),
  ('CIS-15.7', NULL, 'Sichere Beendigung von Dienstleisterbeziehungen', NULL, 'Bei Vertragsende werden Dienstleister geordnet und sicher abgelöst. IG3.'),
  ('CIS-16.1', NULL, 'Prozess für sichere Anwendungsentwicklung', NULL, 'Für die Anwendungsentwicklung besteht ein festgelegter, gepflegter Prozess mit Sicherheitsvorgaben. IG2.'),
  ('CIS-16.2', NULL, 'Prozess für die Annahme und Behandlung von Softwareschwachstellen', NULL, 'Ein gepflegter Prozess regelt, wie gemeldete Softwareschwachstellen entgegengenommen und behandelt werden. IG2.'),
  ('CIS-16.3', NULL, 'Ursachenanalyse bei Sicherheitsschwachstellen', NULL, 'Für Sicherheitsschwachstellen wird eine Ursachenanalyse durchgeführt. IG2.'),
  ('CIS-16.4', NULL, 'Inventar der Drittanbieter-Softwarekomponenten', NULL, 'Für selbst entwickelte Software wird eine Stückliste der Softwarekomponenten (SBOM) geführt. IG2.'),
  ('CIS-16.5', NULL, 'Aktuelle und vertrauenswürdige Drittanbieter-Komponenten', NULL, 'Es werden nur aktuelle und vertrauenswürdige Softwarekomponenten von Drittanbietern verwendet. IG2.'),
  ('CIS-16.6', NULL, 'Bewertungssystem für den Schweregrad von Anwendungsschwachstellen', NULL, 'Ein Bewertungssystem samt Prozess zur Einstufung des Schweregrads von Softwareschwachstellen wird gepflegt. IG2.'),
  ('CIS-16.7', NULL, 'Standardvorlagen zur Härtung der Anwendungsinfrastruktur', NULL, 'Für die Anwendungsinfrastruktur werden standardisierte Härtungsvorlagen genutzt. IG2.'),
  ('CIS-16.8', NULL, 'Trennung von Produktiv- und Nicht-Produktivsystemen', NULL, 'Produktivsysteme werden von Entwicklungs- und Testsystemen getrennt. IG2.'),
  ('CIS-16.9', NULL, 'Schulung von Entwicklern in Anwendungssicherheit und sicherer Programmierung', NULL, 'Entwickler werden in sicherer Programmierung geschult. IG2.'),
  ('CIS-16.10', NULL, 'Sichere Entwurfsprinzipien in Anwendungsarchitekturen', NULL, 'Beim Entwurf von Anwendungsarchitekturen werden Prinzipien der sicheren Gestaltung angewandt. IG2.'),
  ('CIS-16.11', NULL, 'Geprüfte Module für Sicherheitskomponenten', NULL, 'Für Sicherheitsfunktionen wie Authentisierung, Verschlüsselung oder Protokollierung werden bewährte, geprüfte Module oder Dienste genutzt. IG2.'),
  ('CIS-16.12', NULL, 'Sicherheitsprüfungen auf Code-Ebene', NULL, 'In der CI-Pipeline laufen Sicherheitsprüfungen des Codes, etwa SAST und SCA. IG3.'),
  ('CIS-16.13', NULL, 'Penetrationstests von Anwendungen', NULL, 'Anwendungen werden Penetrationstests unterzogen. IG3.'),
  ('CIS-16.14', NULL, 'Bedrohungsmodellierung', NULL, 'Für selbst entwickelte Anwendungen wird eine Bedrohungsmodellierung durchgeführt. IG3.'),
  ('CIS-17.1', NULL, 'Benennung von Personal für die Vorfallbehandlung', NULL, 'Für die Behandlung von Sicherheitsvorfällen werden eine verantwortliche Person und mindestens eine Vertretung benannt. IG1.'),
  ('CIS-17.2', NULL, 'Kontaktdaten für die Meldung von Sicherheitsvorfällen', NULL, 'Eine Kontaktliste interner und externer Stellen für die Meldung von Sicherheitsvorfällen wird gepflegt. IG1.'),
  ('CIS-17.3', NULL, 'Unternehmensweiter Meldeprozess für Vorfälle', NULL, 'Ein gepflegter Ablauf regelt, wie Sicherheitsvorfälle gemeldet werden. IG1.'),
  ('CIS-17.4', NULL, 'Prozess zur Reaktion auf Sicherheitsvorfälle', NULL, 'Ein gepflegter Prozess zur Vorfallreaktion regelt Rollen, Compliance-Anforderungen und Kommunikation. IG2.'),
  ('CIS-17.5', NULL, 'Zuweisung zentraler Rollen und Verantwortlichkeiten', NULL, 'Rollen und Verantwortlichkeiten für die Vorfallreaktion (z. B. Einsatzleitung, Kommunikation) werden festgelegt. IG2.'),
  ('CIS-17.6', NULL, 'Kommunikationswege während der Vorfallreaktion', NULL, 'Für die Vorfallreaktion werden vom regulären Netz unabhängige Kommunikationswege festgelegt. IG2.'),
  ('CIS-17.7', NULL, 'Regelmäßige Übungen zur Vorfallreaktion', NULL, 'Die Vorfallreaktion wird regelmäßig geübt, etwa als Planspiel oder technische Übung. IG2.'),
  ('CIS-17.8', NULL, 'Nachbetrachtung von Vorfällen', NULL, 'Nach Sicherheitsvorfällen werden Nachbetrachtungen durchgeführt und Erkenntnisse festgehalten (Lessons Learned). IG2.'),
  ('CIS-17.9', NULL, 'Schwellenwerte für Sicherheitsvorfälle', NULL, 'Schwellenwerte, ab denen ein Ereignis als Sicherheitsvorfall gilt, werden festgelegt und gepflegt. IG3.'),
  ('CIS-18.1', NULL, 'Programm für Penetrationstests', NULL, 'Die Organisation betreibt ein Penetrationstest-Programm, das zu ihrer Größe, Komplexität und Reife passt. IG2.'),
  ('CIS-18.2', NULL, 'Regelmäßige externe Penetrationstests', NULL, 'Externe Penetrationstests werden in regelmäßigen Abständen durchgeführt. IG2.'),
  ('CIS-18.3', NULL, 'Behebung von Feststellungen aus Penetrationstests', NULL, 'Feststellungen aus Penetrationstests werden nach Risiko und Priorität behoben. IG2.'),
  ('CIS-18.4', NULL, 'Validierung der Sicherheitsmaßnahmen', NULL, 'Nach der Behebung von Pentest-Feststellungen wird die Wirksamkeit der Sicherheitsmaßnahmen überprüft. IG3.'),
  ('CIS-18.5', NULL, 'Regelmäßige interne Penetrationstests', NULL, 'Interne Penetrationstests werden entsprechend den Programmvorgaben durchgeführt, mindestens jährlich. IG3.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'cis_controls_v8'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
