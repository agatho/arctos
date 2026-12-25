-- ============================================================================
-- ARCTOS Seed: SWIFT Customer Security Programme (CSCF v2024)
-- Source: SWIFT Customer Security Controls Framework v2024
-- 32 controls (24 mandatory + 8 advisory) across 7 control objectives
--
-- Target modules: isms, ics (any tenant connected to SWIFT or providing
-- SWIFT-related services to the financial sector)
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-5ec5cf000001',
  'SWIFT CSCF v2024',
  'SWIFT Customer Security Controls Framework v2024: 32 controls (24 mandatory + 8 advisory) across 7 control objectives. Mandatory annual self-attestation for all SWIFT users.',
  'control', 'platform', 'swift_cscf_v2024', '2024', 'en', true, '{isms,ics}'
) ON CONFLICT (id) DO NOTHING;

-- >>> [OP-527] German name of catalog "swift_cscf_v2024" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('swift_cscf_v2024', 'SWIFT CSCF v2024', 'SWIFT Customer Security Controls Framework v2024: 32 Kontrollen (24 verpflichtende und 8 empfohlene) in 7 Kontrollzielen. Jährliche Selbstbestätigung für alle SWIFT-Nutzer verpflichtend.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
-- ── Objective 1: Restrict Internet Access and Protect Critical Systems ────
('c0000000-0000-0000-0000-5ec5cf000001', 'O1', 'Restrict Internet Access and Protect Critical Systems from General IT Environment', 'Reduce attack surface by restricting Internet access and segregating SWIFT infrastructure from general IT', 0, 100, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '1.1', 'SWIFT Environment Protection [Mandatory]', 'Places the local SWIFT infrastructure in a separate secure zone so that a breach of the wider corporate IT or of outside networks cannot spread to it.', 1, 110, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '1.2', 'Operating System Privileged Account Control [Mandatory]', 'Keeps the number of operating system administrator accounts small and governs how and when they are handed out and used.', 1, 120, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '1.3', 'Virtualisation or Cloud Platform Protection [Mandatory]', 'Secures the virtualisation layer or cloud platform on which SWIFT-related components run, so it does not become a way into them.', 1, 130, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '1.4', 'Restriction of Internet Access [Mandatory]', 'Limits internet browsing and other internet connections from operator workstations and from systems inside the secure zone to what is approved and protected.', 1, 140, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '1.5', 'Customer Environment Protection [Advisory]', 'Shields the customer''s own connectivity setup, where no local SWIFT software is run, from threats coming from outside networks.', 1, 150, 'active'),

-- ── Objective 2: Reduce Attack Surface and Vulnerabilities ─────────────────
('c0000000-0000-0000-0000-5ec5cf000001', 'O2', 'Reduce Attack Surface and Vulnerabilities', 'Groups the hygiene measures, such as patching, hardening, scanning and secure data flows, that shrink the exposure of SWIFT-related components to attack.', 0, 200, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '2.1', 'Internal Data Flow Security [Mandatory]', 'Data passed between local SWIFT-related applications is protected so that it cannot be read, altered or spoofed along the way.', 1, 210, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '2.2', 'Security Updates [Mandatory]', 'Keeps software on vendor-supported versions and installs required security patches promptly to close known weaknesses.', 1, 220, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '2.3', 'System Hardening [Mandatory]', 'Configures SWIFT-related systems securely by removing unnecessary services, ports and accounts and changing insecure default settings.', 1, 230, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '2.4A', 'Back Office Data Flow Security [Advisory]', 'Data exchanged between back-office applications and SWIFT-related components is secured against disclosure and manipulation, with both ends verifying each other.', 1, 240, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '2.5A', 'External Transmission Data Protection [Advisory]', 'SWIFT-related data that leaves the secure zone over external networks, including backups, is encrypted or otherwise kept confidential.', 1, 250, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '2.6', 'Operator Session Confidentiality and Integrity [Mandatory]', 'Interactive sessions of operators connecting to SWIFT-related systems are secured against eavesdropping and manipulation.', 1, 260, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '2.7', 'Vulnerability Scanning [Mandatory]', 'Scans SWIFT-related components for known vulnerabilities on a recurring basis and follows up on the results.', 1, 270, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '2.8A', 'Outsourced Critical Activity Protection [Advisory]', 'When critical SWIFT-related activities are handed to a third party, the organisation makes sure the provider protects them to a suitable standard.', 1, 280, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '2.9', 'Transaction Business Controls [Mandatory]', 'Checks transactions against approved counterparties and normal business patterns so that unusual or fraudulent payments are caught.', 1, 290, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '2.10', 'Application Hardening [Mandatory]', 'Configures SWIFT messaging and connectivity applications with secure settings that remove unneeded functions and exposure.', 1, 300, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '2.11A', 'RMA Business Controls [Advisory]', 'Uses the Relationship Management Application to permit message traffic only with counterparties that have been checked and approved.', 1, 310, 'active'),

-- ── Objective 3: Physically Secure the Environment ────────────────────────
('c0000000-0000-0000-0000-5ec5cf000001', 'O3', 'Physically Secure the Environment', 'Groups the measures that keep unauthorised people physically away from SWIFT hardware, the sites hosting it and stored media.', 0, 400, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '3.1', 'Physical Security [Mandatory]', 'Keeps unauthorised people away from SWIFT equipment, offices, data centres and storage through physical access measures.', 1, 410, 'active'),

-- ── Objective 4: Prevent Compromise of Credentials ────────────────────────
('c0000000-0000-0000-0000-5ec5cf000001', 'O4', 'Prevent Compromise of Credentials', 'Groups the measures that make stolen or guessed credentials hard to obtain and of little use, through strong passwords and multi-factor login.', 0, 500, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '4.1', 'Password Policy [Mandatory]', 'Sets password rules on length, complexity and lifetime so that passwords hold up against guessing, cracking and similar attacks.', 1, 510, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '4.2', 'Multi-Factor Authentication [Mandatory]', 'Requires a second authentication factor so that a single stolen credential is not enough to reach SWIFT-related systems.', 1, 520, 'active'),

-- ── Objective 5: Manage Identities and Segregate Privileges ───────────────
('c0000000-0000-0000-0000-5ec5cf000001', 'O5', 'Manage Identities and Segregate Privileges', 'Groups the measures that control who holds which operator accounts and rights, so access follows need-to-know, minimal rights and separated duties.', 0, 600, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '5.1', 'Logical Access Control [Mandatory]', 'Assigns and reviews account access so that each user has only the rights needed for the job and conflicting duties stay with different people.', 1, 610, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '5.2', 'Token Management [Mandatory]', 'Hardware authentication tokens, connected or not, are issued, tracked, used and withdrawn under proper control.', 1, 620, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '5.3A', 'Personnel Vetting Process [Advisory]', 'Staff who operate the local SWIFT environment are screened before and during employment, where local law allows, to confirm they can be trusted.', 1, 630, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '5.4', 'Physical and Logical Password Storage [Mandatory]', 'Passwords that are written down or kept in files and vaults are stored securely so that they cannot be read by unauthorised people.', 1, 640, 'active'),

-- ── Objective 6: Detect Anomalous Activity to Systems or Transaction Records
('c0000000-0000-0000-0000-5ec5cf000001', 'O6', 'Detect Anomalous Activity to Systems or Transaction Records', 'Groups the measures that reveal suspicious behaviour on SWIFT-related systems or tampering with transaction records, such as malware, integrity and log monitoring.', 0, 700, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '6.1', 'Malware Protection [Mandatory]', 'Runs anti-malware protection on the local SWIFT infrastructure and acts on what it detects.', 1, 710, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '6.2', 'Software Integrity [Mandatory]', 'Checks that the software of SWIFT-related applications is genuine and has not been modified.', 1, 720, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '6.3', 'Database Integrity [Mandatory]', 'Verifies that the records held in the database of the SWIFT messaging interface have not been tampered with.', 1, 730, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '6.4', 'Logging and Monitoring [Mandatory]', 'Captures security events in logs and watches them so that unusual activity is spotted and handled.', 1, 740, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '6.5A', 'Intrusion Detection [Advisory]', 'Uses intrusion detection to spot, and where possible stop, suspicious network traffic entering or moving within the SWIFT environment.', 1, 750, 'active'),

-- ── Objective 7: Plan for Incident Response and Information Sharing ───────
('c0000000-0000-0000-0000-5ec5cf000001', 'O7', 'Plan for Incident Response and Information Sharing', 'Groups the measures that prepare the organisation to handle cyber incidents and to share threat information, including planning, training, testing and scenario analysis.', 0, 800, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '7.1', 'Cyber Incident Response Planning [Mandatory]', 'Maintains and periodically exercises a cyber incident response plan so that incidents are handled in a planned, repeatable way.', 1, 810, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '7.2', 'Security Training and Awareness [Mandatory]', 'Trains staff regularly so that everyone knows and carries out their part in keeping SWIFT-related operations secure.', 1, 820, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '7.3A', 'Penetration Testing [Advisory]', 'Commissions penetration tests of the SWIFT environment to check its security setup in practice and uncover weaknesses.', 1, 830, 'active'),
('c0000000-0000-0000-0000-5ec5cf000001', '7.4A', 'Scenario Risk Assessment [Advisory]', 'Works through realistic cyber-attack scenarios to judge the organisation''s exposure and how prepared it is to respond.', 1, 840, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- Done. 7 objectives + 32 controls = 39 SWIFT CSCF v2024 entries

-- >>> [OP-492] translations for "swift_cscf_v2024" — generated from sql/catalog-i18n/swift_cscf_v2024.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('O1', NULL, 'Internetzugang einschränken und kritische Systeme von der allgemeinen IT-Umgebung abschotten', NULL, 'Verkleinert die Angriffsfläche, indem der Internetzugang beschränkt und die SWIFT-Infrastruktur von der übrigen IT getrennt wird.'),
  ('1.1', NULL, 'Schutz der SWIFT-Umgebung [verpflichtend]', NULL, 'Behandelt die Abschirmung der SWIFT-Infrastruktur des Anwenders gegen Kompromittierungen aus der allgemeinen IT-Umgebung und von außen.'),
  ('1.2', NULL, 'Kontrolle privilegierter Betriebssystemkonten [verpflichtend]', NULL, 'Regelt die beschränkte und kontrollierte Vergabe und Nutzung von Administratorkonten auf Betriebssystemebene.'),
  ('1.3', NULL, 'Schutz der Virtualisierungs- oder Cloud-Plattform [verpflichtend]', NULL, 'Behandelt die Absicherung der eingesetzten Virtualisierungs- oder Cloud-Infrastruktur.'),
  ('1.4', NULL, 'Einschränkung des Internetzugangs [verpflichtend]', NULL, 'Regelt Kontrolle und Schutz des Internetzugangs von Bediener-PCs und Systemen innerhalb der sicheren Zone.'),
  ('1.5', NULL, 'Schutz der Kundenumgebung [empfohlen]', NULL, 'Behandelt die Abschirmung der Anbindungsinfrastruktur des Kunden gegen Bedrohungen von außen.'),
  ('O2', NULL, 'Angriffsfläche und Schwachstellen reduzieren', NULL, 'Verringert die Angriffsfläche SWIFT-bezogener Komponenten durch grundlegende Sicherheitshygiene.'),
  ('2.1', NULL, 'Sicherheit interner Datenflüsse [verpflichtend]', NULL, 'Stellt Vertraulichkeit, Integrität und Authentizität der Datenflüsse zwischen lokalen SWIFT-bezogenen Anwendungen sicher.'),
  ('2.2', NULL, 'Sicherheitsupdates [verpflichtend]', NULL, 'Begrenzt bekannte technische Schwachstellen, indem auf Herstellerunterstützung geachtet und Pflichtupdates eingespielt werden.'),
  ('2.3', NULL, 'Systemhärtung [verpflichtend]', NULL, 'Verringert die Angriffsfläche SWIFT-bezogener Komponenten durch Härtung der Systeme.'),
  ('2.4A', NULL, 'Sicherheit der Datenflüsse zum Backoffice [empfohlen]', NULL, 'Behandelt Vertraulichkeit, Integrität und gegenseitige Authentizität der Datenflüsse zwischen Backoffice-Anwendungen.'),
  ('2.5A', NULL, 'Schutz extern übertragener Daten [empfohlen]', NULL, 'Schützt die Vertraulichkeit SWIFT-bezogener Daten bei der Übertragung über externe Netze.'),
  ('2.6', NULL, 'Vertraulichkeit und Integrität von Bedienersitzungen [verpflichtend]', NULL, 'Behandelt den Schutz interaktiver Bedienersitzungen vor Ausspähung und Manipulation.'),
  ('2.7', NULL, 'Schwachstellenscans [verpflichtend]', NULL, 'Macht bekannte Schwachstellen durch einen regelmäßigen Prozess für Schwachstellenscans sichtbar.'),
  ('2.8A', NULL, 'Schutz ausgelagerter kritischer Tätigkeiten [empfohlen]', NULL, 'Behandelt den Schutz vor Kompromittierungen über ausgelagerte kritische Tätigkeiten.'),
  ('2.9', NULL, 'Geschäftliche Transaktionskontrollen [verpflichtend]', NULL, 'Beschränkt Transaktionen auf geprüfte und genehmigte Geschäftspartner sowie auf den erwarteten geschäftlichen Rahmen.'),
  ('2.10', NULL, 'Anwendungshärtung [verpflichtend]', NULL, 'Verringert die Angriffsfläche der SWIFT-Anwendungen.'),
  ('2.11A', NULL, 'RMA-Geschäftskontrollen [empfohlen]', NULL, 'Beschränkt Transaktionen mithilfe von RMA auf geprüfte und genehmigte Geschäftspartner.'),
  ('O3', NULL, 'Physische Sicherheit der Umgebung', NULL, 'Verhindert unbefugten physischen Zugang zu sensibler Ausstattung, Hosting-Standorten und Speichermedien.'),
  ('3.1', NULL, 'Physische Sicherheit [verpflichtend]', NULL, 'Behandelt den Schutz sensibler Geräte, Arbeitsplätze, Hosting-Standorte und Speichermedien vor unbefugtem physischem Zugang.'),
  ('O4', NULL, 'Kompromittierung von Zugangsdaten verhindern', NULL, 'Stellt die angemessene Identifizierung, Authentisierung und Autorisierung von Nutzern sicher.'),
  ('4.1', NULL, 'Passwortrichtlinie [verpflichtend]', NULL, 'Sorgt dafür, dass Passwörter gängigen Angriffen auf Passwörter ausreichend standhalten.'),
  ('4.2', NULL, 'Multi-Faktor-Authentisierung [verpflichtend]', NULL, 'Verhindert durch MFA, dass bereits die Kompromittierung eines einzelnen Faktors Zugang zu SWIFT-bezogenen Systemen eröffnet.'),
  ('O5', NULL, 'Identitäten verwalten und Berechtigungen trennen', NULL, 'Setzt für Bedienerkonten die Grundsätze Kenntnis nur bei Bedarf (Need-to-know), minimale Rechte und Funktionstrennung durch.'),
  ('5.1', NULL, 'Logische Zugriffssteuerung [verpflichtend]', NULL, 'Setzt die Sicherheitsgrundsätze Need-to-know, minimale Rechte und Funktionstrennung bei der Zugriffsvergabe durch.'),
  ('5.2', NULL, 'Token-Verwaltung [verpflichtend]', NULL, 'Regelt Verwaltung, Nachverfolgung und Nutzung verbundener und nicht verbundener Hardware-Authentisierungstoken.'),
  ('5.3A', NULL, 'Personalüberprüfung [empfohlen]', NULL, 'Behandelt die Vertrauenswürdigkeit des Personals, das die lokale SWIFT-Umgebung betreibt, durch Hintergrundüberprüfungen.'),
  ('5.4', NULL, 'Physische und logische Passwortaufbewahrung [verpflichtend]', NULL, 'Schützt physisch oder elektronisch hinterlegte Passwörter.'),
  ('O6', NULL, 'Auffällige Aktivitäten an Systemen oder Transaktionsdatensätzen erkennen', NULL, 'Stellt sicher, dass ungewöhnliche Aktivitäten erkannt werden.'),
  ('6.1', NULL, 'Schutz vor Schadsoftware [verpflichtend]', NULL, 'Behandelt den Schutz der lokalen SWIFT-Infrastruktur vor Schadsoftware und den Umgang mit den Erkennungsergebnissen.'),
  ('6.2', NULL, 'Softwareintegrität [verpflichtend]', NULL, 'Stellt die Integrität der Software SWIFT-bezogener Anwendungen sicher.'),
  ('6.3', NULL, 'Datenbankintegrität [verpflichtend]', NULL, 'Stellt die Integrität der Datenbankeinträge der SWIFT-Messaging-Schnittstelle sicher.'),
  ('6.4', NULL, 'Protokollierung und Überwachung [verpflichtend]', NULL, 'Behandelt die Aufzeichnung von Sicherheitsereignissen sowie die Erkennung ungewöhnlicher Aktionen und die Reaktion darauf.'),
  ('6.5A', NULL, 'Angriffserkennung [empfohlen]', NULL, 'Erkennt und unterbindet ungewöhnliche Netzwerkaktivitäten in die und innerhalb der lokalen oder entfernten SWIFT-Umgebung.'),
  ('O7', NULL, 'Reaktion auf Sicherheitsvorfälle planen und Informationen austauschen', NULL, 'Sorgt für ein einheitliches und wirksames Vorgehen bei der Bewältigung von Cybervorfällen.'),
  ('7.1', NULL, 'Planung der Reaktion auf Cybervorfälle [verpflichtend]', NULL, 'Legt ein einheitliches und wirksames Vorgehen für die Bewältigung von Cybervorfällen fest.'),
  ('7.2', NULL, 'Sicherheitsschulung und Sensibilisierung [verpflichtend]', NULL, 'Stellt sicher, dass alle Beschäftigten ihre Sicherheitsverantwortung kennen und wahrnehmen.'),
  ('7.3A', NULL, 'Penetrationstests [empfohlen]', NULL, 'Überprüft die Sicherheitskonfiguration im Betrieb und deckt Sicherheitslücken durch Penetrationstests auf.'),
  ('7.4A', NULL, 'Szenariobasierte Risikobeurteilung [empfohlen]', NULL, 'Bewertet Risiko und Vorbereitungsgrad der Organisation anhand plausibler Cyberangriffsszenarien.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'swift_cscf_v2024'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
