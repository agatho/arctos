-- ============================================================================
-- ARCTOS Seed: IEC 62443 — Industrial Communication Networks Security
-- Source: IEC/ISA 62443 series (multiple parts)
--
-- Includes the 7 Foundational Requirements (FR1–FR7) and the most-cited
-- System Requirements (SR) from 62443-3-3 plus selected component
-- requirements (CR) from 62443-4-2.
--
-- Target modules: isms, ics (any tenant operating OT/ICS — KRITIS, NIS2 OES)
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-624430000001',
  'IEC 62443 OT/ICS Security',
  'IEC/ISA 62443 series for industrial automation and control system security. Includes 7 foundational requirements and the most-cited system and component requirements.',
  'control', 'platform', 'iec_62443', '2018+', 'en', true, '{isms,ics,bcms}'
) ON CONFLICT (id) DO NOTHING;

-- >>> [OP-527] German name of catalog "iec_62443" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('iec_62443', 'IEC 62443 OT-/ICS-Sicherheit', 'Normenreihe IEC/ISA 62443 zur Sicherheit industrieller Automatisierungs- und Steuerungssysteme. Enthält die 7 grundlegenden Anforderungen sowie die meistzitierten System- und Komponentenanforderungen.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
-- ── 7 Foundational Requirements (FR) ───────────────────────────────────────
('c0000000-0000-0000-0000-624430000001', 'FR1', 'Identification and Authentication Control (IAC)', 'Foundational area covering how people, software processes and devices prove who they are before the control system lets them in.', 0, 100, 'active'),
('c0000000-0000-0000-0000-624430000001', 'FR2', 'Use Control (UC)', 'Foundational area ensuring that, once identified, each user or process can only carry out the actions its granted privileges allow.', 0, 200, 'active'),
('c0000000-0000-0000-0000-624430000001', 'FR3', 'System Integrity (SI)', 'Foundational area aimed at keeping the automation and control system free from unauthorised tampering with its software, data and communications.', 0, 300, 'active'),
('c0000000-0000-0000-0000-624430000001', 'FR4', 'Data Confidentiality (DC)', 'Foundational area keeping sensitive information secret, both while it travels over communication links and while it sits in storage.', 0, 400, 'active'),
('c0000000-0000-0000-0000-624430000001', 'FR5', 'Restricted Data Flow (RDF)', 'Foundational area that splits the control system into zones joined by conduits so that only needed traffic passes between them.', 0, 500, 'active'),
('c0000000-0000-0000-0000-624430000001', 'FR6', 'Timely Response to Events (TRE)', 'Foundational area about reacting to security breaches: informing the right parties, preserving evidence and correcting the situation in good time.', 0, 600, 'active'),
('c0000000-0000-0000-0000-624430000001', 'FR7', 'Resource Availability (RA)', 'Foundational area keeping essential control system services running despite attacks or overload that would degrade or deny them.', 0, 700, 'active'),

-- ── 62443-3-3 System Requirements (SR) — Selected ──────────────────────────
('c0000000-0000-0000-0000-624430000001', 'SR 1.1', 'Human user identification and authentication', 'Every person using the control system is uniquely identified and verified on each interface through which they can reach it.', 1, 110, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 1.2', 'Software process and device identification and authentication', 'Software processes and devices connecting to the control system have their identity established and verified before they communicate.', 1, 120, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 1.4', 'Identifier management', 'The system supports the full lifecycle of user identifiers, from setting them up and changing them to disabling and deleting them.', 1, 130, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 1.5', 'Authenticator management', 'Passwords, keys, tokens and other authenticators are handed out, changed periodically and withdrawn under a controlled process.', 1, 140, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 1.7', 'Strength of password-based authentication', 'Rules for password length and complexity are configurable and enforced so that weak passwords are rejected.', 1, 150, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 1.13', 'Access via untrusted networks', 'Any access from untrusted networks is monitored and restricted, for example by requiring a VPN connection and multi-factor login.', 1, 160, 'active'),

('c0000000-0000-0000-0000-624430000001', 'SR 2.1', 'Authorization enforcement', 'A mechanism checks every request by an identified user against assigned permissions and blocks actions that are not authorised.', 1, 210, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 2.2', 'Wireless use control', 'Wireless links to the control system are permitted only where approved, are watched, and are subject to enforced usage limits.', 1, 220, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 2.4', 'Mobile code', 'Scripts, macros and other code that can move between systems and run automatically are limited according to defined rules.', 1, 230, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 2.5', 'Session lock', 'Users or the system can lock an idle or unattended session so that nobody else can continue working in it.', 1, 240, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 2.8', 'Auditable events', 'Security-relevant activity on all system components is captured in audit records for later review.', 1, 250, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 2.10', 'Response to audit-processing failures', 'Defines what happens when audit logging breaks down, such as raising an alert, overwriting the oldest records or stopping the function.', 1, 260, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 2.11', 'Timestamps', 'Audit records carry accurate time information drawn from a synchronised clock source so events can be correlated.', 1, 270, 'active'),

('c0000000-0000-0000-0000-624430000001', 'SR 3.1', 'Communication integrity', 'Data sent across networks is safeguarded so that unauthorised alteration in transit is prevented or detected.', 1, 310, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 3.2', 'Malicious code protection', 'Mechanisms are in place to spot malicious software and stop it from affecting the control system.', 1, 320, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 3.3', 'Security functionality verification', 'Security functions are checked to confirm that they actually work as intended, and problems found are reported.', 1, 330, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 3.4', 'Software and information integrity', 'Unauthorised changes to software and stored information are recognised, and the system can react when such changes are found.', 1, 340, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 3.8', 'Session integrity', 'Communication sessions are safeguarded so that they cannot be taken over, replayed or otherwise manipulated by an attacker.', 1, 350, 'active'),

('c0000000-0000-0000-0000-624430000001', 'SR 4.1', 'Information confidentiality', 'Information that needs protecting is kept confidential both while stored and while being transmitted.', 1, 410, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 4.2', 'Information persistence', 'Storage media can be wiped of their information before they are reused or taken out of service.', 1, 420, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 4.3', 'Use of cryptography', 'Wherever encryption or other cryptographic protection is used, it relies on algorithms and key sizes endorsed by recognised standards.', 1, 430, 'active'),

('c0000000-0000-0000-0000-624430000001', 'SR 5.1', 'Network segmentation', 'The network is divided into zones and conduits, with the split based on the results of the risk assessment.', 1, 510, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 5.2', 'Zone boundary protection', 'Traffic crossing zone boundaries passes through enforcement points such as firewalls that apply the defined policy.', 1, 520, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 5.3', 'General-purpose person-to-person communication restrictions', 'Messaging and similar general-purpose communication between people is restricted or blocked within the control system.', 1, 530, 'active'),

('c0000000-0000-0000-0000-624430000001', 'SR 6.1', 'Audit log accessibility', 'Authorised staff and tools can read the audit logs, while the logs themselves cannot be altered through that access.', 1, 610, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 6.2', 'Continuous monitoring', 'Security monitoring runs continuously so that suspicious activity and breaches can be detected and reported.', 1, 620, 'active'),

('c0000000-0000-0000-0000-624430000001', 'SR 7.1', 'Denial of service protection', 'The system withstands denial-of-service situations and keeps operating, at least in a degraded mode, while under such stress.', 1, 710, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 7.2', 'Resource management', 'Memory, processing and network resources are controlled so that misuse of them cannot exhaust what the system needs.', 1, 720, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 7.3', 'Control system backup', 'Both user data and system data, such as configuration and application state, can be backed up regularly.', 1, 730, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 7.4', 'Control system recovery and reconstitution', 'After a disruption or failure the system can be restored to a known secure state and brought back into operation.', 1, 740, 'active'),
('c0000000-0000-0000-0000-624430000001', 'SR 7.6', 'Network and security configuration settings', 'Network and security settings in use can be identified and recorded, giving a documented baseline of the configuration.', 1, 750, 'active'),

-- ── 62443-4-2 Component Requirements (CR) — Selected ──────────────────────
('c0000000-0000-0000-0000-624430000001', 'CR 1.1', 'Component-level human-user identification and authentication', 'At component level, each human user is uniquely identified and verified before being granted access to the component.', 1, 810, 'active'),
('c0000000-0000-0000-0000-624430000001', 'CR 3.4', 'Software and information integrity (component)', 'The component is able to check whether its firmware and software are genuine and have not been modified.', 1, 820, 'active'),
('c0000000-0000-0000-0000-624430000001', 'CR 7.1', 'Component DoS protection', 'The component keeps its essential functions running even when it is flooded or otherwise targeted by denial-of-service traffic.', 1, 830, 'active'),
('c0000000-0000-0000-0000-624430000001', 'CR 7.6', 'Component network and security configuration settings', 'The component can report and document the network and security settings it is configured with.', 1, 840, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- Done. 7 FR + ~30 SR + 4 CR = ~41 IEC 62443 entries

-- >>> [OP-492] translations for "iec_62443" — generated from sql/catalog-i18n/iec_62443.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('FR1', NULL, 'Identifizierung und Authentisierung (IAC)', NULL, 'Behandelt die eindeutige Identifizierung und Authentisierung aller Nutzer – Personen, Softwareprozesse und Geräte –, bevor ihnen Zugang gewährt wird.'),
  ('SR 1.1', NULL, 'Identifizierung und Authentisierung menschlicher Nutzer', NULL, 'Stellt sicher, dass das Automatisierungssystem (IACS) alle menschlichen Nutzer an sämtlichen Schnittstellen identifiziert und authentisiert.'),
  ('SR 1.2', NULL, 'Identifizierung und Authentisierung von Softwareprozessen und Geräten', NULL, 'Stellt sicher, dass das IACS auch Softwareprozesse und Geräte identifiziert und authentisiert.'),
  ('SR 1.4', NULL, 'Verwaltung von Kennungen', NULL, 'Regelt den Lebenszyklus von Benutzerkennungen im IACS, vom Anlegen über Änderungen und Sperren bis zum Entfernen.'),
  ('SR 1.5', NULL, 'Verwaltung von Authentisierungsmerkmalen', NULL, 'Regelt Erstausgabe, Wechsel und Widerruf von Authentisierungsmerkmalen im IACS.'),
  ('SR 1.7', NULL, 'Stärke der passwortbasierten Authentisierung', NULL, 'Sorgt dafür, dass das IACS Mindestanforderungen an die Passwortstärke technisch durchsetzt.'),
  ('SR 1.13', NULL, 'Zugriff über nicht vertrauenswürdige Netze', NULL, 'Behandelt die Kontrolle aller Zugangswege über nicht vertrauenswürdige Netze, etwa durch MFA oder VPN.'),
  ('FR2', NULL, 'Nutzungskontrolle (UC)', NULL, 'Stellt sicher, dass authentisierte Nutzer nur die ihnen zugewiesenen Berechtigungen für Aktionen am System ausüben können.'),
  ('SR 2.1', NULL, 'Durchsetzung der Autorisierung', NULL, 'Fordert einen Mechanismus im IACS, der die Berechtigungen aller identifizierten Nutzer durchsetzt.'),
  ('SR 2.2', NULL, 'Kontrolle der drahtlosen Nutzung', NULL, 'Behandelt Freigabe, Überwachung und Beschränkung drahtloser Verbindungen zum IACS.'),
  ('SR 2.4', NULL, 'Mobiler Code', NULL, 'Regelt Einschränkungen für den Einsatz von mobilem Code im IACS.'),
  ('SR 2.5', NULL, 'Sitzungssperre', NULL, 'Sieht vor, dass sich Sitzungen sperren lassen, um weiteren Zugriff zu unterbinden.'),
  ('SR 2.8', NULL, 'Protokollierbare Ereignisse', NULL, 'Stellt sicher, dass alle Komponenten sicherheitsrelevante Protokolleinträge erzeugen.'),
  ('SR 2.10', NULL, 'Reaktion auf Fehler bei der Protokollverarbeitung', NULL, 'Legt fest, wie das IACS auf Fehler bei der Protokollverarbeitung reagiert, z. B. durch Alarmierung, Überschreiben der ältesten Einträge oder Anhalten.'),
  ('SR 2.11', NULL, 'Zeitstempel', NULL, 'Sorgt für synchronisierte und genaue Zeitstempel in Protokolleinträgen.'),
  ('FR3', NULL, 'Systemintegrität (SI)', NULL, 'Schützt die Integrität des IACS vor unbefugter Manipulation.'),
  ('SR 3.1', NULL, 'Integrität der Kommunikation', NULL, 'Behandelt den Schutz übertragener Informationen vor unbemerkter Veränderung.'),
  ('SR 3.2', NULL, 'Schutz vor Schadsoftware', NULL, 'Fordert Funktionen zur Erkennung von und zum Schutz vor Schadsoftware.'),
  ('SR 3.3', NULL, 'Überprüfung der Sicherheitsfunktionen', NULL, 'Stellt sicher, dass die bestimmungsgemäße Funktion der Sicherheitsmechanismen überprüft wird.'),
  ('SR 3.4', NULL, 'Integrität von Software und Informationen', NULL, 'Behandelt die Erkennung von Integritätsverletzungen an Software und Informationen und die Reaktion darauf.'),
  ('SR 3.8', NULL, 'Sitzungsintegrität', NULL, 'Schützt Kommunikationssitzungen vor Manipulation und Übernahme.'),
  ('FR4', NULL, 'Vertraulichkeit der Daten (DC)', NULL, 'Stellt die Vertraulichkeit von Informationen auf Kommunikationskanälen und in Datenspeichern sicher.'),
  ('SR 4.1', NULL, 'Vertraulichkeit von Informationen', NULL, 'Behandelt den Schutz der Vertraulichkeit gespeicherter und übertragener Informationen.'),
  ('SR 4.2', NULL, 'Restinformationen', NULL, 'Stellt sicher, dass Informationen vor Wiederverwendung oder Entsorgung von Datenträgern gelöscht werden können.'),
  ('SR 4.3', NULL, 'Einsatz von Kryptografie', NULL, 'Fordert den Einsatz kryptografischer Verfahren, die anerkannten Standards entsprechen.'),
  ('FR5', NULL, 'Eingeschränkter Datenfluss (RDF)', NULL, 'Gliedert das IACS in Zonen und Conduits, um unnötige Datenflüsse zu begrenzen.'),
  ('SR 5.1', NULL, 'Netzsegmentierung', NULL, 'Behandelt die Aufteilung des Netzes in Zonen und Conduits auf Basis der Ergebnisse der Risikobeurteilung.'),
  ('SR 5.2', NULL, 'Schutz der Zonengrenzen', NULL, 'Sichert die Übergänge zwischen Zonen durch Mechanismen, die Regeln technisch durchsetzen.'),
  ('SR 5.3', NULL, 'Beschränkung allgemeiner Kommunikation zwischen Personen', NULL, 'Regelt die Kontrolle allgemeiner Kommunikationsdienste zwischen Personen, etwa E-Mail oder Messaging, innerhalb des IACS.'),
  ('FR6', NULL, 'Zeitnahe Reaktion auf Ereignisse (TRE)', NULL, 'Behandelt die Reaktion auf Sicherheitsverletzungen durch Benachrichtigung der zuständigen Stellen, Bereitstellung von Nachweisen und Korrekturmaßnahmen.'),
  ('SR 6.1', NULL, 'Zugänglichkeit der Protokolle', NULL, 'Sieht vor, dass berechtigte Nutzer lesend auf Protokolle zugreifen können.'),
  ('SR 6.2', NULL, 'Kontinuierliche Überwachung', NULL, 'Fordert Funktionen zur fortlaufenden Sicherheitsüberwachung des IACS.'),
  ('FR7', NULL, 'Verfügbarkeit von Ressourcen (RA)', NULL, 'Sichert die Verfügbarkeit des IACS gegen Beeinträchtigung oder Ausfall wesentlicher Dienste.'),
  ('SR 7.1', NULL, 'Schutz vor Denial-of-Service', NULL, 'Behandelt den Schutz des IACS vor Denial-of-Service-Situationen.'),
  ('SR 7.2', NULL, 'Ressourcenverwaltung', NULL, 'Begrenzt durch Verwaltung der Systemressourcen die Folgen unbefugter Ressourcennutzung.'),
  ('SR 7.3', NULL, 'Datensicherung des Steuerungssystems', NULL, 'Sieht Datensicherungen für benutzer- und systembezogene Informationen vor.'),
  ('SR 7.4', NULL, 'Wiederherstellung und Wiederaufbau des Steuerungssystems', NULL, 'Stellt sicher, dass das System nach einem Ausfall wiederhergestellt und in einen sicheren Zustand zurückversetzt werden kann.'),
  ('SR 7.6', NULL, 'Netzwerk- und Sicherheitskonfiguration', NULL, 'Behandelt die Erfassung und Dokumentation der Netzwerk- und Sicherheitskonfiguration des IACS.'),
  ('CR 1.1', NULL, 'Identifizierung und Authentisierung menschlicher Nutzer auf Komponentenebene', NULL, 'Fordert, dass Komponenten die eindeutige Identifizierung und Authentisierung menschlicher Nutzer unterstützen.'),
  ('CR 3.4', NULL, 'Integrität von Software und Informationen (Komponente)', NULL, 'Sieht vor, dass Komponenten die Integrität ihrer Firmware bzw. Software überprüfen können.'),
  ('CR 7.1', NULL, 'DoS-Schutz auf Komponentenebene', NULL, 'Stellt sicher, dass Komponenten ihre wesentlichen Funktionen auch unter Denial-of-Service-Bedingungen aufrechterhalten.'),
  ('CR 7.6', NULL, 'Netzwerk- und Sicherheitskonfiguration der Komponente', NULL, 'Behandelt die Erfassung und Dokumentation der Netzwerk- und Sicherheitskonfiguration einzelner Komponenten.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'iec_62443'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
