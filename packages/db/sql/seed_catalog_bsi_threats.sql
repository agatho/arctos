-- ============================================================================
-- ARCTOS Seed: BSI IT-Grundschutz Elementargefährdungen (G 0.1 – G 0.47)
-- Source: BSI IT-Grundschutz Kompendium, Edition 2023
-- Used by Sprint 5a: threat table pre-seeded with these entries
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active)
VALUES (
  'c0000000-0000-0000-0000-b51e1e3e47a2',
  'BSI Elementary Threats',
  'BSI IT-Grundschutz Compendium — the 47 elementary threats (G 0.1 to G 0.47)',
  'risk', 'platform', 'bsi_itgs_elementar', '2023', true
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "bsi_itgs_elementar" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name = COALESCE(v.name, c.name),
    name_de = v.name_de,
    description = COALESCE(v.description, c.description),
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('bsi_itgs_elementar', 'BSI Elementary Threats', 'BSI Elementargefährdungen', 'BSI IT-Grundschutz Compendium — the 47 elementary threats (G 0.1 to G 0.47)', 'IT-Grundschutz-Kompendium des BSI – 47 Elementargefährdungen (G 0.1 bis G 0.47)')
) AS v(source, name, name_de, description, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name, c.name_de, c.description, c.description_de)
      IS DISTINCT FROM (COALESCE(v.name, c.name), v.name_de,
                        COALESCE(v.description, c.description), v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.1', 'Feuer', 'Brand in Gebäuden, Rechenzentren oder Serverräumen', 0, 1, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.2', 'Ungünstige klimatische Bedingungen', 'Extreme Temperaturen, Feuchtigkeit oder Staub', 0, 2, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.3', 'Wasser', 'Überschwemmung, Wassereinbruch, Leckagen', 0, 3, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.4', 'Verschmutzung, Staub, Korrosion', 'Physische Verschmutzung von IT-Systemen', 0, 4, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.5', 'Naturkatastrophen', 'Erdbeben, Sturm, Überschwemmung', 0, 5, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.6', 'Katastrophen im Umfeld', 'Industrieunfälle, Chemieunfälle in der Nachbarschaft', 0, 6, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.7', 'Großereignisse im Umfeld', 'Demonstrationen, Streiks, Terroranschläge', 0, 7, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.8', 'Ausfall oder Störung der Stromversorgung', 'Stromausfall, USV-Versagen', 0, 8, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.9', 'Ausfall oder Störung von Kommunikationsnetzen', 'Netzwerkausfall, Internetausfall, WAN-Störung', 0, 9, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.10', 'Ausfall oder Störung von Versorgungsnetzen', 'Wasser-, Gas-, Klimaanlagenausfall', 0, 10, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.11', 'Ausfall oder Störung von Dienstleistern', 'Cloud-Provider-Ausfall, Outsourcing-Partner-Ausfall', 0, 11, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.12', 'Elektromagnetische Störstrahlung', 'EMV-Probleme, Interferenzen', 0, 12, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.13', 'Abfangen kompromittierender Strahlung', 'TEMPEST, elektromagnetische Abstrahlungen', 0, 13, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.14', 'Ausspähen von Informationen / Spionage', 'Industriespionage, Social Engineering zum Informationsdiebstahl', 0, 14, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.15', 'Abhören', 'Abhören von Telefonaten, Raumgesprächen oder Datenübertragungen', 0, 15, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.16', 'Diebstahl von Geräten, Datenträgern oder Dokumenten', 'Entwendung von IT-Equipment, mobilen Geräten oder vertraulichen Unterlagen', 0, 16, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.17', 'Verlust von Geräten, Datenträgern oder Dokumenten', 'Unbeabsichtigter Verlust von IT-Equipment oder Informationsträgern', 0, 17, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.18', 'Fehlplanung oder fehlende Anpassung', 'Unzureichende Planung von IT-Systemen oder fehlende Anpassung an veränderte Anforderungen', 0, 18, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.19', 'Offenlegung schützenswerter Informationen', 'Unbeabsichtigte oder unbefugte Weitergabe vertraulicher Informationen', 0, 19, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.20', 'Informationen oder Produkte aus unzuverlässiger Quelle', 'Verwendung manipulierter oder fehlerhafter Informationen und Software', 0, 20, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.21', 'Manipulation von Hard- oder Software', 'Absichtliche Veränderung von IT-Systemen oder Programmen', 0, 21, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.22', 'Manipulation von Informationen', 'Absichtliche Verfälschung von Daten oder Dokumenten', 0, 22, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.23', 'Unbefugtes Eindringen in IT-Systeme', 'Hacking, Exploitation von Schwachstellen, unbefugter Zugriff', 0, 23, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.24', 'Zerstörung von Geräten oder Datenträgern', 'Physische Zerstörung von IT-Hardware oder Speichermedien', 0, 24, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.25', 'Ausfall von Geräten oder Systemen', 'Hardware-Defekte, Systemabstürze, technisches Versagen', 0, 25, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.26', 'Fehlfunktion von Geräten oder Systemen', 'Fehlerhafte Funktion von Hardware oder Software ohne vollständigen Ausfall', 0, 26, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.27', 'Ressourcenmangel', 'Unzureichende Personalausstattung, fehlende Kompetenzen, Budget-Mangel', 0, 27, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.28', 'Software-Schwachstellen oder -Fehler', 'Bugs, Sicherheitslücken, Design-Fehler in Software', 0, 28, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.29', 'Verstoß gegen Gesetze oder Regelungen', 'Non-Compliance mit DSGVO, NIS2, IT-Sicherheitsgesetz oder internen Richtlinien', 0, 29, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.30', 'Unberechtigte Nutzung oder Administration von Geräten und Systemen', 'Missbrauch von Admin-Rechten, Shadow-IT, unerlaubte Gerätenutzung', 0, 30, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.31', 'Fehlerhafte Nutzung oder Administration von Geräten und Systemen', 'Bedienungsfehler, Fehlkonfiguration, versehentliche Datenlöschung', 0, 31, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.32', 'Missbrauch von Berechtigungen', 'Insider-Threat: autorisierte Nutzer überschreiten ihre Befugnisse', 0, 32, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.33', 'Personalausfall', 'Abwesenheit von Schlüsselpersonal durch Krankheit, Kündigung oder Unfall', 0, 33, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.34', 'Anschlag', 'Gezielter physischer Angriff auf Gebäude, Rechenzentren oder Infrastruktur', 0, 34, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.35', 'Nötigung, Erpressung oder Korruption', 'Ransomware-Erpressung, Bestechung, Drohungen gegen Mitarbeiter', 0, 35, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.36', 'Identitätsdiebstahl', 'Übernahme fremder Identitäten für Betrug oder unbefugten Zugriff', 0, 36, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.37', 'Abstreiten von Handlungen', 'Non-Repudiation-Problem: Handlungen können nicht nachgewiesen werden', 0, 37, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.38', 'Missbrauch personenbezogener Daten', 'Zweckentfremdung, unbefugte Verarbeitung personenbezogener Daten (DSGVO-Verstoß)', 0, 38, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.39', 'Schadprogramme', 'Malware: Viren, Trojaner, Ransomware, Spyware, Rootkits, Würmer', 0, 39, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.40', 'Verhinderung von Diensten (Denial of Service)', 'DDoS-Angriffe, Ressourcenerschöpfung, Service-Überlastung', 0, 40, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.41', 'Sabotage', 'Gezielte Störung oder Zerstörung von IT-Systemen durch Insider oder Externe', 0, 41, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.42', 'Social Engineering', 'Manipulation von Menschen zur Preisgabe vertraulicher Informationen (Phishing, Pretexting, Baiting)', 0, 42, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.43', 'Einspielen von Nachrichten', 'Replay-Angriffe, Man-in-the-Middle, Session-Hijacking', 0, 43, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.44', 'Unbefugtes Eindringen in Räumlichkeiten', 'Physisches Eindringen in gesicherte Bereiche (Rechenzentrum, Serverraum)', 0, 44, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.45', 'Datenverlust', 'Unwiederbringlicher Verlust von Daten durch Löschung, Korruption oder Medienfehler', 0, 45, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.46', 'Integritätsverlust schützenswerter Informationen', 'Unbemerkte Verfälschung von Daten, die die Geschäftslogik beeinträchtigt', 0, 46, 'active'),
('c0000000-0000-0000-0000-b51e1e3e47a2', 'G 0.47', 'Schädliche Seiteneffekte IT-gestützter Angriffe', 'Kollateralschäden durch Cyberangriffe auf Dritte (Supply-Chain-Attacks)', 0, 47, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- Summary: 47 elementary threats (G 0.1 to G 0.47)

-- >>> [OP-492] translations for "bsi_itgs_elementar" — generated from sql/catalog-i18n/bsi_itgs_elementar.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('G 0.1', 'Fire', 'Feuer', 'Fire in buildings, data centres or server rooms', 'Brand in Gebäuden, Rechenzentren oder Serverräumen'),
  ('G 0.2', 'Unfavourable climatic conditions', 'Ungünstige klimatische Bedingungen', 'Extreme temperatures, humidity or dust', 'Extreme Temperaturen, Feuchtigkeit oder Staub'),
  ('G 0.3', 'Water', 'Wasser', 'Flooding, water ingress, leakages', 'Überschwemmung, Wassereinbruch, Leckagen'),
  ('G 0.4', 'Pollution, dust, corrosion', 'Verschmutzung, Staub, Korrosion', 'Physical contamination of IT systems', 'Physische Verschmutzung von IT-Systemen'),
  ('G 0.5', 'Natural disasters', 'Naturkatastrophen', 'Earthquake, storm, flooding', 'Erdbeben, Sturm, Überschwemmung'),
  ('G 0.6', 'Catastrophes in the vicinity', 'Katastrophen im Umfeld', 'Industrial accidents, chemical accidents in the neighbourhood', 'Industrieunfälle, Chemieunfälle in der Nachbarschaft'),
  ('G 0.7', 'Major events in the vicinity', 'Großereignisse im Umfeld', 'Demonstrations, strikes, terrorist attacks', 'Demonstrationen, Streiks, Terroranschläge'),
  ('G 0.8', 'Failure or disruption of the power supply', 'Ausfall oder Störung der Stromversorgung', 'Power outage, UPS failure', 'Stromausfall, USV-Versagen'),
  ('G 0.9', 'Failure or disruption of communication networks', 'Ausfall oder Störung von Kommunikationsnetzen', 'Network outage, internet outage, WAN disruption', 'Netzwerkausfall, Internetausfall, WAN-Störung'),
  ('G 0.10', 'Failure or disruption of supply networks', 'Ausfall oder Störung von Versorgungsnetzen', 'Failure of water, gas or air-conditioning supply', 'Wasser-, Gas-, Klimaanlagenausfall'),
  ('G 0.11', 'Failure or disruption of service providers', 'Ausfall oder Störung von Dienstleistern', 'Cloud provider outage, outsourcing partner outage', 'Cloud-Provider-Ausfall, Outsourcing-Partner-Ausfall'),
  ('G 0.12', 'Electromagnetic interference', 'Elektromagnetische Störstrahlung', 'EMC problems, interference', 'EMV-Probleme, Interferenzen'),
  ('G 0.13', 'Interception of compromising emissions', 'Abfangen kompromittierender Strahlung', 'TEMPEST, electromagnetic emanations', 'TEMPEST, elektromagnetische Abstrahlungen'),
  ('G 0.14', 'Interception of information / espionage', 'Ausspähen von Informationen / Spionage', 'Industrial espionage, social engineering aimed at information theft', 'Industriespionage, Social Engineering zum Informationsdiebstahl'),
  ('G 0.15', 'Eavesdropping', 'Abhören', 'Eavesdropping on telephone calls, room conversations or data transmissions', 'Abhören von Telefonaten, Raumgesprächen oder Datenübertragungen'),
  ('G 0.16', 'Theft of devices, storage media or documents', 'Diebstahl von Geräten, Datenträgern oder Dokumenten', 'Theft of IT equipment, mobile devices or confidential documents', 'Entwendung von IT-Equipment, mobilen Geräten oder vertraulichen Unterlagen'),
  ('G 0.17', 'Loss of devices, storage media or documents', 'Verlust von Geräten, Datenträgern oder Dokumenten', 'Unintentional loss of IT equipment or information carriers', 'Unbeabsichtigter Verlust von IT-Equipment oder Informationsträgern'),
  ('G 0.18', 'Poor planning or lack of adaptation', 'Fehlplanung oder fehlende Anpassung', 'Inadequate planning of IT systems or failure to adapt them to changed requirements', 'Unzureichende Planung von IT-Systemen oder fehlende Anpassung an veränderte Anforderungen'),
  ('G 0.19', 'Disclosure of sensitive information', 'Offenlegung schützenswerter Informationen', 'Unintentional or unauthorised disclosure of confidential information', 'Unbeabsichtigte oder unbefugte Weitergabe vertraulicher Informationen'),
  ('G 0.20', 'Information or products from an unreliable source', 'Informationen oder Produkte aus unzuverlässiger Quelle', 'Use of manipulated or faulty information and software', 'Verwendung manipulierter oder fehlerhafter Informationen und Software'),
  ('G 0.21', 'Manipulation of hardware or software', 'Manipulation von Hard- oder Software', 'Deliberate alteration of IT systems or programs', 'Absichtliche Veränderung von IT-Systemen oder Programmen'),
  ('G 0.22', 'Manipulation of information', 'Manipulation von Informationen', 'Deliberate falsification of data or documents', 'Absichtliche Verfälschung von Daten oder Dokumenten'),
  ('G 0.23', 'Unauthorised access to IT systems', 'Unbefugtes Eindringen in IT-Systeme', 'Hacking, exploitation of vulnerabilities, unauthorised access', 'Hacking, Exploitation von Schwachstellen, unbefugter Zugriff'),
  ('G 0.24', 'Destruction of devices or storage media', 'Zerstörung von Geräten oder Datenträgern', 'Physical destruction of IT hardware or storage media', 'Physische Zerstörung von IT-Hardware oder Speichermedien'),
  ('G 0.25', 'Failure of devices or systems', 'Ausfall von Geräten oder Systemen', 'Hardware defects, system crashes, technical failure', 'Hardware-Defekte, Systemabstürze, technisches Versagen'),
  ('G 0.26', 'Malfunction of devices or systems', 'Fehlfunktion von Geräten oder Systemen', 'Faulty operation of hardware or software without complete failure', 'Fehlerhafte Funktion von Hardware oder Software ohne vollständigen Ausfall'),
  ('G 0.27', 'Lack of resources', 'Ressourcenmangel', 'Insufficient staffing, missing skills, lack of budget', 'Unzureichende Personalausstattung, fehlende Kompetenzen, Budget-Mangel'),
  ('G 0.28', 'Software vulnerabilities or errors', 'Software-Schwachstellen oder -Fehler', 'Bugs, security holes, design flaws in software', 'Bugs, Sicherheitslücken, Design-Fehler in Software'),
  ('G 0.29', 'Violation of laws or regulations', 'Verstoß gegen Gesetze oder Regelungen', 'Non-compliance with the GDPR, NIS2, the German IT Security Act or internal policies', 'Non-Compliance mit DSGVO, NIS2, IT-Sicherheitsgesetz oder internen Richtlinien'),
  ('G 0.30', 'Unauthorised use or administration of devices and systems', 'Unberechtigte Nutzung oder Administration von Geräten und Systemen', 'Misuse of admin rights, shadow IT, unauthorised use of devices', 'Missbrauch von Admin-Rechten, Shadow-IT, unerlaubte Gerätenutzung'),
  ('G 0.31', 'Incorrect use or administration of devices and systems', 'Fehlerhafte Nutzung oder Administration von Geräten und Systemen', 'Operating errors, misconfiguration, accidental deletion of data', 'Bedienungsfehler, Fehlkonfiguration, versehentliche Datenlöschung'),
  ('G 0.32', 'Misuse of authorisations', 'Missbrauch von Berechtigungen', 'Insider threat: authorised users exceed their permissions', 'Insider-Threat: autorisierte Nutzer überschreiten ihre Befugnisse'),
  ('G 0.33', 'Shortage of personnel', 'Personalausfall', 'Absence of key personnel due to illness, resignation or accident', 'Abwesenheit von Schlüsselpersonal durch Krankheit, Kündigung oder Unfall'),
  ('G 0.34', 'Attack', 'Anschlag', 'Targeted physical attack on buildings, data centres or infrastructure', 'Gezielter physischer Angriff auf Gebäude, Rechenzentren oder Infrastruktur'),
  ('G 0.35', 'Coercion, blackmail or corruption', 'Nötigung, Erpressung oder Korruption', 'Ransomware extortion, bribery, threats against employees', 'Ransomware-Erpressung, Bestechung, Drohungen gegen Mitarbeiter'),
  ('G 0.36', 'Identity theft', 'Identitätsdiebstahl', 'Taking over other identities for fraud or unauthorised access', 'Übernahme fremder Identitäten für Betrug oder unbefugten Zugriff'),
  ('G 0.37', 'Repudiation of actions', 'Abstreiten von Handlungen', 'Non-repudiation problem: actions cannot be proven', 'Non-Repudiation-Problem: Handlungen können nicht nachgewiesen werden'),
  ('G 0.38', 'Misuse of personal data', 'Missbrauch personenbezogener Daten', 'Use for other purposes, unauthorised processing of personal data (GDPR violation)', 'Zweckentfremdung, unbefugte Verarbeitung personenbezogener Daten (DSGVO-Verstoß)'),
  ('G 0.39', 'Malware', 'Schadprogramme', 'Malware: viruses, trojans, ransomware, spyware, rootkits, worms', 'Malware: Viren, Trojaner, Ransomware, Spyware, Rootkits, Würmer'),
  ('G 0.40', 'Denial of service', 'Verhinderung von Diensten (Denial of Service)', 'DDoS attacks, resource exhaustion, service overload', 'DDoS-Angriffe, Ressourcenerschöpfung, Service-Überlastung'),
  ('G 0.41', 'Sabotage', 'Sabotage', 'Targeted disruption or destruction of IT systems by insiders or outsiders', 'Gezielte Störung oder Zerstörung von IT-Systemen durch Insider oder Externe'),
  ('G 0.42', 'Social engineering', 'Social Engineering', 'Manipulating people into disclosing confidential information (phishing, pretexting, baiting)', 'Manipulation von Menschen zur Preisgabe vertraulicher Informationen (Phishing, Pretexting, Baiting)'),
  ('G 0.43', 'Attack with specially crafted messages', 'Einspielen von Nachrichten', 'Replay attacks, man-in-the-middle, session hijacking', 'Replay-Angriffe, Man-in-the-Middle, Session-Hijacking'),
  ('G 0.44', 'Unauthorised entry to premises', 'Unbefugtes Eindringen in Räumlichkeiten', 'Physical intrusion into secured areas (data centre, server room)', 'Physisches Eindringen in gesicherte Bereiche (Rechenzentrum, Serverraum)'),
  ('G 0.45', 'Data loss', 'Datenverlust', 'Irretrievable loss of data through deletion, corruption or media failure', 'Unwiederbringlicher Verlust von Daten durch Löschung, Korruption oder Medienfehler'),
  ('G 0.46', 'Loss of integrity of sensitive information', 'Integritätsverlust schützenswerter Informationen', 'Undetected falsification of data that impairs business logic', 'Unbemerkte Verfälschung von Daten, die die Geschäftslogik beeinträchtigt'),
  ('G 0.47', 'Harmful side effects of IT-supported attacks', 'Schädliche Seiteneffekte IT-gestützter Angriffe', 'Collateral damage from cyber attacks on third parties (supply chain attacks)', 'Kollateralschäden durch Cyberangriffe auf Dritte (Supply-Chain-Attacks)')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'bsi_itgs_elementar'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
