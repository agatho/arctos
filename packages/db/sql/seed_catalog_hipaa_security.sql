-- ============================================================================
-- ARCTOS Seed: HIPAA Security Rule (45 CFR §§ 164.302–318)
-- Source: HHS HIPAA Security Rule, current text (2013 Omnibus + 2024 NPRM aware)
--
-- Structure: 18 standards across 3 safeguard categories (Administrative,
-- Physical, Technical) plus Organizational requirements and Documentation.
-- Each standard has Required (R) or Addressable (A) implementation specs.
--
-- Target modules: dpms (PHI privacy), isms (security), tprm (BAAs)
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-419a4a000001',
  'HIPAA Security Rule',
  'US HIPAA Security Rule (45 CFR Part 164, Subpart C). Covers electronic Protected Health Information (ePHI) for Covered Entities and Business Associates. 18 standards across Administrative, Physical and Technical safeguards.',
  'control', 'platform', 'hipaa_security', '2013-omnibus', 'en', true, '{dpms,isms,tprm}'
) ON CONFLICT (id) DO NOTHING;

-- >>> [OP-527] German name of catalog "hipaa_security" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('hipaa_security', 'HIPAA Security Rule', 'HIPAA Security Rule der USA (45 CFR Part 164, Subpart C). Gilt für elektronische geschützte Gesundheitsdaten (ePHI) bei Covered Entities und Business Associates. 18 Standards zu administrativen, physischen und technischen Schutzmaßnahmen.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, name_de, description, description_de, level, sort_order, status) VALUES
-- ── Administrative Safeguards (§ 164.308) ──────────────────────────────────
('c0000000-0000-0000-0000-419a4a000001', 'AS', 'Administrative Safeguards', 'Administrative Schutzmaßnahmen', 'Administrative actions, policies and procedures to manage the selection, development, implementation and maintenance of security measures', 'Administrative Maßnahmen, Richtlinien und Verfahren zur Verwaltung der Sicherheitsmaßnahmen', 0, 100, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(1)', 'Security Management Process [R]', 'Sicherheits-Managementprozess [R]', 'Implement policies and procedures to prevent, detect, contain and correct security violations', 'Richtlinien und Verfahren zur Verhinderung, Erkennung, Eindämmung und Korrektur von Sicherheitsverletzungen implementieren', 1, 110, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(1)(ii)(A)', 'Risk Analysis [R]', 'Risikoanalyse [R]', 'Conduct an accurate and thorough assessment of the potential risks to ePHI', 'Genaue und gründliche Bewertung möglicher Risiken für ePHI durchführen', 2, 111, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(1)(ii)(B)', 'Risk Management [R]', 'Risikomanagement [R]', 'Implement security measures sufficient to reduce risks to a reasonable and appropriate level', 'Sicherheitsmaßnahmen implementieren, um Risiken auf ein angemessenes Niveau zu reduzieren', 2, 112, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(1)(ii)(C)', 'Sanction Policy [R]', 'Sanktionsrichtlinie [R]', 'Apply appropriate sanctions against workforce members who fail to comply with policies', 'Angemessene Sanktionen gegen Mitarbeiter, die Richtlinien nicht einhalten, anwenden', 2, 113, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(1)(ii)(D)', 'Information System Activity Review [R]', 'Überprüfung Systemaktivität [R]', 'Implement procedures to regularly review records of information-system activity', 'Verfahren zur regelmäßigen Überprüfung der Systemaktivitäts-Aufzeichnungen implementieren', 2, 114, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(2)', 'Assigned Security Responsibility [R]', 'Zugewiesene Sicherheitsverantwortung [R]', 'Identify the security official responsible for the development and implementation of security policies and procedures', 'Den Sicherheitsverantwortlichen für Entwicklung und Implementierung der Sicherheitsrichtlinien benennen', 1, 120, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(3)', 'Workforce Security [R]', 'Personalsicherheit [R]', 'Implement procedures to ensure all workforce members have appropriate access to ePHI and prevent unauthorized access', 'Verfahren implementieren, dass alle Mitarbeiter angemessenen Zugang zu ePHI haben und unbefugter Zugang verhindert wird', 1, 130, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(3)(ii)(A)', 'Authorization and/or Supervision [A]', 'Autorisierung/Überwachung [A]', 'Implement procedures for the authorization and/or supervision of workforce members who work with ePHI', 'Verfahren für Autorisierung/Überwachung von Mitarbeitern mit ePHI-Zugriff implementieren', 2, 131, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(3)(ii)(B)', 'Workforce Clearance Procedure [A]', 'Personal-Clearance-Verfahren [A]', 'Implement procedures to determine that the access of a workforce member to ePHI is appropriate', 'Verfahren implementieren, um festzustellen, dass der ePHI-Zugang eines Mitarbeiters angemessen ist', 2, 132, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(3)(ii)(C)', 'Termination Procedures [A]', 'Beendigungsverfahren [A]', 'Implement procedures for terminating access to ePHI when employment ends', 'Verfahren zur Beendigung des ePHI-Zugangs bei Arbeitsende implementieren', 2, 133, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(4)', 'Information Access Management [R]', 'Verwaltung Informationszugang [R]', 'Implement policies and procedures for authorizing access to ePHI', 'Richtlinien und Verfahren zur Autorisierung des ePHI-Zugangs implementieren', 1, 140, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(4)(ii)(B)', 'Access Authorization [A]', 'Zugangsautorisierung [A]', 'Implement policies for granting access to ePHI through workstations, transactions, programs, processes', 'Richtlinien für die Gewährung des ePHI-Zugangs über Workstations, Transaktionen, Programme implementieren', 2, 141, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(4)(ii)(C)', 'Access Establishment and Modification [A]', 'Zugangs-Einrichtung und -Änderung [A]', 'Implement policies for establishing, documenting, reviewing and modifying user access to ePHI', 'Richtlinien für Einrichtung, Dokumentation, Überprüfung und Änderung des Benutzerzugangs zu ePHI implementieren', 2, 142, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(5)', 'Security Awareness and Training [R]', 'Sicherheits-Awareness und Schulung [R]', 'Implement a security awareness and training program for all workforce members', 'Sicherheits-Awareness- und Schulungsprogramm für alle Mitarbeiter implementieren', 1, 150, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(5)(ii)(A)', 'Security Reminders [A]', 'Sicherheitserinnerungen [A]', 'Periodic security updates', 'Regelmäßige Sicherheits-Updates', 2, 151, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(5)(ii)(B)', 'Protection from Malicious Software [A]', 'Schutz vor Schadsoftware [A]', 'Procedures for guarding against, detecting and reporting malicious software', 'Verfahren zum Schutz vor, zur Erkennung und Meldung von Schadsoftware', 2, 152, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(5)(ii)(C)', 'Log-in Monitoring [A]', 'Login-Überwachung [A]', 'Procedures for monitoring log-in attempts and reporting discrepancies', 'Verfahren zur Überwachung von Login-Versuchen und Meldung von Abweichungen', 2, 153, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(5)(ii)(D)', 'Password Management [A]', 'Passwort-Management [A]', 'Procedures for creating, changing and safeguarding passwords', 'Verfahren zur Erstellung, Änderung und zum Schutz von Passwörtern', 2, 154, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(6)', 'Security Incident Procedures [R]', 'Sicherheitsvorfall-Verfahren [R]', 'Implement policies and procedures to address security incidents', 'Richtlinien und Verfahren zur Behandlung von Sicherheitsvorfällen implementieren', 1, 160, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(6)(ii)', 'Response and Reporting [R]', 'Reaktion und Meldung [R]', 'Identify and respond to suspected or known security incidents; mitigate harmful effects; document incidents and outcomes', 'Vermutete oder bekannte Sicherheitsvorfälle identifizieren und darauf reagieren; schädliche Auswirkungen mindern; Vorfälle und Ergebnisse dokumentieren', 2, 161, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(7)', 'Contingency Plan [R]', 'Notfallplan [R]', 'Establish policies and procedures for responding to an emergency that damages systems containing ePHI', 'Richtlinien und Verfahren für die Reaktion auf Notfälle, die ePHI-Systeme beschädigen, etablieren', 1, 170, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(7)(ii)(A)', 'Data Backup Plan [R]', 'Datensicherungsplan [R]', 'Establish and implement procedures to create and maintain retrievable exact copies of ePHI', 'Verfahren zur Erstellung und Pflege wiederherstellbarer exakter ePHI-Kopien etablieren', 2, 171, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(7)(ii)(B)', 'Disaster Recovery Plan [R]', 'Disaster-Recovery-Plan [R]', 'Establish procedures to restore any loss of data', 'Verfahren zur Wiederherstellung jeglichen Datenverlusts etablieren', 2, 172, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(7)(ii)(C)', 'Emergency Mode Operation Plan [R]', 'Notfall-Betriebsplan [R]', 'Establish procedures to enable continuation of critical business processes for ePHI protection during an emergency', 'Verfahren zur Aufrechterhaltung kritischer Geschäftsprozesse für den ePHI-Schutz im Notfall etablieren', 2, 173, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(7)(ii)(D)', 'Testing and Revision Procedures [A]', 'Test- und Revisionsverfahren [A]', 'Implement procedures for periodic testing and revision of contingency plans', 'Verfahren für regelmäßige Tests und Revision der Notfallpläne implementieren', 2, 174, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.308(a)(8)', 'Evaluation [R]', 'Bewertung [R]', 'Perform a periodic technical and nontechnical evaluation that establishes the extent to which security policies and procedures meet the requirements', 'Regelmäßige technische und nicht-technische Bewertung durchführen, die den Erfüllungsgrad der Sicherheitsrichtlinien feststellt', 1, 180, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.308(b)(1)', 'Business Associate Contracts [R]', 'Business-Associate-Verträge [R]', 'Permit a business associate to create, receive, maintain or transmit ePHI on the covered entity''s behalf only with satisfactory assurances', 'Business Associate darf ePHI nur mit zufriedenstellenden Zusicherungen verarbeiten', 1, 190, 'active'),

-- ── Physical Safeguards (§ 164.310) ────────────────────────────────────────
('c0000000-0000-0000-0000-419a4a000001', 'PS', 'Physical Safeguards', 'Physische Schutzmaßnahmen', 'Physical measures, policies and procedures to protect ePHI systems and related buildings/equipment', 'Physische Maßnahmen, Richtlinien und Verfahren zum Schutz von ePHI-Systemen und Gebäuden/Geräten', 0, 200, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.310(a)(1)', 'Facility Access Controls [R]', 'Einrichtungs-Zugangskontrollen [R]', 'Implement policies and procedures to limit physical access to systems and facilities', 'Richtlinien und Verfahren zur Begrenzung des physischen Zugangs zu Systemen und Einrichtungen implementieren', 1, 210, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.310(a)(2)(i)', 'Contingency Operations [A]', 'Notfall-Operationen [A]', 'Procedures that allow facility access in support of restoration of lost data', 'Verfahren für den Einrichtungs-Zugang zur Wiederherstellung verlorener Daten', 2, 211, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.310(a)(2)(ii)', 'Facility Security Plan [A]', 'Einrichtungs-Sicherheitsplan [A]', 'Procedures to safeguard the facility and equipment from unauthorized physical access', 'Verfahren zum Schutz der Einrichtung und Geräte vor unbefugtem physischen Zugang', 2, 212, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.310(a)(2)(iii)', 'Access Control and Validation Procedures [A]', 'Zugangskontroll- und Validierungsverfahren [A]', 'Procedures to control and validate a person''s access to facilities based on their role', 'Verfahren zur Steuerung und Validierung des Personen-Zugangs basierend auf ihrer Rolle', 2, 213, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.310(b)', 'Workstation Use [R]', 'Workstation-Nutzung [R]', 'Specify proper functions to be performed and the manner in which functions are performed for workstations accessing ePHI', 'Korrekte Funktionen und Ausführungsweise für ePHI-zugreifende Workstations festlegen', 1, 220, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.310(c)', 'Workstation Security [R]', 'Workstation-Sicherheit [R]', 'Implement physical safeguards for all workstations that access ePHI', 'Physische Schutzmaßnahmen für alle ePHI-zugreifenden Workstations implementieren', 1, 230, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.310(d)(1)', 'Device and Media Controls [R]', 'Geräte- und Medienkontrollen [R]', 'Implement policies and procedures that govern the receipt and removal of hardware and electronic media that contain ePHI', 'Richtlinien und Verfahren für den Empfang und die Entfernung von ePHI-Hardware/-Medien implementieren', 1, 240, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.310(d)(2)(i)', 'Disposal [R]', 'Entsorgung [R]', 'Procedures for disposal of ePHI and the hardware on which it is stored', 'Verfahren zur Entsorgung von ePHI und der Hardware, auf der es gespeichert ist', 2, 241, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.310(d)(2)(ii)', 'Media Re-use [R]', 'Medien-Wiederverwendung [R]', 'Procedures for removal of ePHI from electronic media before re-use', 'Verfahren zur ePHI-Entfernung von elektronischen Medien vor Wiederverwendung', 2, 242, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.310(d)(2)(iii)', 'Accountability [A]', 'Verantwortlichkeit [A]', 'Maintain a record of the movements of hardware and electronic media and any person responsible', 'Aufzeichnung über Bewegungen von Hardware/Medien und verantwortliche Personen führen', 2, 243, 'active'),

-- ── Technical Safeguards (§ 164.312) ───────────────────────────────────────
('c0000000-0000-0000-0000-419a4a000001', 'TS', 'Technical Safeguards', 'Technische Schutzmaßnahmen', 'Technology and policy/procedures for its use that protect ePHI and control access to it', 'Technologie und Richtlinien/Verfahren zum Schutz von ePHI und zur Zugangssteuerung', 0, 300, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.312(a)(1)', 'Access Control [R]', 'Zugangskontrolle [R]', 'Implement technical policies and procedures for electronic information systems that maintain ePHI to allow access only to authorized persons', 'Technische Richtlinien und Verfahren für elektronische ePHI-Informationssysteme implementieren, um Zugang nur autorisierten Personen zu gewähren', 1, 310, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.312(a)(2)(i)', 'Unique User Identification [R]', 'Eindeutige Benutzeridentifikation [R]', 'Assign a unique name and/or number for identifying and tracking user identity', 'Eindeutigen Namen/Nummer zur Identifikation und Nachverfolgung der Benutzeridentität zuweisen', 2, 311, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.312(a)(2)(ii)', 'Emergency Access Procedure [R]', 'Notfallzugangs-Verfahren [R]', 'Procedures for obtaining necessary ePHI during an emergency', 'Verfahren zur Beschaffung notwendiger ePHI während eines Notfalls', 2, 312, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.312(a)(2)(iii)', 'Automatic Logoff [A]', 'Automatischer Logoff [A]', 'Procedures that terminate an electronic session after a predetermined time of inactivity', 'Verfahren zur Beendigung einer elektronischen Sitzung nach festgelegter Inaktivitätszeit', 2, 313, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.312(a)(2)(iv)', 'Encryption and Decryption [A]', 'Verschlüsselung/Entschlüsselung [A]', 'Mechanism to encrypt and decrypt ePHI', 'Mechanismus zur Ver-/Entschlüsselung von ePHI', 2, 314, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.312(b)', 'Audit Controls [R]', 'Audit-Kontrollen [R]', 'Implement hardware, software and/or procedural mechanisms that record and examine activity in information systems containing ePHI', 'Hardware-, Software- und Verfahrensmechanismen implementieren, die Aktivitäten in ePHI-Systemen aufzeichnen und prüfen', 1, 320, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.312(c)(1)', 'Integrity [R]', 'Integrität [R]', 'Implement policies and procedures to protect ePHI from improper alteration or destruction', 'Richtlinien und Verfahren zum Schutz von ePHI vor unsachgemäßer Änderung/Zerstörung implementieren', 1, 330, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.312(c)(2)', 'Mechanism to Authenticate ePHI [A]', 'Mechanismus zur ePHI-Authentifizierung [A]', 'Electronic mechanisms to corroborate that ePHI has not been altered or destroyed in unauthorized manner', 'Elektronische Mechanismen zur Bestätigung, dass ePHI nicht unbefugt geändert oder zerstört wurde', 2, 331, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.312(d)', 'Person or Entity Authentication [R]', 'Personen-/Entity-Authentifizierung [R]', 'Implement procedures to verify that a person or entity seeking access to ePHI is the one claimed', 'Verfahren zur Verifikation implementieren, dass die Person/Entity, die Zugang zu ePHI sucht, die behauptete ist', 1, 340, 'active'),

('c0000000-0000-0000-0000-419a4a000001', '164.312(e)(1)', 'Transmission Security [R]', 'Übertragungssicherheit [R]', 'Implement technical security measures to guard against unauthorized access to ePHI being transmitted over a network', 'Technische Sicherheitsmaßnahmen gegen unbefugten Zugang zu netzwerkübertragenen ePHI implementieren', 1, 350, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.312(e)(2)(i)', 'Integrity Controls [A]', 'Integritäts-Kontrollen [A]', 'Security measures to ensure ePHI is not improperly modified during transmission', 'Sicherheitsmaßnahmen zur Sicherstellung, dass ePHI während der Übertragung nicht unsachgemäß geändert wird', 2, 351, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.312(e)(2)(ii)', 'Encryption [A]', 'Verschlüsselung [A]', 'Mechanism to encrypt ePHI whenever deemed appropriate', 'Mechanismus zur Verschlüsselung von ePHI, wo angemessen', 2, 352, 'active'),

-- ── Organizational + Documentation Requirements (§§ 164.314, 164.316) ──────
('c0000000-0000-0000-0000-419a4a000001', 'OR', 'Organizational Requirements', 'Organisatorische Anforderungen', 'Business associate contracts and group-health-plan requirements', 'Business-Associate-Verträge und Gruppen-Krankenversicherungs-Anforderungen', 0, 400, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.314(a)(1)', 'Business Associate Contracts [R]', 'Business-Associate-Verträge [R]', 'BAA shall provide that the business associate will safeguard ePHI', 'BAA muss vorsehen, dass der Business Associate ePHI schützt', 1, 410, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.314(b)(1)', 'Group Health Plan Requirements [R]', 'Gruppen-Krankenversicherungs-Anforderungen [R]', 'Group health plan plan documents shall be amended to incorporate provisions', 'Plandokumente einer Gruppen-Krankenversicherung müssen Bestimmungen enthalten', 1, 420, 'active'),

('c0000000-0000-0000-0000-419a4a000001', 'DOC', 'Documentation Requirements', 'Dokumentationsanforderungen', 'Maintain policies, procedures and required actions, activities and assessments', 'Richtlinien, Verfahren und erforderliche Aktionen, Aktivitäten und Bewertungen führen', 0, 500, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.316(a)', 'Policies and Procedures [R]', 'Richtlinien und Verfahren [R]', 'Implement reasonable and appropriate policies and procedures to comply with the standards, implementation specifications and other requirements', 'Angemessene Richtlinien und Verfahren zur Einhaltung der Standards implementieren', 1, 510, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.316(b)(1)', 'Documentation [R]', 'Dokumentation [R]', 'Maintain in written or electronic form the policies and procedures and a written record of any action, activity or assessment required', 'Richtlinien und Verfahren sowie schriftliche Aufzeichnungen erforderlicher Aktionen schriftlich/elektronisch führen', 1, 520, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.316(b)(2)(i)', 'Time Limit [R]', 'Aufbewahrungsfrist [R]', 'Retain documentation for 6 years from creation or last effective date, whichever is later', 'Dokumentation für 6 Jahre ab Erstellung oder letztem Wirksamkeitsdatum, je nachdem was später ist, aufbewahren', 2, 521, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.316(b)(2)(ii)', 'Availability [R]', 'Verfügbarkeit [R]', 'Make documentation available to those persons responsible for implementing the procedures', 'Dokumentation für die für die Implementierung verantwortlichen Personen verfügbar machen', 2, 522, 'active'),
('c0000000-0000-0000-0000-419a4a000001', '164.316(b)(2)(iii)', 'Updates [R]', 'Aktualisierungen [R]', 'Review documentation periodically and update as needed in response to environmental or operational changes', 'Dokumentation regelmäßig überprüfen und bei Umgebungs- oder Betriebsänderungen aktualisieren', 2, 523, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- Done. ~52 HIPAA Security Rule entries (3 safeguard categories + Org + Documentation)
