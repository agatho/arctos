-- ============================================================================
-- ARCTOS Seed: MITRE ATT&CK Enterprise Framework v15.1
-- Source: MITRE ATT&CK (https://attack.mitre.org/)
-- Used by Sprint 5a: ISMS threat/risk catalog for cyber threat modeling
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-311ae0000007',
  'MITRE ATT&CK Enterprise',
  'MITRE ATT&CK Enterprise Framework — Adversarial Tactics, Techniques, and Common Knowledge for enterprise IT environments',
  'risk', 'platform', 'mitre_attack_enterprise', '15.1', true, '{isms}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "mitre_attack_enterprise" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('mitre_attack_enterprise', 'MITRE ATT&CK Enterprise', 'MITRE ATT&CK Enterprise Framework – Taktiken, Techniken und Erkenntnisse über Angreifer (Adversarial Tactics, Techniques, and Common Knowledge) für Unternehmens-IT-Umgebungen')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- TA0043 — Reconnaissance
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0043', 'Reconnaissance', 'The adversary is trying to gather information they can use to plan future operations.', 0, 1, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1595', 'Active Scanning', 'Adversaries may execute active reconnaissance scans to gather information that can be used during targeting.', 1, 2, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1595.001', 'Scanning IP Blocks', 'Adversaries may scan victim IP blocks to gather information that can be used during targeting.', 2, 3, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1595.002', 'Vulnerability Scanning', 'Adversaries may scan victims for vulnerabilities that can be used during targeting.', 2, 4, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1595.003', 'Wordlist Scanning', 'Adversaries may iteratively probe infrastructure using brute-forcing and crawling techniques.', 2, 5, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1592', 'Gather Victim Host Information', 'Adversaries may gather information about the victim hosts that can be used during targeting.', 1, 6, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1592.001', 'Hardware', 'Adversaries may gather information about the victim host hardware that can be used during targeting.', 2, 7, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1592.002', 'Software', 'Adversaries may gather information about the victim host software that can be used during targeting.', 2, 8, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1589', 'Gather Victim Identity Information', 'Adversaries may gather information about the victim identity that can be used during targeting.', 1, 9, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1589.001', 'Credentials', 'Adversaries may gather credentials that can be used during targeting.', 2, 10, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1589.002', 'Email Addresses', 'Adversaries may gather email addresses that can be used during targeting.', 2, 11, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1590', 'Gather Victim Network Information', 'Adversaries may gather information about the victim network that can be used during targeting.', 1, 12, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1590.001', 'Domain Properties', 'Adversaries may gather information about the victim network domain properties.', 2, 13, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1590.002', 'DNS', 'Adversaries may gather information about the victim DNS that can be used during targeting.', 2, 14, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1591', 'Gather Victim Org Information', 'Adversaries may gather information about the victim organization that can be used during targeting.', 1, 15, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1598', 'Phishing for Information', 'Adversaries may send phishing messages to elicit sensitive information that can be used during targeting.', 1, 16, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1598.001', 'Spearphishing Service', 'Adversaries may send spearphishing messages via third-party services to elicit sensitive information.', 2, 17, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1598.002', 'Spearphishing Attachment', 'Adversaries may send spearphishing messages with a malicious attachment to elicit sensitive information.', 2, 18, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1598.003', 'Spearphishing Link', 'Adversaries may send spearphishing messages with a malicious link to elicit sensitive information.', 2, 19, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1597', 'Search Closed Sources', 'Adversaries may search and gather information about victims from closed sources that can be used during targeting.', 1, 20, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1596', 'Search Open Technical Databases', 'Adversaries may search freely available technical databases for information about victims.', 1, 21, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1593', 'Search Open Websites/Domains', 'Adversaries may search freely available websites and domains for information about victims.', 1, 22, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0042 — Resource Development
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0042', 'Resource Development', 'The adversary is trying to establish resources they can use to support operations.', 0, 23, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1583', 'Acquire Infrastructure', 'Adversaries may buy, lease, or rent infrastructure that can be used during targeting.', 1, 24, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1583.001', 'Domains', 'Adversaries may acquire domains that can be used during targeting.', 2, 25, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1583.003', 'Virtual Private Server', 'Adversaries may rent Virtual Private Servers that can be used during targeting.', 2, 26, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1583.006', 'Web Services', 'Adversaries may register for web services that can be used during targeting.', 2, 27, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1586', 'Compromise Accounts', 'Adversaries may compromise accounts with services that can be used during targeting.', 1, 28, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1586.001', 'Social Media Accounts', 'Adversaries may compromise social media accounts that can be used during targeting.', 2, 29, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1586.002', 'Email Accounts', 'Adversaries may compromise email accounts that can be used during targeting.', 2, 30, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1584', 'Compromise Infrastructure', 'Adversaries may compromise third-party infrastructure that can be used during targeting.', 1, 31, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1587', 'Develop Capabilities', 'Adversaries may build capabilities that can be used during targeting.', 1, 32, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1587.001', 'Malware', 'Adversaries may develop malware that can be used during targeting.', 2, 33, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1587.002', 'Code Signing Certificates', 'Adversaries may create self-signed code signing certificates for use during targeting.', 2, 34, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1587.003', 'Digital Certificates', 'Adversaries may create self-signed SSL/TLS certificates for use during targeting.', 2, 35, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1587.004', 'Exploits', 'Adversaries may develop exploits that can be used during targeting.', 2, 36, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1588', 'Obtain Capabilities', 'Adversaries may buy and/or steal capabilities that can be used during targeting.', 1, 37, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1588.001', 'Malware', 'Adversaries may buy, steal, or download malware that can be used during targeting.', 2, 38, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1588.002', 'Tool', 'Adversaries may buy, steal, or download tools that can be used during targeting.', 2, 39, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1588.005', 'Exploits', 'Adversaries may buy, steal, or download exploits that can be used during targeting.', 2, 40, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1585', 'Establish Accounts', 'Adversaries may create and cultivate accounts with services that can be used during targeting.', 1, 41, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1608', 'Stage Capabilities', 'Adversaries may upload, install, or otherwise set up capabilities that can be used during targeting.', 1, 42, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1608.001', 'Upload Malware', 'Adversaries may upload malware to third-party or adversary-controlled infrastructure to make it accessible during targeting.', 2, 43, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1608.005', 'Link Target', 'Adversaries may put in place resources that are referenced by a link that can be used during targeting.', 2, 44, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0001 — Initial Access
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0001', 'Initial Access', 'The adversary is trying to get into your network.', 0, 45, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1566', 'Phishing', 'Adversaries may send phishing messages to gain access to victim systems.', 1, 46, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1566.001', 'Spearphishing Attachment', 'Adversaries may send spearphishing emails with a malicious attachment in an attempt to gain access to victim systems.', 2, 47, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1566.002', 'Spearphishing Link', 'Adversaries may send spearphishing emails with a malicious link in an attempt to gain access to victim systems.', 2, 48, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1566.003', 'Spearphishing via Service', 'Adversaries may send spearphishing messages via third-party services in an attempt to gain access to victim systems.', 2, 49, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1566.004', 'Spearphishing Voice', 'Adversaries may use voice communications to ultimately gain access to victim systems.', 2, 50, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1190', 'Exploit Public-Facing Application', 'Adversaries may attempt to exploit a weakness in an Internet-facing host or system to initially access a network.', 1, 51, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1133', 'External Remote Services', 'Adversaries may leverage external-facing remote services to initially access a network.', 1, 52, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1200', 'Hardware Additions', 'Adversaries may introduce computer accessories or hardware to gain access to systems or networks.', 1, 53, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1078', 'Valid Accounts', 'Adversaries may obtain and abuse credentials of existing accounts as a means of gaining initial access.', 1, 54, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1078.001', 'Default Accounts', 'Adversaries may obtain and abuse credentials of a default account as a means of gaining initial access.', 2, 55, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1078.002', 'Domain Accounts', 'Adversaries may obtain and abuse credentials of a domain account as a means of gaining initial access.', 2, 56, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1078.003', 'Local Accounts', 'Adversaries may obtain and abuse credentials of a local account as a means of gaining initial access.', 2, 57, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1078.004', 'Cloud Accounts', 'Adversaries may obtain and abuse credentials of a cloud account as a means of gaining initial access.', 2, 58, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1189', 'Drive-by Compromise', 'Adversaries may gain access to a system through a user visiting a website over the normal course of browsing.', 1, 59, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1199', 'Trusted Relationship', 'Adversaries may breach or otherwise leverage organizations who have access to intended victims.', 1, 60, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1195', 'Supply Chain Compromise', 'Adversaries may manipulate products or product delivery mechanisms prior to receipt by a final consumer.', 1, 61, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1195.001', 'Compromise Software Dependencies and Development Tools', 'Adversaries may manipulate software dependencies and development tools prior to receipt by a final consumer.', 2, 62, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1195.002', 'Compromise Software Supply Chain', 'Adversaries may manipulate application software prior to receipt by a final consumer.', 2, 63, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1659', 'Content Injection', 'Adversaries may gain access to victim systems by injecting malicious content into systems accessible by the victim.', 1, 64, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0002 — Execution
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0002', 'Execution', 'The adversary is trying to run malicious code.', 0, 65, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1059', 'Command and Scripting Interpreter', 'Adversaries may abuse command and script interpreters to execute commands, scripts, or binaries.', 1, 66, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1059.001', 'PowerShell', 'Adversaries may abuse PowerShell commands and scripts for execution.', 2, 67, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1059.003', 'Windows Command Shell', 'Adversaries may abuse the Windows command shell for execution.', 2, 68, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1059.004', 'Unix Shell', 'Adversaries may abuse Unix shell commands and scripts for execution.', 2, 69, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1059.005', 'Visual Basic', 'Adversaries may abuse Visual Basic for execution.', 2, 70, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1059.006', 'Python', 'Adversaries may abuse Python commands and scripts for execution.', 2, 71, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1059.007', 'JavaScript', 'Adversaries may abuse JavaScript for execution.', 2, 72, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1204', 'User Execution', 'An adversary may rely upon specific actions by a user in order to gain execution.', 1, 73, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1204.001', 'Malicious Link', 'An adversary may rely upon a user clicking a malicious link in order to gain execution.', 2, 74, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1204.002', 'Malicious File', 'An adversary may rely upon a user opening a malicious file in order to gain execution.', 2, 75, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1203', 'Exploitation for Client Execution', 'Adversaries may exploit software vulnerabilities in client applications to execute code.', 1, 76, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1047', 'Windows Management Instrumentation', 'Adversaries may abuse Windows Management Instrumentation (WMI) to execute malicious commands and payloads.', 1, 77, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1053', 'Scheduled Task/Job', 'Adversaries may abuse task scheduling functionality to facilitate initial or recurring execution of malicious code.', 1, 78, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1053.005', 'Scheduled Task', 'Adversaries may abuse the Windows Task Scheduler to perform task scheduling for initial or recurring execution.', 2, 79, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1053.003', 'Cron', 'Adversaries may abuse the cron utility to perform task scheduling for initial or recurring execution.', 2, 80, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1569', 'System Services', 'Adversaries may abuse system services or daemons to execute commands or programs.', 1, 81, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1569.002', 'Service Execution', 'Adversaries may abuse the Windows service control manager to execute malicious commands or payloads.', 2, 82, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1559', 'Inter-Process Communication', 'Adversaries may abuse inter-process communication mechanisms for local code or command execution.', 1, 83, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1106', 'Native API', 'Adversaries may interact with the native OS application programming interface to execute behaviors.', 1, 84, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1129', 'Shared Modules', 'Adversaries may execute malicious payloads via loading shared modules.', 1, 85, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0003 — Persistence
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0003', 'Persistence', 'The adversary is trying to maintain their foothold.', 0, 86, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1547', 'Boot or Logon Autostart Execution', 'Adversaries may configure system settings to automatically execute a program during system boot or logon.', 1, 87, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1547.001', 'Registry Run Keys / Startup Folder', 'Adversaries may achieve persistence by adding a program to a startup folder or referencing it with a Registry run key.', 2, 88, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1547.004', 'Winlogon Helper DLL', 'Adversaries may abuse features of Winlogon to execute DLLs during logon.', 2, 89, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1136', 'Create Account', 'Adversaries may create an account to maintain access to victim systems.', 1, 90, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1136.001', 'Local Account', 'Adversaries may create a local account to maintain access to victim systems.', 2, 91, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1136.002', 'Domain Account', 'Adversaries may create a domain account to maintain access to victim systems.', 2, 92, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1136.003', 'Cloud Account', 'Adversaries may create a cloud account to maintain access to victim systems.', 2, 93, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1543', 'Create or Modify System Process', 'Adversaries may create or modify system-level processes to repeatedly execute malicious payloads as part of persistence.', 1, 94, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1543.003', 'Windows Service', 'Adversaries may create or modify Windows services to repeatedly execute malicious payloads as part of persistence.', 2, 95, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1543.002', 'Systemd Service', 'Adversaries may create or modify systemd services to repeatedly execute malicious payloads as part of persistence.', 2, 96, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1505', 'Server Software Component', 'Adversaries may abuse legitimate extensible development features of servers to establish persistent access.', 1, 97, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1505.003', 'Web Shell', 'Adversaries may backdoor web servers with web shells to establish persistent access to systems.', 2, 98, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1098', 'Account Manipulation', 'Adversaries may manipulate accounts to maintain or elevate access to victim systems.', 1, 99, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1098.001', 'Additional Cloud Credentials', 'Adversaries may add adversary-controlled credentials to a cloud account to maintain persistent access.', 2, 100, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1053.005', 'Scheduled Task', 'Adversaries may abuse the Windows Task Scheduler to perform task scheduling for persistence.', 2, 101, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1546', 'Event Triggered Execution', 'Adversaries may establish persistence using system mechanisms that trigger execution based on specific events.', 1, 102, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1546.003', 'Windows Management Instrumentation Event Subscription', 'Adversaries may establish persistence using WMI event subscriptions.', 2, 103, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1546.015', 'Component Object Model Hijacking', 'Adversaries may establish persistence by executing malicious content triggered by hijacked COM references.', 2, 104, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1574', 'Hijack Execution Flow', 'Adversaries may execute their own malicious payloads by hijacking the way operating systems run programs.', 1, 105, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1574.001', 'DLL Search Order Hijacking', 'Adversaries may execute their own malicious payloads by hijacking the search order used to load DLLs.', 2, 106, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1574.002', 'DLL Side-Loading', 'Adversaries may execute their own malicious payloads by side-loading DLLs.', 2, 107, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1556', 'Modify Authentication Process', 'Adversaries may modify authentication mechanisms and processes to access user credentials or enable otherwise unwarranted access.', 1, 108, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0004 — Privilege Escalation
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0004', 'Privilege Escalation', 'The adversary is trying to gain higher-level permissions.', 0, 109, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1068', 'Exploitation for Privilege Escalation', 'Adversaries may exploit software vulnerabilities in an attempt to elevate privileges.', 1, 110, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1548', 'Abuse Elevation Control Mechanism', 'Adversaries may circumvent mechanisms designed to control elevated privileges to gain higher-level permissions.', 1, 111, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1548.002', 'Bypass User Account Control', 'Adversaries may bypass UAC mechanisms to elevate process privileges on system.', 2, 112, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1548.001', 'Setuid and Setgid', 'An adversary may abuse configurations where an application has the setuid or setgid bits set.', 2, 113, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1548.003', 'Sudo and Sudo Caching', 'Adversaries may perform sudo caching and/or use the sudoers file to elevate privileges.', 2, 114, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1134', 'Access Token Manipulation', 'Adversaries may modify access tokens to operate under a different user or system security context.', 1, 115, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1134.001', 'Token Impersonation/Theft', 'Adversaries may duplicate then impersonate another users existing token to escalate privileges.', 2, 116, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1055', 'Process Injection', 'Adversaries may inject code into processes in order to evade process-based defenses as well as possibly elevate privileges.', 1, 117, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1055.001', 'Dynamic-link Library Injection', 'Adversaries may inject dynamic-link libraries into processes in order to evade process-based defenses.', 2, 118, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1055.012', 'Process Hollowing', 'Adversaries may inject malicious code into suspended and hollowed processes in order to evade process-based defenses.', 2, 119, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1484', 'Domain or Tenant Policy Modification', 'Adversaries may modify the configuration settings of a domain or identity tenant to evade defenses and escalate privileges.', 1, 120, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1484.001', 'Group Policy Modification', 'Adversaries may modify Group Policy Objects to subvert the intended discretionary access controls for a domain.', 2, 121, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0005 — Defense Evasion
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0005', 'Defense Evasion', 'The adversary is trying to avoid being detected.', 0, 122, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1027', 'Obfuscated Files or Information', 'Adversaries may attempt to make an executable or file difficult to discover or analyze by encrypting, encoding, or otherwise obfuscating its contents.', 1, 123, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1027.001', 'Binary Padding', 'Adversaries may use binary padding to add junk data and change the on-disk representation of malware.', 2, 124, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1027.010', 'Command Obfuscation', 'Adversaries may obfuscate content during command execution to impede detection.', 2, 125, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1070', 'Indicator Removal', 'Adversaries may delete or modify artifacts generated within systems to remove evidence of their presence.', 1, 126, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1070.001', 'Clear Windows Event Logs', 'Adversaries may clear Windows Event Logs to hide the activity of an intrusion.', 2, 127, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1070.004', 'File Deletion', 'Adversaries may delete files left behind by the actions of their intrusion activity.', 2, 128, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1070.006', 'Timestomp', 'Adversaries may modify file time attributes to hide new or changes to existing files.', 2, 129, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1036', 'Masquerading', 'Adversaries may attempt to manipulate features of their artifacts to make them appear legitimate or benign to users.', 1, 130, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1036.005', 'Match Legitimate Name or Location', 'Adversaries may match or approximate the name or location of legitimate files or resources when naming/placing them.', 2, 131, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1036.007', 'Double File Extension', 'Adversaries may abuse a double extension in the filename as a means of masquerading the true file type.', 2, 132, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1562', 'Impair Defenses', 'Adversaries may maliciously modify components of a victim environment in order to hinder or disable defensive mechanisms.', 1, 133, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1562.001', 'Disable or Modify Tools', 'Adversaries may modify and/or disable security tools to avoid possible detection of their malware and activities.', 2, 134, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1562.002', 'Disable Windows Event Logging', 'Adversaries may disable Windows event logging to limit data that can be leveraged for detections and audits.', 2, 135, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1562.004', 'Disable or Modify System Firewall', 'Adversaries may disable or modify system firewalls in order to bypass controls limiting network usage.', 2, 136, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1140', 'Deobfuscate/Decode Files or Information', 'Adversaries may use obfuscated files or information to hide artifacts of an intrusion from analysis.', 1, 137, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1218', 'System Binary Proxy Execution', 'Adversaries may bypass process and/or signature-based defenses by proxying execution of malicious content with signed binaries.', 1, 138, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1218.011', 'Rundll32', 'Adversaries may abuse rundll32.exe to proxy execution of malicious code.', 2, 139, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1218.005', 'Mshta', 'Adversaries may abuse mshta.exe to proxy execution of malicious .hta files and Javascript or VBScript.', 2, 140, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1112', 'Modify Registry', 'Adversaries may interact with the Windows Registry to hide configuration information within Registry keys.', 1, 141, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1497', 'Virtualization/Sandbox Evasion', 'Adversaries may employ various means to detect and avoid virtualization and analysis environments.', 1, 142, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1620', 'Reflective Code Loading', 'Adversaries may reflectively load code into a process in order to conceal the execution of malicious payloads.', 1, 143, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0006 — Credential Access
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0006', 'Credential Access', 'The adversary is trying to steal account names and passwords.', 0, 144, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1003', 'OS Credential Dumping', 'Adversaries may attempt to dump credentials to obtain account login and credential material.', 1, 145, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1003.001', 'LSASS Memory', 'Adversaries may attempt to access credential material stored in the process memory of LSASS.', 2, 146, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1003.002', 'Security Account Manager', 'Adversaries may attempt to extract credential material from the Security Account Manager (SAM) database.', 2, 147, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1003.003', 'NTDS', 'Adversaries may attempt to access or create a copy of the Active Directory domain database (NTDS.dit).', 2, 148, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1003.006', 'DCSync', 'Adversaries may attempt to access credentials and other sensitive information by abusing a Windows Domain Controllers API.', 2, 149, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1110', 'Brute Force', 'Adversaries may use brute force techniques to gain access to accounts when passwords are unknown or when password hashes are obtained.', 1, 150, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1110.001', 'Password Guessing', 'Adversaries may guess passwords to attempt access to accounts.', 2, 151, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1110.002', 'Password Cracking', 'Adversaries may use password cracking to attempt to recover usable credentials from captured hashes.', 2, 152, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1110.003', 'Password Spraying', 'Adversaries may use a single or small list of commonly used passwords against many different accounts.', 2, 153, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1110.004', 'Credential Stuffing', 'Adversaries may use credentials obtained from breach dumps of unrelated accounts to gain access.', 2, 154, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1555', 'Credentials from Password Stores', 'Adversaries may search for common password storage locations to obtain user credentials.', 1, 155, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1555.003', 'Credentials from Web Browsers', 'Adversaries may acquire credentials from web browsers by reading files specific to the target browser.', 2, 156, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1056', 'Input Capture', 'Adversaries may use methods of capturing user input to obtain credentials or collect information.', 1, 157, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1056.001', 'Keylogging', 'Adversaries may log user keystrokes to intercept credentials as the user types them.', 2, 158, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1557', 'Adversary-in-the-Middle', 'Adversaries may attempt to position themselves between two or more networked devices to support follow-on behaviors.', 1, 159, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1557.001', 'LLMNR/NBT-NS Poisoning and SMB Relay', 'Adversaries may spoof an authoritative source for name resolution to force communication with an adversary controlled system.', 2, 160, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1558', 'Steal or Forge Kerberos Tickets', 'Adversaries may attempt to subvert Kerberos authentication by stealing or forging Kerberos tickets.', 1, 161, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1558.003', 'Kerberoasting', 'Adversaries may abuse a valid Kerberos ticket-granting ticket or sniff network traffic to obtain ticket-granting service tickets.', 2, 162, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1539', 'Steal Web Session Cookie', 'Adversaries may steal web application or service session cookies and use them to gain access to web applications or Internet services.', 1, 163, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1552', 'Unsecured Credentials', 'Adversaries may search compromised systems to find and obtain insecurely stored credentials.', 1, 164, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1552.001', 'Credentials In Files', 'Adversaries may search local file systems and remote file shares for files containing insecurely stored credentials.', 2, 165, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0007 — Discovery
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0007', 'Discovery', 'The adversary is trying to figure out your environment.', 0, 166, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1087', 'Account Discovery', 'Adversaries may attempt to get a listing of valid accounts, usernames, or email addresses on a system or within a compromised environment.', 1, 167, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1087.001', 'Local Account', 'Adversaries may attempt to get a listing of local system accounts.', 2, 168, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1087.002', 'Domain Account', 'Adversaries may attempt to get a listing of domain accounts.', 2, 169, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1082', 'System Information Discovery', 'An adversary may attempt to get detailed information about the operating system and hardware.', 1, 170, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1083', 'File and Directory Discovery', 'Adversaries may enumerate files and directories or may search in specific locations of a host or network share.', 1, 171, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1057', 'Process Discovery', 'Adversaries may attempt to get information about running processes on a system.', 1, 172, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1049', 'System Network Connections Discovery', 'Adversaries may attempt to get a listing of network connections to or from the compromised system.', 1, 173, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1016', 'System Network Configuration Discovery', 'Adversaries may look for details about the network configuration and settings of systems they access.', 1, 174, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1018', 'Remote System Discovery', 'Adversaries may attempt to get a listing of other systems by IP address, hostname, or other logical identifier.', 1, 175, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1069', 'Permission Groups Discovery', 'Adversaries may attempt to discover group and permission settings.', 1, 176, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1069.001', 'Local Groups', 'Adversaries may attempt to find local system groups and permission settings.', 2, 177, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1069.002', 'Domain Groups', 'Adversaries may attempt to find domain-level groups and permission settings.', 2, 178, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1012', 'Query Registry', 'Adversaries may interact with the Windows Registry to gather information about the system, configuration, and installed software.', 1, 179, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1518', 'Software Discovery', 'Adversaries may attempt to get a listing of software and software versions that are installed on a system.', 1, 180, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1518.001', 'Security Software Discovery', 'Adversaries may attempt to get a listing of security software, configurations, defensive tools, and sensors that are installed on a system.', 2, 181, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1033', 'System Owner/User Discovery', 'Adversaries may attempt to identify the primary user, currently logged in user, set of users that commonly uses a system, or whether a user is actively using the system.', 1, 182, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1007', 'System Service Discovery', 'Adversaries may try to gather information about registered local system services.', 1, 183, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0008 — Lateral Movement
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0008', 'Lateral Movement', 'The adversary is trying to move through your environment.', 0, 184, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1021', 'Remote Services', 'Adversaries may use valid accounts to log into a service specifically designed to accept remote connections.', 1, 185, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1021.001', 'Remote Desktop Protocol', 'Adversaries may use valid accounts to log into a computer using the Remote Desktop Protocol.', 2, 186, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1021.002', 'SMB/Windows Admin Shares', 'Adversaries may use valid accounts to interact with a remote network share using Server Message Block.', 2, 187, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1021.003', 'Distributed Component Object Model', 'Adversaries may use valid accounts to interact with remote machines by taking advantage of DCOM.', 2, 188, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1021.004', 'SSH', 'Adversaries may use valid accounts to log into remote machines using Secure Shell.', 2, 189, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1021.006', 'Windows Remote Management', 'Adversaries may use valid accounts to interact with remote systems using Windows Remote Management.', 2, 190, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1570', 'Lateral Tool Transfer', 'Adversaries may transfer tools or other files between systems in a compromised environment.', 1, 191, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1563', 'Remote Service Session Hijacking', 'Adversaries may take control of preexisting sessions with remote services to move laterally in an environment.', 1, 192, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1563.001', 'SSH Hijacking', 'Adversaries may hijack a legitimate user SSH session to move laterally within an environment.', 2, 193, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1563.002', 'RDP Hijacking', 'Adversaries may hijack a legitimate user RDP session to move laterally within an environment.', 2, 194, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1550', 'Use Alternate Authentication Material', 'Adversaries may use alternate authentication material such as password hashes, Kerberos tickets, and application access tokens.', 1, 195, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1550.002', 'Pass the Hash', 'Adversaries may authenticate to a remote service using the stolen hash of a user password.', 2, 196, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1550.003', 'Pass the Ticket', 'Adversaries may authenticate using a stolen Kerberos ticket.', 2, 197, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1210', 'Exploitation of Remote Services', 'Adversaries may exploit remote services to gain unauthorized access to internal systems.', 1, 198, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1534', 'Internal Spearphishing', 'Adversaries may use internal spearphishing to gain access to additional information or exploit other users within the same organization.', 1, 199, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0009 — Collection
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0009', 'Collection', 'The adversary is trying to gather data of interest to their goal.', 0, 200, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1560', 'Archive Collected Data', 'An adversary may compress and/or encrypt data that is collected prior to exfiltration.', 1, 201, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1560.001', 'Archive via Utility', 'Adversaries may use utilities to compress and/or encrypt collected data prior to exfiltration.', 2, 202, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1005', 'Data from Local System', 'Adversaries may search local system sources such as file systems and configuration files to find files of interest.', 1, 203, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1039', 'Data from Network Shared Drive', 'Adversaries may search network shares on computers they have compromised to find files of interest.', 1, 204, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1025', 'Data from Removable Media', 'Adversaries may search connected removable media on computers they have compromised to find files of interest.', 1, 205, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1074', 'Data Staged', 'Adversaries may stage collected data in a central location or directory prior to exfiltration.', 1, 206, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1074.001', 'Local Data Staging', 'Adversaries may stage collected data in a central location or directory on the local system prior to exfiltration.', 2, 207, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1074.002', 'Remote Data Staging', 'Adversaries may stage data collected from multiple systems in a central location or directory on one system prior to exfiltration.', 2, 208, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1114', 'Email Collection', 'Adversaries may target user email to collect sensitive information.', 1, 209, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1114.001', 'Local Email Collection', 'Adversaries may target user email on local systems to collect sensitive information.', 2, 210, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1114.002', 'Remote Email Collection', 'Adversaries may target an Exchange server, Office 365, or Google Workspace to collect sensitive information.', 2, 211, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1113', 'Screen Capture', 'Adversaries may attempt to take screen captures of the desktop to gather information.', 1, 212, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1119', 'Automated Collection', 'Once established within a system or network, an adversary may use automated techniques for collecting internal data.', 1, 213, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1185', 'Browser Session Hijacking', 'Adversaries may take advantage of security vulnerabilities and inherent functionality in browser software to change content or modify user-behaviors.', 1, 214, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1530', 'Data from Cloud Storage', 'Adversaries may access data from improperly secured cloud storage.', 1, 215, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0010 — Exfiltration
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0010', 'Exfiltration', 'The adversary is trying to steal data.', 0, 216, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1041', 'Exfiltration Over C2 Channel', 'Adversaries may steal data by exfiltrating it over an existing command and control channel.', 1, 217, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1048', 'Exfiltration Over Alternative Protocol', 'Adversaries may steal data by exfiltrating it over a different protocol than that of the existing command and control channel.', 1, 218, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1048.001', 'Exfiltration Over Symmetric Encrypted Non-C2 Protocol', 'Adversaries may steal data by exfiltrating it over a symmetrically encrypted non-C2 protocol.', 2, 219, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1048.002', 'Exfiltration Over Asymmetric Encrypted Non-C2 Protocol', 'Adversaries may steal data by exfiltrating it over an asymmetrically encrypted non-C2 protocol.', 2, 220, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1567', 'Exfiltration Over Web Service', 'Adversaries may use an existing, legitimate external Web service to exfiltrate data.', 1, 221, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1567.002', 'Exfiltration to Cloud Storage', 'Adversaries may exfiltrate data to a cloud storage service rather than over their primary command and control channel.', 2, 222, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1029', 'Scheduled Transfer', 'Adversaries may schedule data exfiltration to be performed only at certain times of day or at certain intervals.', 1, 223, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1537', 'Transfer Data to Cloud Account', 'Adversaries may exfiltrate data by transferring the data to another cloud account they control.', 1, 224, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1052', 'Exfiltration Over Physical Medium', 'Adversaries may attempt to exfiltrate data via a physical medium such as a removable drive.', 1, 225, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1030', 'Data Transfer Size Limits', 'An adversary may exfiltrate data in fixed size chunks instead of whole files.', 1, 226, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0011 — Command and Control
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0011', 'Command and Control', 'The adversary is trying to communicate with compromised systems to control them.', 0, 227, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1071', 'Application Layer Protocol', 'Adversaries may communicate using OSI application layer protocols to avoid detection by blending in with existing traffic.', 1, 228, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1071.001', 'Web Protocols', 'Adversaries may communicate using application layer protocols associated with web traffic to avoid detection.', 2, 229, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1071.002', 'File Transfer Protocols', 'Adversaries may communicate using application layer protocols associated with file transfer to avoid detection.', 2, 230, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1071.003', 'Mail Protocols', 'Adversaries may communicate using application layer protocols associated with electronic mail delivery to avoid detection.', 2, 231, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1071.004', 'DNS', 'Adversaries may communicate using the Domain Name System application layer protocol to avoid detection.', 2, 232, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1105', 'Ingress Tool Transfer', 'Adversaries may transfer tools or other files from an external system into a compromised environment.', 1, 233, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1573', 'Encrypted Channel', 'Adversaries may employ a known encryption algorithm to conceal command and control traffic.', 1, 234, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1573.001', 'Symmetric Cryptography', 'Adversaries may employ a known symmetric encryption algorithm to conceal command and control traffic.', 2, 235, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1573.002', 'Asymmetric Cryptography', 'Adversaries may employ a known asymmetric encryption algorithm to conceal command and control traffic.', 2, 236, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1572', 'Protocol Tunneling', 'Adversaries may tunnel network communications to and from a victim system within a separate protocol to avoid detection.', 1, 237, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1090', 'Proxy', 'Adversaries may use a connection proxy to direct network traffic between systems or act as an intermediary for network communications.', 1, 238, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1090.001', 'Internal Proxy', 'Adversaries may use an internal proxy to direct command and control traffic between two or more systems in a compromised environment.', 2, 239, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1090.002', 'External Proxy', 'Adversaries may use an external proxy to act as an intermediary for network communications to a command and control server.', 2, 240, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1219', 'Remote Access Software', 'An adversary may use legitimate desktop support and remote access software to establish an interactive command and control channel.', 1, 241, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1132', 'Data Encoding', 'Adversaries may encode data to make the content of command and control traffic more difficult to detect.', 1, 242, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1001', 'Data Obfuscation', 'Adversaries may obfuscate command and control traffic to make it more difficult to detect.', 1, 243, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1568', 'Dynamic Resolution', 'Adversaries may dynamically establish connections to command and control infrastructure to evade common detections.', 1, 244, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1568.002', 'Domain Generation Algorithms', 'Adversaries may make use of Domain Generation Algorithms to dynamically identify a destination domain for command and control traffic.', 2, 245, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1095', 'Non-Application Layer Protocol', 'Adversaries may use an OSI non-application layer protocol for communication between host and C2 server.', 1, 246, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- TA0040 — Impact
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-311ae0000007', 'TA0040', 'Impact', 'The adversary is trying to manipulate, interrupt, or destroy your systems and data.', 0, 247, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1486', 'Data Encrypted for Impact', 'Adversaries may encrypt data on target systems or on large numbers of systems in a network to interrupt availability.', 1, 248, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1485', 'Data Destruction', 'Adversaries may destroy data and files on specific systems or in large numbers on a network to interrupt availability.', 1, 249, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1490', 'Inhibit System Recovery', 'Adversaries may delete or remove built-in data and turn off services designed to aid in the recovery of a corrupted system.', 1, 250, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1489', 'Service Stop', 'Adversaries may stop or disable services on a system to render those services unavailable to legitimate users.', 1, 251, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1498', 'Network Denial of Service', 'Adversaries may perform Network Denial of Service (DoS) attacks to degrade or block the availability of targeted resources.', 1, 252, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1498.001', 'Direct Network Flood', 'Adversaries may attempt to cause a denial of service by directly sending a high-volume of network traffic to a target.', 2, 253, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1499', 'Endpoint Denial of Service', 'Adversaries may perform Endpoint Denial of Service (DoS) attacks to degrade or block the availability of services.', 1, 254, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1499.002', 'Service Exhaustion Flood', 'Adversaries may target the different network services provided by systems to conduct a Denial of Service.', 2, 255, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1491', 'Defacement', 'Adversaries may modify visual content available internally or externally to an enterprise network.', 1, 256, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1491.001', 'Internal Defacement', 'An adversary may deface systems internal to an organization in an attempt to intimidate or mislead users.', 2, 257, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1491.002', 'External Defacement', 'An adversary may deface systems external to an organization in an attempt to deliver messaging or intimidate.', 2, 258, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1565', 'Data Manipulation', 'Adversaries may insert, delete, or manipulate data in order to influence external outcomes.', 1, 259, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1565.001', 'Stored Data Manipulation', 'Adversaries may insert, delete, or manipulate data at rest in order to influence external outcomes.', 2, 260, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1565.002', 'Transmitted Data Manipulation', 'Adversaries may alter data en route to storage or other systems in order to manipulate external outcomes.', 2, 261, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1561', 'Disk Wipe', 'Adversaries may wipe or corrupt raw disk data on specific systems or in large numbers in a network.', 1, 262, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1561.001', 'Disk Content Wipe', 'Adversaries may erase the contents of storage devices on specific systems or in large numbers in a network.', 2, 263, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1561.002', 'Disk Structure Wipe', 'Adversaries may corrupt or wipe the disk data structures on a hard drive necessary to boot a system.', 2, 264, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1531', 'Account Access Removal', 'Adversaries may interrupt availability of system and network resources by inhibiting access to accounts utilized by legitimate users.', 1, 265, 'active'),
('c0000000-0000-0000-0000-311ae0000007', 'T1657', 'Financial Theft', 'Adversaries may steal monetary resources from targets through extortion, social engineering, technical theft, or other methods.', 1, 266, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "mitre_attack_enterprise" — generated from sql/catalog-i18n/mitre_attack_enterprise.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('TA0043', NULL, 'Aufklärung', NULL, 'Der Angreifer versucht, Informationen zu sammeln, mit denen er künftige Operationen planen kann.'),
  ('T1595', NULL, 'Active Scanning', NULL, 'Angreifer können aktive Aufklärungsscans durchführen, um Informationen zu sammeln, die für die Zielauswahl genutzt werden können.'),
  ('T1595.001', NULL, 'Scanning IP Blocks', NULL, 'Angreifer können IP-Adressbereiche des Opfers scannen, um Informationen zu sammeln, die für die Zielauswahl genutzt werden können.'),
  ('T1595.002', NULL, 'Vulnerability Scanning', NULL, 'Angreifer können Opfersysteme auf Schwachstellen scannen, die für die Zielauswahl genutzt werden können.'),
  ('T1595.003', NULL, 'Wordlist Scanning', NULL, 'Angreifer können Infrastruktur wiederholt mit Brute-Force- und Crawling-Techniken abtasten.'),
  ('T1592', NULL, 'Gather Victim Host Information', NULL, 'Angreifer können Informationen über die Hosts des Opfers sammeln, die für die Zielauswahl genutzt werden können.'),
  ('T1592.001', NULL, 'Hardware', NULL, 'Angreifer können Informationen über die Hardware der Opfer-Hosts sammeln, die für die Zielauswahl genutzt werden können.'),
  ('T1592.002', NULL, 'Software', NULL, 'Angreifer können Informationen über die Software der Opfer-Hosts sammeln, die für die Zielauswahl genutzt werden können.'),
  ('T1589', NULL, 'Gather Victim Identity Information', NULL, 'Angreifer können Informationen über die Identitäten beim Opfer sammeln, die für die Zielauswahl genutzt werden können.'),
  ('T1589.001', NULL, 'Credentials', NULL, 'Angreifer können Anmeldedaten sammeln, die für die Zielauswahl genutzt werden können.'),
  ('T1589.002', NULL, 'Email Addresses', NULL, 'Angreifer können E-Mail-Adressen sammeln, die für die Zielauswahl genutzt werden können.'),
  ('T1590', NULL, 'Gather Victim Network Information', NULL, 'Angreifer können Informationen über das Netzwerk des Opfers sammeln, die für die Zielauswahl genutzt werden können.'),
  ('T1590.001', NULL, 'Domain Properties', NULL, 'Angreifer können Informationen über die Domäneneigenschaften des Opfernetzwerks sammeln.'),
  ('T1590.002', NULL, 'DNS', NULL, 'Angreifer können Informationen über das DNS des Opfers sammeln, die für die Zielauswahl genutzt werden können.'),
  ('T1591', NULL, 'Gather Victim Org Information', NULL, 'Angreifer können Informationen über die Organisation des Opfers sammeln, die für die Zielauswahl genutzt werden können.'),
  ('T1598', NULL, 'Phishing for Information', NULL, 'Angreifer können Phishing-Nachrichten versenden, um sensible Informationen zu erschleichen, die für die Zielauswahl genutzt werden können.'),
  ('T1598.001', NULL, 'Spearphishing Service', NULL, 'Angreifer können Spearphishing-Nachrichten über Dienste Dritter versenden, um sensible Informationen zu erschleichen.'),
  ('T1598.002', NULL, 'Spearphishing Attachment', NULL, 'Angreifer können Spearphishing-Nachrichten mit einem schädlichen Anhang versenden, um sensible Informationen zu erschleichen.'),
  ('T1598.003', NULL, 'Spearphishing Link', NULL, 'Angreifer können Spearphishing-Nachrichten mit einem schädlichen Link versenden, um sensible Informationen zu erschleichen.'),
  ('T1597', NULL, 'Search Closed Sources', NULL, 'Angreifer können in nicht öffentlichen Quellen nach Informationen über Opfer suchen und diese sammeln, um sie für die Zielauswahl zu nutzen.'),
  ('T1596', NULL, 'Search Open Technical Databases', NULL, 'Angreifer können frei verfügbare technische Datenbanken nach Informationen über Opfer durchsuchen.'),
  ('T1593', NULL, 'Search Open Websites/Domains', NULL, 'Angreifer können frei zugängliche Websites und Domänen nach Informationen über Opfer durchsuchen.'),
  ('TA0042', NULL, 'Ressourcenentwicklung', NULL, 'Der Angreifer versucht, Ressourcen aufzubauen, mit denen er seine Operationen unterstützen kann.'),
  ('T1583', NULL, 'Acquire Infrastructure', NULL, 'Angreifer können Infrastruktur kaufen, leasen oder mieten, die für die Zielauswahl genutzt werden kann.'),
  ('T1583.001', NULL, 'Domains', NULL, 'Angreifer können Domänen erwerben, die für die Zielauswahl genutzt werden können.'),
  ('T1583.003', NULL, 'Virtual Private Server', NULL, 'Angreifer können Virtual Private Server mieten, die für die Zielauswahl genutzt werden können.'),
  ('T1583.006', NULL, 'Web Services', NULL, 'Angreifer können sich bei Webdiensten registrieren, die für die Zielauswahl genutzt werden können.'),
  ('T1586', NULL, 'Compromise Accounts', NULL, 'Angreifer können Konten bei Diensten kompromittieren, die für die Zielauswahl genutzt werden können.'),
  ('T1586.001', NULL, 'Social Media Accounts', NULL, 'Angreifer können Social-Media-Konten kompromittieren, die für die Zielauswahl genutzt werden können.'),
  ('T1586.002', NULL, 'Email Accounts', NULL, 'Angreifer können E-Mail-Konten kompromittieren, die für die Zielauswahl genutzt werden können.'),
  ('T1584', NULL, 'Compromise Infrastructure', NULL, 'Angreifer können Infrastruktur Dritter kompromittieren, die für die Zielauswahl genutzt werden kann.'),
  ('T1587', NULL, 'Develop Capabilities', NULL, 'Angreifer können eigene Fähigkeiten entwickeln, die für die Zielauswahl genutzt werden können.'),
  ('T1587.001', NULL, 'Malware', NULL, 'Angreifer können Malware entwickeln, die für die Zielauswahl genutzt werden kann.'),
  ('T1587.002', NULL, 'Code Signing Certificates', NULL, 'Angreifer können selbstsignierte Codesignatur-Zertifikate zur Verwendung bei Angriffen erstellen.'),
  ('T1587.003', NULL, 'Digital Certificates', NULL, 'Angreifer können selbstsignierte SSL/TLS-Zertifikate zur Verwendung bei Angriffen erstellen.'),
  ('T1587.004', NULL, 'Exploits', NULL, 'Angreifer können Exploits entwickeln, die für die Zielauswahl genutzt werden können.'),
  ('T1588', NULL, 'Obtain Capabilities', NULL, 'Angreifer können Fähigkeiten kaufen und/oder stehlen, die für die Zielauswahl genutzt werden können.'),
  ('T1588.001', NULL, 'Malware', NULL, 'Angreifer können Malware kaufen, stehlen oder herunterladen, die für die Zielauswahl genutzt werden kann.'),
  ('T1588.002', NULL, 'Tool', NULL, 'Angreifer können Werkzeuge kaufen, stehlen oder herunterladen, die für die Zielauswahl genutzt werden können.'),
  ('T1588.005', NULL, 'Exploits', NULL, 'Angreifer können Exploits kaufen, stehlen oder herunterladen, die für die Zielauswahl genutzt werden können.'),
  ('T1585', NULL, 'Establish Accounts', NULL, 'Angreifer können Konten bei Diensten anlegen und pflegen, die für die Zielauswahl genutzt werden können.'),
  ('T1608', NULL, 'Stage Capabilities', NULL, 'Angreifer können Fähigkeiten hochladen, installieren oder anderweitig einrichten, die für die Zielauswahl genutzt werden können.'),
  ('T1608.001', NULL, 'Upload Malware', NULL, 'Angreifer können Malware auf Infrastruktur Dritter oder eigene Infrastruktur hochladen, um sie während des Angriffs verfügbar zu machen.'),
  ('T1608.005', NULL, 'Link Target', NULL, 'Angreifer können Ressourcen bereitstellen, auf die ein Link verweist, der während des Angriffs genutzt werden kann.'),
  ('TA0001', NULL, 'Initialer Zugriff', NULL, 'Der Angreifer versucht, in Ihr Netzwerk einzudringen.'),
  ('T1566', NULL, 'Phishing', NULL, 'Angreifer können Phishing-Nachrichten versenden, um Zugriff auf Opfersysteme zu erlangen.'),
  ('T1566.001', NULL, 'Spearphishing Attachment', NULL, 'Angreifer können Spearphishing-E-Mails mit einem schädlichen Anhang versenden, um Zugriff auf Opfersysteme zu erlangen.'),
  ('T1566.002', NULL, 'Spearphishing Link', NULL, 'Angreifer können Spearphishing-E-Mails mit einem schädlichen Link versenden, um Zugriff auf Opfersysteme zu erlangen.'),
  ('T1566.003', NULL, 'Spearphishing via Service', NULL, 'Angreifer können Spearphishing-Nachrichten über Dienste Dritter versenden, um Zugriff auf Opfersysteme zu erlangen.'),
  ('T1566.004', NULL, 'Spearphishing Voice', NULL, 'Angreifer können Sprachkommunikation nutzen, um letztlich Zugriff auf Opfersysteme zu erlangen.'),
  ('T1190', NULL, 'Exploit Public-Facing Application', NULL, 'Angreifer können versuchen, eine Schwachstelle in einem aus dem Internet erreichbaren Host oder System auszunutzen, um sich initialen Zugriff auf ein Netzwerk zu verschaffen.'),
  ('T1133', NULL, 'External Remote Services', NULL, 'Angreifer können von außen erreichbare Fernzugriffsdienste nutzen, um sich initialen Zugriff auf ein Netzwerk zu verschaffen.'),
  ('T1200', NULL, 'Hardware Additions', NULL, 'Angreifer können Computerzubehör oder Hardware einbringen, um Zugriff auf Systeme oder Netzwerke zu erlangen.'),
  ('T1078', NULL, 'Valid Accounts', NULL, 'Angreifer können Anmeldedaten bestehender Konten erlangen und missbrauchen, um sich initialen Zugriff zu verschaffen.'),
  ('T1078.001', NULL, 'Default Accounts', NULL, 'Angreifer können Anmeldedaten eines Standardkontos erlangen und missbrauchen, um sich initialen Zugriff zu verschaffen.'),
  ('T1078.002', NULL, 'Domain Accounts', NULL, 'Angreifer können Anmeldedaten eines Domänenkontos erlangen und missbrauchen, um sich initialen Zugriff zu verschaffen.'),
  ('T1078.003', NULL, 'Local Accounts', NULL, 'Angreifer können Anmeldedaten eines lokalen Kontos erlangen und missbrauchen, um sich initialen Zugriff zu verschaffen.'),
  ('T1078.004', NULL, 'Cloud Accounts', NULL, 'Angreifer können Anmeldedaten eines Cloud-Kontos erlangen und missbrauchen, um sich initialen Zugriff zu verschaffen.'),
  ('T1189', NULL, 'Drive-by Compromise', NULL, 'Angreifer können Zugriff auf ein System erlangen, wenn ein Benutzer beim normalen Surfen eine Website aufruft.'),
  ('T1199', NULL, 'Trusted Relationship', NULL, 'Angreifer können Organisationen kompromittieren oder anderweitig ausnutzen, die Zugang zu den eigentlichen Opfern haben.'),
  ('T1195', NULL, 'Supply Chain Compromise', NULL, 'Angreifer können Produkte oder Auslieferungsmechanismen manipulieren, bevor diese beim Endkunden ankommen.'),
  ('T1195.001', NULL, 'Compromise Software Dependencies and Development Tools', NULL, 'Angreifer können Softwareabhängigkeiten und Entwicklungswerkzeuge manipulieren, bevor diese beim Endkunden ankommen.'),
  ('T1195.002', NULL, 'Compromise Software Supply Chain', NULL, 'Angreifer können Anwendungssoftware manipulieren, bevor diese beim Endkunden ankommt.'),
  ('T1659', NULL, 'Content Injection', NULL, 'Angreifer können Zugriff auf Opfersysteme erlangen, indem sie schädliche Inhalte in Systeme einschleusen, auf die das Opfer zugreift.'),
  ('TA0002', NULL, 'Ausführung', NULL, 'Der Angreifer versucht, Schadcode auszuführen.'),
  ('T1059', NULL, 'Command and Scripting Interpreter', NULL, 'Angreifer können Befehls- und Skriptinterpreter missbrauchen, um Befehle, Skripte oder Binärdateien auszuführen.'),
  ('T1059.001', NULL, 'PowerShell', NULL, 'Angreifer können PowerShell-Befehle und -Skripte zur Ausführung missbrauchen.'),
  ('T1059.003', NULL, 'Windows Command Shell', NULL, 'Angreifer können die Windows-Befehlszeile zur Ausführung missbrauchen.'),
  ('T1059.004', NULL, 'Unix Shell', NULL, 'Angreifer können Unix-Shell-Befehle und -Skripte zur Ausführung missbrauchen.'),
  ('T1059.005', NULL, 'Visual Basic', NULL, 'Angreifer können Visual Basic zur Ausführung missbrauchen.'),
  ('T1059.006', NULL, 'Python', NULL, 'Angreifer können Python-Befehle und -Skripte zur Ausführung missbrauchen.'),
  ('T1059.007', NULL, 'JavaScript', NULL, 'Angreifer können JavaScript zur Ausführung missbrauchen.'),
  ('T1204', NULL, 'User Execution', NULL, 'Angreifer können auf bestimmte Handlungen eines Benutzers angewiesen sein, um Code zur Ausführung zu bringen.'),
  ('T1204.001', NULL, 'Malicious Link', NULL, 'Angreifer können darauf setzen, dass ein Benutzer auf einen schädlichen Link klickt, um Code zur Ausführung zu bringen.'),
  ('T1204.002', NULL, 'Malicious File', NULL, 'Angreifer können darauf setzen, dass ein Benutzer eine schädliche Datei öffnet, um Code zur Ausführung zu bringen.'),
  ('T1203', NULL, 'Exploitation for Client Execution', NULL, 'Angreifer können Schwachstellen in Client-Anwendungen ausnutzen, um Code auszuführen.'),
  ('T1047', NULL, 'Windows Management Instrumentation', NULL, 'Angreifer können Windows Management Instrumentation (WMI) missbrauchen, um schädliche Befehle und Payloads auszuführen.'),
  ('T1053', NULL, 'Scheduled Task/Job', NULL, 'Angreifer können Funktionen zur Aufgabenplanung missbrauchen, um Schadcode erstmalig oder wiederkehrend auszuführen.'),
  ('T1053.005', NULL, 'Scheduled Task', NULL, 'Angreifer können die Windows-Aufgabenplanung missbrauchen, um Aufgaben für eine erstmalige oder wiederkehrende Ausführung einzuplanen.'),
  ('T1053.003', NULL, 'Cron', NULL, 'Angreifer können das Dienstprogramm cron missbrauchen, um Aufgaben für eine erstmalige oder wiederkehrende Ausführung einzuplanen.'),
  ('T1569', NULL, 'System Services', NULL, 'Angreifer können Systemdienste oder Daemons missbrauchen, um Befehle oder Programme auszuführen.'),
  ('T1569.002', NULL, 'Service Execution', NULL, 'Angreifer können den Windows-Dienststeuerungs-Manager (Service Control Manager) missbrauchen, um schädliche Befehle oder Payloads auszuführen.'),
  ('T1559', NULL, 'Inter-Process Communication', NULL, 'Angreifer können Mechanismen der Interprozesskommunikation missbrauchen, um lokal Code oder Befehle auszuführen.'),
  ('T1106', NULL, 'Native API', NULL, 'Angreifer können direkt mit der nativen Programmierschnittstelle (API) des Betriebssystems interagieren, um Aktionen auszuführen.'),
  ('T1129', NULL, 'Shared Modules', NULL, 'Angreifer können schädliche Payloads ausführen, indem sie gemeinsam genutzte Module laden.'),
  ('TA0003', NULL, 'Persistenz', NULL, 'Der Angreifer versucht, seinen Zugang dauerhaft aufrechtzuerhalten.'),
  ('T1547', NULL, 'Boot or Logon Autostart Execution', NULL, 'Angreifer können Systemeinstellungen so konfigurieren, dass ein Programm beim Systemstart oder bei der Anmeldung automatisch ausgeführt wird.'),
  ('T1547.001', NULL, 'Registry Run Keys / Startup Folder', NULL, 'Angreifer können Persistenz erreichen, indem sie ein Programm in einen Autostart-Ordner aufnehmen oder über einen Run-Schlüssel in der Registry referenzieren.'),
  ('T1547.004', NULL, 'Winlogon Helper DLL', NULL, 'Angreifer können Funktionen von Winlogon missbrauchen, um bei der Anmeldung DLLs auszuführen.'),
  ('T1136', NULL, 'Create Account', NULL, 'Angreifer können ein Konto anlegen, um den Zugriff auf Opfersysteme aufrechtzuerhalten.'),
  ('T1136.001', NULL, 'Local Account', NULL, 'Angreifer können ein lokales Konto anlegen, um den Zugriff auf Opfersysteme aufrechtzuerhalten.'),
  ('T1136.002', NULL, 'Domain Account', NULL, 'Angreifer können ein Domänenkonto anlegen, um den Zugriff auf Opfersysteme aufrechtzuerhalten.'),
  ('T1136.003', NULL, 'Cloud Account', NULL, 'Angreifer können ein Cloud-Konto anlegen, um den Zugriff auf Opfersysteme aufrechtzuerhalten.'),
  ('T1543', NULL, 'Create or Modify System Process', NULL, 'Angreifer können Prozesse auf Systemebene anlegen oder verändern, um im Rahmen der Persistenz wiederholt schädliche Payloads auszuführen.'),
  ('T1543.003', NULL, 'Windows Service', NULL, 'Angreifer können Windows-Dienste anlegen oder verändern, um im Rahmen der Persistenz wiederholt schädliche Payloads auszuführen.'),
  ('T1543.002', NULL, 'Systemd Service', NULL, 'Angreifer können systemd-Dienste anlegen oder verändern, um im Rahmen der Persistenz wiederholt schädliche Payloads auszuführen.'),
  ('T1505', NULL, 'Server Software Component', NULL, 'Angreifer können legitime Erweiterungsfunktionen von Servern missbrauchen, um sich dauerhaften Zugriff zu verschaffen.'),
  ('T1505.003', NULL, 'Web Shell', NULL, 'Angreifer können Webserver mit Web Shells als Hintertür versehen, um sich dauerhaften Zugriff auf Systeme zu verschaffen.'),
  ('T1098', NULL, 'Account Manipulation', NULL, 'Angreifer können Konten manipulieren, um den Zugriff auf Opfersysteme aufrechtzuerhalten oder auszuweiten.'),
  ('T1098.001', NULL, 'Additional Cloud Credentials', NULL, 'Angreifer können einem Cloud-Konto selbst kontrollierte Anmeldedaten hinzufügen, um dauerhaften Zugriff zu behalten.'),
  ('T1546', NULL, 'Event Triggered Execution', NULL, 'Angreifer können Persistenz über Systemmechanismen herstellen, die bei bestimmten Ereignissen eine Ausführung auslösen.'),
  ('T1546.003', NULL, 'Windows Management Instrumentation Event Subscription', NULL, 'Angreifer können Persistenz über WMI-Ereignisabonnements herstellen.'),
  ('T1546.015', NULL, 'Component Object Model Hijacking', NULL, 'Angreifer können Persistenz herstellen, indem sie schädliche Inhalte ausführen, die über gekaperte COM-Referenzen ausgelöst werden.'),
  ('T1574', NULL, 'Hijack Execution Flow', NULL, 'Angreifer können eigene schädliche Payloads ausführen, indem sie die Art und Weise kapern, wie Betriebssysteme Programme starten.'),
  ('T1574.001', NULL, 'DLL Search Order Hijacking', NULL, 'Angreifer können eigene schädliche Payloads ausführen, indem sie die Suchreihenfolge kapern, nach der DLLs geladen werden.'),
  ('T1574.002', NULL, 'DLL Side-Loading', NULL, 'Angreifer können eigene schädliche Payloads ausführen, indem sie DLLs per Side-Loading einschleusen.'),
  ('T1556', NULL, 'Modify Authentication Process', NULL, 'Angreifer können Authentifizierungsmechanismen und -prozesse verändern, um an Anmeldedaten von Benutzern zu gelangen oder sich anderweitig unberechtigten Zugriff zu verschaffen.'),
  ('TA0004', NULL, 'Rechteausweitung', NULL, 'Der Angreifer versucht, höhere Berechtigungen zu erlangen.'),
  ('T1068', NULL, 'Exploitation for Privilege Escalation', NULL, 'Angreifer können Schwachstellen in Software ausnutzen, um ihre Berechtigungen auszuweiten.'),
  ('T1548', NULL, 'Abuse Elevation Control Mechanism', NULL, 'Angreifer können Mechanismen zur Steuerung erhöhter Berechtigungen umgehen, um höhere Rechte zu erlangen.'),
  ('T1548.002', NULL, 'Bypass User Account Control', NULL, 'Angreifer können Mechanismen der Benutzerkontensteuerung (UAC) umgehen, um die Berechtigungen von Prozessen auf dem System zu erhöhen.'),
  ('T1548.001', NULL, 'Setuid and Setgid', NULL, 'Angreifer können Konfigurationen missbrauchen, bei denen für eine Anwendung das setuid- oder setgid-Bit gesetzt ist.'),
  ('T1548.003', NULL, 'Sudo and Sudo Caching', NULL, 'Angreifer können das sudo-Caching ausnutzen und/oder die sudoers-Datei verwenden, um ihre Berechtigungen auszuweiten.'),
  ('T1134', NULL, 'Access Token Manipulation', NULL, 'Angreifer können Zugriffstoken verändern, um in einem anderen Benutzer- oder System-Sicherheitskontext zu agieren.'),
  ('T1134.001', NULL, 'Token Impersonation/Theft', NULL, 'Angreifer können das bestehende Token eines anderen Benutzers duplizieren und sich damit als dieser ausgeben, um ihre Berechtigungen auszuweiten.'),
  ('T1055', NULL, 'Process Injection', NULL, 'Angreifer können Code in Prozesse einschleusen, um prozessbasierte Abwehrmaßnahmen zu umgehen und gegebenenfalls ihre Berechtigungen auszuweiten.'),
  ('T1055.001', NULL, 'Dynamic-link Library Injection', NULL, 'Angreifer können Dynamic-link Libraries (DLLs) in Prozesse einschleusen, um prozessbasierte Abwehrmaßnahmen zu umgehen.'),
  ('T1055.012', NULL, 'Process Hollowing', NULL, 'Angreifer können Schadcode in angehaltene und ausgehöhlte Prozesse einschleusen, um prozessbasierte Abwehrmaßnahmen zu umgehen.'),
  ('T1484', NULL, 'Domain or Tenant Policy Modification', NULL, 'Angreifer können die Konfigurationseinstellungen einer Domäne oder eines Identitäts-Tenants verändern, um Abwehrmaßnahmen zu umgehen und ihre Berechtigungen auszuweiten.'),
  ('T1484.001', NULL, 'Group Policy Modification', NULL, 'Angreifer können Gruppenrichtlinienobjekte verändern, um die vorgesehene benutzerbestimmte Zugriffssteuerung einer Domäne zu unterlaufen.'),
  ('TA0005', NULL, 'Umgehung von Abwehrmaßnahmen', NULL, 'Der Angreifer versucht, einer Entdeckung zu entgehen.'),
  ('T1027', NULL, 'Obfuscated Files or Information', NULL, 'Angreifer können versuchen, eine ausführbare Datei oder sonstige Datei schwer auffindbar oder analysierbar zu machen, indem sie deren Inhalt verschlüsseln, kodieren oder anderweitig verschleiern.'),
  ('T1027.001', NULL, 'Binary Padding', NULL, 'Angreifer können Binary Padding einsetzen, um Datenmüll hinzuzufügen und die Darstellung von Malware auf dem Datenträger zu verändern.'),
  ('T1027.010', NULL, 'Command Obfuscation', NULL, 'Angreifer können Inhalte bei der Befehlsausführung verschleiern, um die Erkennung zu erschweren.'),
  ('T1070', NULL, 'Indicator Removal', NULL, 'Angreifer können auf Systemen erzeugte Artefakte löschen oder verändern, um Spuren ihrer Anwesenheit zu beseitigen.'),
  ('T1070.001', NULL, 'Clear Windows Event Logs', NULL, 'Angreifer können Windows-Ereignisprotokolle löschen, um die Aktivitäten eines Eindringens zu verbergen.'),
  ('T1070.004', NULL, 'File Deletion', NULL, 'Angreifer können Dateien löschen, die bei ihren Angriffsaktivitäten zurückgeblieben sind.'),
  ('T1070.006', NULL, 'Timestomp', NULL, 'Angreifer können Zeitstempel von Dateien verändern, um neue Dateien oder Änderungen an bestehenden Dateien zu verbergen.'),
  ('T1036', NULL, 'Masquerading', NULL, 'Angreifer können versuchen, Merkmale ihrer Artefakte so zu manipulieren, dass diese für Benutzer legitim oder harmlos erscheinen.'),
  ('T1036.005', NULL, 'Match Legitimate Name or Location', NULL, 'Angreifer können beim Benennen oder Ablegen von Dateien oder Ressourcen den Namen oder Speicherort legitimer Dateien oder Ressourcen nachahmen oder annähern.'),
  ('T1036.007', NULL, 'Double File Extension', NULL, 'Angreifer können eine doppelte Dateiendung im Dateinamen missbrauchen, um den tatsächlichen Dateityp zu verschleiern.'),
  ('T1562', NULL, 'Impair Defenses', NULL, 'Angreifer können Komponenten der Opferumgebung böswillig verändern, um Abwehrmechanismen zu behindern oder zu deaktivieren.'),
  ('T1562.001', NULL, 'Disable or Modify Tools', NULL, 'Angreifer können Sicherheitswerkzeuge verändern und/oder deaktivieren, um eine mögliche Erkennung ihrer Malware und Aktivitäten zu vermeiden.'),
  ('T1562.002', NULL, 'Disable Windows Event Logging', NULL, 'Angreifer können die Windows-Ereignisprotokollierung deaktivieren, um die für Erkennung und Prüfungen verfügbaren Daten einzuschränken.'),
  ('T1562.004', NULL, 'Disable or Modify System Firewall', NULL, 'Angreifer können System-Firewalls deaktivieren oder verändern, um Kontrollen zu umgehen, die die Netzwerknutzung einschränken.'),
  ('T1140', NULL, 'Deobfuscate/Decode Files or Information', NULL, 'Angreifer können verschleierte Dateien oder Informationen verwenden, um Artefakte eines Eindringens vor der Analyse zu verbergen, und diese bei Bedarf wieder entschlüsseln oder dekodieren.'),
  ('T1218', NULL, 'System Binary Proxy Execution', NULL, 'Angreifer können prozess- und/oder signaturbasierte Abwehrmaßnahmen umgehen, indem sie Schadinhalte stellvertretend über signierte Binärdateien ausführen.'),
  ('T1218.011', NULL, 'Rundll32', NULL, 'Angreifer können rundll32.exe missbrauchen, um Schadcode stellvertretend ausführen zu lassen.'),
  ('T1218.005', NULL, 'Mshta', NULL, 'Angreifer können mshta.exe missbrauchen, um schädliche .hta-Dateien sowie JavaScript oder VBScript stellvertretend ausführen zu lassen.'),
  ('T1112', NULL, 'Modify Registry', NULL, 'Angreifer können mit der Windows-Registry interagieren, um Konfigurationsinformationen in Registry-Schlüsseln zu verbergen.'),
  ('T1497', NULL, 'Virtualization/Sandbox Evasion', NULL, 'Angreifer können verschiedene Methoden einsetzen, um Virtualisierungs- und Analyseumgebungen zu erkennen und zu umgehen.'),
  ('T1620', NULL, 'Reflective Code Loading', NULL, 'Angreifer können Code reflektiv in einen Prozess laden, um die Ausführung schädlicher Payloads zu verschleiern.'),
  ('TA0006', NULL, 'Zugriff auf Anmeldedaten', NULL, 'Der Angreifer versucht, Kontonamen und Passwörter zu stehlen.'),
  ('T1003', NULL, 'OS Credential Dumping', NULL, 'Angreifer können versuchen, Anmeldedaten per Credential Dumping auszulesen, um Kontoanmeldungen und Anmeldematerial zu erlangen.'),
  ('T1003.001', NULL, 'LSASS Memory', NULL, 'Angreifer können versuchen, auf Anmeldematerial zuzugreifen, das im Prozessspeicher von LSASS abgelegt ist.'),
  ('T1003.002', NULL, 'Security Account Manager', NULL, 'Angreifer können versuchen, Anmeldematerial aus der Datenbank des Security Account Manager (SAM) zu extrahieren.'),
  ('T1003.003', NULL, 'NTDS', NULL, 'Angreifer können versuchen, auf die Active-Directory-Domänendatenbank (NTDS.dit) zuzugreifen oder eine Kopie davon zu erstellen.'),
  ('T1003.006', NULL, 'DCSync', NULL, 'Angreifer können versuchen, durch Missbrauch einer API von Windows-Domänencontrollern auf Anmeldedaten und andere sensible Informationen zuzugreifen.'),
  ('T1110', NULL, 'Brute Force', NULL, 'Angreifer können Brute-Force-Techniken einsetzen, um Zugriff auf Konten zu erlangen, wenn Passwörter unbekannt sind oder Passwort-Hashes erbeutet wurden.'),
  ('T1110.001', NULL, 'Password Guessing', NULL, 'Angreifer können Passwörter erraten, um Zugriff auf Konten zu versuchen.'),
  ('T1110.002', NULL, 'Password Cracking', NULL, 'Angreifer können Passwort-Cracking einsetzen, um aus erbeuteten Hashes verwendbare Anmeldedaten wiederherzustellen.'),
  ('T1110.003', NULL, 'Password Spraying', NULL, 'Angreifer können ein einzelnes oder wenige häufig verwendete Passwörter gegen viele verschiedene Konten einsetzen.'),
  ('T1110.004', NULL, 'Credential Stuffing', NULL, 'Angreifer können Anmeldedaten aus Datenlecks fremder Konten verwenden, um sich Zugriff zu verschaffen.'),
  ('T1555', NULL, 'Credentials from Password Stores', NULL, 'Angreifer können gängige Speicherorte für Passwörter durchsuchen, um an Anmeldedaten von Benutzern zu gelangen.'),
  ('T1555.003', NULL, 'Credentials from Web Browsers', NULL, 'Angreifer können Anmeldedaten aus Webbrowsern erlangen, indem sie browserspezifische Dateien des Zielbrowsers auslesen.'),
  ('T1056', NULL, 'Input Capture', NULL, 'Angreifer können Methoden zum Abgreifen von Benutzereingaben einsetzen, um Anmeldedaten zu erlangen oder Informationen zu sammeln.'),
  ('T1056.001', NULL, 'Keylogging', NULL, 'Angreifer können Tastatureingaben von Benutzern aufzeichnen, um Anmeldedaten bei der Eingabe abzufangen.'),
  ('T1557', NULL, 'Adversary-in-the-Middle', NULL, 'Angreifer können versuchen, sich zwischen zwei oder mehr vernetzten Geräten zu positionieren, um nachfolgende Aktivitäten zu ermöglichen.'),
  ('T1557.001', NULL, 'LLMNR/NBT-NS Poisoning and SMB Relay', NULL, 'Angreifer können eine maßgebliche Quelle für die Namensauflösung vortäuschen, um die Kommunikation mit einem von ihnen kontrollierten System zu erzwingen.'),
  ('T1558', NULL, 'Steal or Forge Kerberos Tickets', NULL, 'Angreifer können versuchen, die Kerberos-Authentifizierung zu unterlaufen, indem sie Kerberos-Tickets stehlen oder fälschen.'),
  ('T1558.003', NULL, 'Kerberoasting', NULL, 'Angreifer können ein gültiges Kerberos-Ticket-Granting-Ticket missbrauchen oder Netzwerkverkehr mitschneiden, um Ticket-Granting-Service-Tickets zu erlangen.'),
  ('T1539', NULL, 'Steal Web Session Cookie', NULL, 'Angreifer können Sitzungscookies von Webanwendungen oder -diensten stehlen und damit Zugriff auf Webanwendungen oder Internetdienste erlangen.'),
  ('T1552', NULL, 'Unsecured Credentials', NULL, 'Angreifer können kompromittierte Systeme nach unsicher gespeicherten Anmeldedaten durchsuchen und diese an sich bringen.'),
  ('T1552.001', NULL, 'Credentials In Files', NULL, 'Angreifer können lokale Dateisysteme und entfernte Dateifreigaben nach Dateien mit unsicher gespeicherten Anmeldedaten durchsuchen.'),
  ('TA0007', NULL, 'Erkundung', NULL, 'Der Angreifer versucht, sich einen Überblick über Ihre Umgebung zu verschaffen.'),
  ('T1087', NULL, 'Account Discovery', NULL, 'Angreifer können versuchen, eine Liste gültiger Konten, Benutzernamen oder E-Mail-Adressen auf einem System oder in einer kompromittierten Umgebung zu erhalten.'),
  ('T1087.001', NULL, 'Local Account', NULL, 'Angreifer können versuchen, eine Liste der lokalen Systemkonten zu erhalten.'),
  ('T1087.002', NULL, 'Domain Account', NULL, 'Angreifer können versuchen, eine Liste der Domänenkonten zu erhalten.'),
  ('T1082', NULL, 'System Information Discovery', NULL, 'Angreifer können versuchen, detaillierte Informationen über Betriebssystem und Hardware zu erhalten.'),
  ('T1083', NULL, 'File and Directory Discovery', NULL, 'Angreifer können Dateien und Verzeichnisse auflisten oder gezielt an bestimmten Orten eines Hosts oder einer Netzwerkfreigabe suchen.'),
  ('T1057', NULL, 'Process Discovery', NULL, 'Angreifer können versuchen, Informationen über die auf einem System laufenden Prozesse zu erhalten.'),
  ('T1049', NULL, 'System Network Connections Discovery', NULL, 'Angreifer können versuchen, eine Liste der Netzwerkverbindungen zum oder vom kompromittierten System zu erhalten.'),
  ('T1016', NULL, 'System Network Configuration Discovery', NULL, 'Angreifer können nach Details zur Netzwerkkonfiguration und zu den Netzwerkeinstellungen der Systeme suchen, auf die sie Zugriff haben.'),
  ('T1018', NULL, 'Remote System Discovery', NULL, 'Angreifer können versuchen, eine Liste anderer Systeme anhand von IP-Adresse, Hostname oder einer anderen logischen Kennung zu erhalten.'),
  ('T1069', NULL, 'Permission Groups Discovery', NULL, 'Angreifer können versuchen, Gruppen- und Berechtigungseinstellungen zu ermitteln.'),
  ('T1069.001', NULL, 'Local Groups', NULL, 'Angreifer können versuchen, lokale Systemgruppen und Berechtigungseinstellungen zu ermitteln.'),
  ('T1069.002', NULL, 'Domain Groups', NULL, 'Angreifer können versuchen, Gruppen und Berechtigungseinstellungen auf Domänenebene zu ermitteln.'),
  ('T1012', NULL, 'Query Registry', NULL, 'Angreifer können mit der Windows-Registry interagieren, um Informationen über das System, die Konfiguration und installierte Software zu sammeln.'),
  ('T1518', NULL, 'Software Discovery', NULL, 'Angreifer können versuchen, eine Liste der auf einem System installierten Software und Softwareversionen zu erhalten.'),
  ('T1518.001', NULL, 'Security Software Discovery', NULL, 'Angreifer können versuchen, eine Liste der auf einem System installierten Sicherheitssoftware, Konfigurationen, Abwehrwerkzeuge und Sensoren zu erhalten.'),
  ('T1033', NULL, 'System Owner/User Discovery', NULL, 'Angreifer können versuchen, den Hauptbenutzer, den aktuell angemeldeten Benutzer oder die Benutzer, die ein System üblicherweise nutzen, zu ermitteln oder festzustellen, ob ein Benutzer das System gerade aktiv verwendet.'),
  ('T1007', NULL, 'System Service Discovery', NULL, 'Angreifer können versuchen, Informationen über registrierte lokale Systemdienste zu sammeln.'),
  ('TA0008', NULL, 'Laterale Bewegung', NULL, 'Der Angreifer versucht, sich durch Ihre Umgebung zu bewegen.'),
  ('T1021', NULL, 'Remote Services', NULL, 'Angreifer können gültige Konten verwenden, um sich bei einem Dienst anzumelden, der speziell für die Annahme von Fernverbindungen vorgesehen ist.'),
  ('T1021.001', NULL, 'Remote Desktop Protocol', NULL, 'Angreifer können gültige Konten verwenden, um sich über das Remote Desktop Protocol an einem Computer anzumelden.'),
  ('T1021.002', NULL, 'SMB/Windows Admin Shares', NULL, 'Angreifer können gültige Konten verwenden, um über Server Message Block (SMB) auf eine entfernte Netzwerkfreigabe zuzugreifen.'),
  ('T1021.003', NULL, 'Distributed Component Object Model', NULL, 'Angreifer können gültige Konten verwenden, um unter Ausnutzung von DCOM mit entfernten Rechnern zu interagieren.'),
  ('T1021.004', NULL, 'SSH', NULL, 'Angreifer können gültige Konten verwenden, um sich über Secure Shell (SSH) an entfernten Rechnern anzumelden.'),
  ('T1021.006', NULL, 'Windows Remote Management', NULL, 'Angreifer können gültige Konten verwenden, um über Windows Remote Management mit entfernten Systemen zu interagieren.'),
  ('T1570', NULL, 'Lateral Tool Transfer', NULL, 'Angreifer können Werkzeuge oder andere Dateien zwischen Systemen innerhalb einer kompromittierten Umgebung übertragen.'),
  ('T1563', NULL, 'Remote Service Session Hijacking', NULL, 'Angreifer können bestehende Sitzungen mit Fernzugriffsdiensten übernehmen, um sich lateral in einer Umgebung zu bewegen.'),
  ('T1563.001', NULL, 'SSH Hijacking', NULL, 'Angreifer können die SSH-Sitzung eines legitimen Benutzers übernehmen, um sich lateral in einer Umgebung zu bewegen.'),
  ('T1563.002', NULL, 'RDP Hijacking', NULL, 'Angreifer können die RDP-Sitzung eines legitimen Benutzers übernehmen, um sich lateral in einer Umgebung zu bewegen.'),
  ('T1550', NULL, 'Use Alternate Authentication Material', NULL, 'Angreifer können alternatives Authentifizierungsmaterial wie Passwort-Hashes, Kerberos-Tickets und Zugriffstoken von Anwendungen verwenden.'),
  ('T1550.002', NULL, 'Pass the Hash', NULL, 'Angreifer können sich mit dem gestohlenen Hash eines Benutzerpassworts bei einem entfernten Dienst authentifizieren.'),
  ('T1550.003', NULL, 'Pass the Ticket', NULL, 'Angreifer können sich mit einem gestohlenen Kerberos-Ticket authentifizieren.'),
  ('T1210', NULL, 'Exploitation of Remote Services', NULL, 'Angreifer können entfernte Dienste ausnutzen, um sich unberechtigten Zugriff auf interne Systeme zu verschaffen.'),
  ('T1534', NULL, 'Internal Spearphishing', NULL, 'Angreifer können internes Spearphishing einsetzen, um an weitere Informationen zu gelangen oder andere Benutzer derselben Organisation auszunutzen.'),
  ('TA0009', NULL, 'Sammlung', NULL, 'Der Angreifer versucht, Daten zu sammeln, die für sein Ziel von Interesse sind.'),
  ('T1560', NULL, 'Archive Collected Data', NULL, 'Angreifer können gesammelte Daten vor dem Datenabfluss komprimieren und/oder verschlüsseln.'),
  ('T1560.001', NULL, 'Archive via Utility', NULL, 'Angreifer können Dienstprogramme verwenden, um gesammelte Daten vor dem Datenabfluss zu komprimieren und/oder zu verschlüsseln.'),
  ('T1005', NULL, 'Data from Local System', NULL, 'Angreifer können lokale Systemquellen wie Dateisysteme und Konfigurationsdateien nach interessanten Dateien durchsuchen.'),
  ('T1039', NULL, 'Data from Network Shared Drive', NULL, 'Angreifer können Netzwerkfreigaben auf kompromittierten Computern nach interessanten Dateien durchsuchen.'),
  ('T1025', NULL, 'Data from Removable Media', NULL, 'Angreifer können an kompromittierten Computern angeschlossene Wechseldatenträger nach interessanten Dateien durchsuchen.'),
  ('T1074', NULL, 'Data Staged', NULL, 'Angreifer können gesammelte Daten vor dem Datenabfluss an einem zentralen Ort oder in einem zentralen Verzeichnis zwischenlagern.'),
  ('T1074.001', NULL, 'Local Data Staging', NULL, 'Angreifer können gesammelte Daten vor dem Datenabfluss an einem zentralen Ort oder in einem zentralen Verzeichnis auf dem lokalen System zwischenlagern.'),
  ('T1074.002', NULL, 'Remote Data Staging', NULL, 'Angreifer können von mehreren Systemen gesammelte Daten vor dem Datenabfluss an einem zentralen Ort oder in einem zentralen Verzeichnis auf einem System zwischenlagern.'),
  ('T1114', NULL, 'Email Collection', NULL, 'Angreifer können es auf die E-Mails von Benutzern abgesehen haben, um sensible Informationen zu sammeln.'),
  ('T1114.001', NULL, 'Local Email Collection', NULL, 'Angreifer können es auf die E-Mails von Benutzern auf lokalen Systemen abgesehen haben, um sensible Informationen zu sammeln.'),
  ('T1114.002', NULL, 'Remote Email Collection', NULL, 'Angreifer können einen Exchange-Server, Office 365 oder Google Workspace ins Visier nehmen, um sensible Informationen zu sammeln.'),
  ('T1113', NULL, 'Screen Capture', NULL, 'Angreifer können versuchen, Bildschirmaufnahmen des Desktops anzufertigen, um Informationen zu sammeln.'),
  ('T1119', NULL, 'Automated Collection', NULL, 'Sobald Angreifer in einem System oder Netzwerk Fuß gefasst haben, können sie automatisierte Techniken zum Sammeln interner Daten einsetzen.'),
  ('T1185', NULL, 'Browser Session Hijacking', NULL, 'Angreifer können Sicherheitslücken und eingebaute Funktionen von Browsersoftware ausnutzen, um Inhalte zu verändern oder das Benutzerverhalten zu beeinflussen.'),
  ('T1530', NULL, 'Data from Cloud Storage', NULL, 'Angreifer können auf Daten in unzureichend gesichertem Cloud-Speicher zugreifen.'),
  ('TA0010', NULL, 'Datenabfluss (Exfiltration)', NULL, 'Der Angreifer versucht, Daten zu stehlen.'),
  ('T1041', NULL, 'Exfiltration Over C2 Channel', NULL, 'Angreifer können Daten stehlen, indem sie diese über einen bestehenden Command-and-Control-Kanal ausleiten.'),
  ('T1048', NULL, 'Exfiltration Over Alternative Protocol', NULL, 'Angreifer können Daten stehlen, indem sie diese über ein anderes Protokoll als den bestehenden Command-and-Control-Kanal ausleiten.'),
  ('T1048.001', NULL, 'Exfiltration Over Symmetric Encrypted Non-C2 Protocol', NULL, 'Angreifer können Daten stehlen, indem sie diese über ein symmetrisch verschlüsseltes Protokoll außerhalb des C2-Kanals ausleiten.'),
  ('T1048.002', NULL, 'Exfiltration Over Asymmetric Encrypted Non-C2 Protocol', NULL, 'Angreifer können Daten stehlen, indem sie diese über ein asymmetrisch verschlüsseltes Protokoll außerhalb des C2-Kanals ausleiten.'),
  ('T1567', NULL, 'Exfiltration Over Web Service', NULL, 'Angreifer können einen bestehenden, legitimen externen Webdienst nutzen, um Daten auszuleiten.'),
  ('T1567.002', NULL, 'Exfiltration to Cloud Storage', NULL, 'Angreifer können Daten in einen Cloud-Speicherdienst ausleiten statt über ihren primären Command-and-Control-Kanal.'),
  ('T1029', NULL, 'Scheduled Transfer', NULL, 'Angreifer können den Datenabfluss so planen, dass er nur zu bestimmten Tageszeiten oder in bestimmten Intervallen erfolgt.'),
  ('T1537', NULL, 'Transfer Data to Cloud Account', NULL, 'Angreifer können Daten ausleiten, indem sie diese auf ein anderes, von ihnen kontrolliertes Cloud-Konto übertragen.'),
  ('T1052', NULL, 'Exfiltration Over Physical Medium', NULL, 'Angreifer können versuchen, Daten über ein physisches Medium wie einen Wechseldatenträger auszuleiten.'),
  ('T1030', NULL, 'Data Transfer Size Limits', NULL, 'Angreifer können Daten in Blöcken fester Größe statt als vollständige Dateien ausleiten.'),
  ('TA0011', NULL, 'Befehls- und Kontrollkommunikation (Command and Control)', NULL, 'Der Angreifer versucht, mit kompromittierten Systemen zu kommunizieren, um diese zu steuern.'),
  ('T1071', NULL, 'Application Layer Protocol', NULL, 'Angreifer können über Protokolle der OSI-Anwendungsschicht kommunizieren, um durch Vermischung mit dem vorhandenen Datenverkehr einer Erkennung zu entgehen.'),
  ('T1071.001', NULL, 'Web Protocols', NULL, 'Angreifer können über Anwendungsprotokolle des Webverkehrs kommunizieren, um einer Erkennung zu entgehen.'),
  ('T1071.002', NULL, 'File Transfer Protocols', NULL, 'Angreifer können über Anwendungsprotokolle für die Dateiübertragung kommunizieren, um einer Erkennung zu entgehen.'),
  ('T1071.003', NULL, 'Mail Protocols', NULL, 'Angreifer können über Anwendungsprotokolle für die E-Mail-Zustellung kommunizieren, um einer Erkennung zu entgehen.'),
  ('T1071.004', NULL, 'DNS', NULL, 'Angreifer können über das Anwendungsprotokoll Domain Name System (DNS) kommunizieren, um einer Erkennung zu entgehen.'),
  ('T1105', NULL, 'Ingress Tool Transfer', NULL, 'Angreifer können Werkzeuge oder andere Dateien von einem externen System in eine kompromittierte Umgebung übertragen.'),
  ('T1573', NULL, 'Encrypted Channel', NULL, 'Angreifer können einen bekannten Verschlüsselungsalgorithmus einsetzen, um Command-and-Control-Datenverkehr zu verschleiern.'),
  ('T1573.001', NULL, 'Symmetric Cryptography', NULL, 'Angreifer können einen bekannten symmetrischen Verschlüsselungsalgorithmus einsetzen, um Command-and-Control-Datenverkehr zu verschleiern.'),
  ('T1573.002', NULL, 'Asymmetric Cryptography', NULL, 'Angreifer können einen bekannten asymmetrischen Verschlüsselungsalgorithmus einsetzen, um Command-and-Control-Datenverkehr zu verschleiern.'),
  ('T1572', NULL, 'Protocol Tunneling', NULL, 'Angreifer können Netzwerkkommunikation zum und vom Opfersystem in einem separaten Protokoll tunneln, um einer Erkennung zu entgehen.'),
  ('T1090', NULL, 'Proxy', NULL, 'Angreifer können einen Verbindungs-Proxy verwenden, um Netzwerkverkehr zwischen Systemen umzuleiten oder als Vermittler für die Netzwerkkommunikation zu dienen.'),
  ('T1090.001', NULL, 'Internal Proxy', NULL, 'Angreifer können einen internen Proxy verwenden, um Command-and-Control-Datenverkehr zwischen zwei oder mehr Systemen in einer kompromittierten Umgebung umzuleiten.'),
  ('T1090.002', NULL, 'External Proxy', NULL, 'Angreifer können einen externen Proxy als Vermittler für die Netzwerkkommunikation mit einem Command-and-Control-Server verwenden.'),
  ('T1219', NULL, 'Remote Access Software', NULL, 'Angreifer können legitime Desktop-Support- und Fernzugriffssoftware nutzen, um einen interaktiven Command-and-Control-Kanal aufzubauen.'),
  ('T1132', NULL, 'Data Encoding', NULL, 'Angreifer können Daten kodieren, um den Inhalt von Command-and-Control-Datenverkehr schwerer erkennbar zu machen.'),
  ('T1001', NULL, 'Data Obfuscation', NULL, 'Angreifer können Command-and-Control-Datenverkehr verschleiern, um seine Erkennung zu erschweren.'),
  ('T1568', NULL, 'Dynamic Resolution', NULL, 'Angreifer können Verbindungen zur Command-and-Control-Infrastruktur dynamisch aufbauen, um gängige Erkennungsmethoden zu umgehen.'),
  ('T1568.002', NULL, 'Domain Generation Algorithms', NULL, 'Angreifer können Domain Generation Algorithms (DGA) nutzen, um eine Zieldomäne für Command-and-Control-Datenverkehr dynamisch zu bestimmen.'),
  ('T1095', NULL, 'Non-Application Layer Protocol', NULL, 'Angreifer können für die Kommunikation zwischen Host und C2-Server ein Protokoll unterhalb der OSI-Anwendungsschicht verwenden.'),
  ('TA0040', NULL, 'Auswirkung', NULL, 'Der Angreifer versucht, Ihre Systeme und Daten zu manipulieren, zu stören oder zu zerstören.'),
  ('T1486', NULL, 'Data Encrypted for Impact', NULL, 'Angreifer können Daten auf Zielsystemen oder auf einer großen Zahl von Systemen in einem Netzwerk verschlüsseln, um die Verfügbarkeit zu beeinträchtigen.'),
  ('T1485', NULL, 'Data Destruction', NULL, 'Angreifer können Daten und Dateien auf bestimmten Systemen oder in großem Umfang in einem Netzwerk zerstören, um die Verfügbarkeit zu beeinträchtigen.'),
  ('T1490', NULL, 'Inhibit System Recovery', NULL, 'Angreifer können integrierte Daten löschen oder entfernen und Dienste deaktivieren, die zur Wiederherstellung eines beschädigten Systems dienen.'),
  ('T1489', NULL, 'Service Stop', NULL, 'Angreifer können Dienste auf einem System stoppen oder deaktivieren, sodass sie für legitime Benutzer nicht mehr verfügbar sind.'),
  ('T1498', NULL, 'Network Denial of Service', NULL, 'Angreifer können Netzwerk-Denial-of-Service-Angriffe (DoS) durchführen, um die Verfügbarkeit der angegriffenen Ressourcen zu verschlechtern oder zu blockieren.'),
  ('T1498.001', NULL, 'Direct Network Flood', NULL, 'Angreifer können versuchen, einen Denial of Service herbeizuführen, indem sie direkt ein hohes Volumen an Netzwerkverkehr an ein Ziel senden.'),
  ('T1499', NULL, 'Endpoint Denial of Service', NULL, 'Angreifer können Endpoint-Denial-of-Service-Angriffe (DoS) durchführen, um die Verfügbarkeit von Diensten zu verschlechtern oder zu blockieren.'),
  ('T1499.002', NULL, 'Service Exhaustion Flood', NULL, 'Angreifer können die verschiedenen von Systemen bereitgestellten Netzwerkdienste angreifen, um einen Denial of Service herbeizuführen.'),
  ('T1491', NULL, 'Defacement', NULL, 'Angreifer können visuelle Inhalte verändern, die innerhalb oder außerhalb eines Unternehmensnetzwerks zugänglich sind.'),
  ('T1491.001', NULL, 'Internal Defacement', NULL, 'Angreifer können interne Systeme einer Organisation verunstalten, um Benutzer einzuschüchtern oder in die Irre zu führen.'),
  ('T1491.002', NULL, 'External Defacement', NULL, 'Angreifer können extern erreichbare Systeme einer Organisation verunstalten, um Botschaften zu verbreiten oder einzuschüchtern.'),
  ('T1565', NULL, 'Data Manipulation', NULL, 'Angreifer können Daten einfügen, löschen oder manipulieren, um externe Ergebnisse zu beeinflussen.'),
  ('T1565.001', NULL, 'Stored Data Manipulation', NULL, 'Angreifer können gespeicherte Daten einfügen, löschen oder manipulieren, um externe Ergebnisse zu beeinflussen.'),
  ('T1565.002', NULL, 'Transmitted Data Manipulation', NULL, 'Angreifer können Daten auf dem Weg zum Speicher oder zu anderen Systemen verändern, um externe Ergebnisse zu manipulieren.'),
  ('T1561', NULL, 'Disk Wipe', NULL, 'Angreifer können Rohdaten von Datenträgern auf bestimmten Systemen oder in großem Umfang in einem Netzwerk löschen oder beschädigen.'),
  ('T1561.001', NULL, 'Disk Content Wipe', NULL, 'Angreifer können die Inhalte von Speichergeräten auf bestimmten Systemen oder in großem Umfang in einem Netzwerk löschen.'),
  ('T1561.002', NULL, 'Disk Structure Wipe', NULL, 'Angreifer können die für den Systemstart erforderlichen Datenstrukturen auf einer Festplatte beschädigen oder löschen.'),
  ('T1531', NULL, 'Account Access Removal', NULL, 'Angreifer können die Verfügbarkeit von System- und Netzwerkressourcen beeinträchtigen, indem sie den Zugriff auf Konten legitimer Benutzer verhindern.'),
  ('T1657', NULL, 'Financial Theft', NULL, 'Angreifer können durch Erpressung, Social Engineering, technischen Diebstahl oder andere Methoden finanzielle Mittel von ihren Zielen stehlen.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'mitre_attack_enterprise'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
