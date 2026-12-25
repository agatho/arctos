-- ============================================================================
-- ARCTOS Seed: ISAE 3402 / SOC 2 Trust Services Criteria
-- Source: AICPA Trust Services Criteria (2017, updated 2022) / IAASB ISAE 3402
-- 5 Trust Service Categories → Criteria → Points of Focus
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-50c200000000',
  'ISAE 3402 / SOC 2 Trust Services Criteria',
  'Trust Services Criteria for SOC 2 / ISAE 3402 reporting. 5 categories: Security (Common Criteria), Availability, Processing Integrity, Confidentiality, and Privacy.',
  'control', 'platform', 'isae3402_soc2', '2022', true, '{audit,tprm}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "isae3402_soc2" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('isae3402_soc2', 'ISAE 3402 / SOC 2 Trust Services Criteria', 'Trust Services Criteria für Berichte nach SOC 2 und ISAE 3402. 5 Kategorien: Sicherheit (Common Criteria), Verfügbarkeit, Verarbeitungsintegrität, Vertraulichkeit und Datenschutz.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- CC: Common Criteria (Security) — CC1 through CC9
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-50c200000000', 'CC', 'Common Criteria (Security)', 'The foundational security criteria that apply to all SOC 2 engagements. Organized into 9 series covering control environment through change management.', 0, 100, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC1', 'Control Environment', 'Criteria on the organisation''s foundation for internal control: the norms, processes and structures that shape how control is carried out everywhere in the entity.', 1, 101, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC1.1', 'COSO Principle 1: Demonstrates Commitment to Integrity and Ethical Values', 'Leadership sets and lives a clear tone on honesty and ethical behaviour, and the organisation expects the same commitment from its people.', 2, 1011, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC1.2', 'COSO Principle 2: Exercises Oversight Responsibility', 'The board stays independent of management and actively supervises how internal control is designed and operated.', 2, 1012, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC1.3', 'COSO Principle 3: Establishes Structure, Authority, and Responsibility', 'Under board oversight, management defines the organisational structure, reporting lines, and the authorities and responsibilities needed to pursue objectives.', 2, 1013, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC1.4', 'COSO Principle 4: Demonstrates Commitment to Competence', 'The organisation attracts, develops and keeps people with the skills and competence their roles require.', 2, 1014, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC1.5', 'COSO Principle 5: Enforces Accountability', 'People are held responsible for the internal control duties assigned to them, with accountability enforced through the organisation''s structures.', 2, 1015, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-50c200000000', 'CC2', 'Communication and Information', 'Criteria on how information needed for internal control to work is shared inside the organisation and with outside parties.', 1, 102, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC2.1', 'COSO Principle 13: Uses Relevant Information', 'The organisation collects or produces information that is relevant and of good quality and uses it so internal control can operate.', 2, 1021, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC2.2', 'COSO Principle 14: Communicates Internally', 'Information about internal control, including its objectives and who is responsible for what, is shared within the organisation.', 2, 1022, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC2.3', 'COSO Principle 15: Communicates Externally', 'The organisation exchanges information with external parties on matters that affect how internal control works.', 2, 1023, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-50c200000000', 'CC3', 'Risk Assessment', 'Criteria on how the organisation recognises and evaluates risks that could prevent it from reaching its objectives.', 1, 103, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC3.1', 'COSO Principle 6: Specifies Suitable Objectives', 'Objectives are stated clearly enough that the risks threatening them can be identified and evaluated.', 2, 1031, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC3.2', 'COSO Principle 7: Identifies and Analyzes Risk', 'Risks to the organisation''s objectives are identified and analysed, and the analysis is used to decide how each risk will be handled.', 2, 1032, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC3.3', 'COSO Principle 8: Assesses Fraud Risk', 'When assessing risks to its objectives, the organisation explicitly takes the possibility of fraud into account.', 2, 1033, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC3.4', 'COSO Principle 9: Identifies and Analyzes Significant Change', 'The organisation spots and evaluates changes, internal or external, that could materially affect its system of internal control.', 2, 1034, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-50c200000000', 'CC4', 'Monitoring Activities', 'Criteria on continuous and periodic reviews that check whether each part of internal control exists and works as intended.', 1, 104, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC4.1', 'COSO Principle 16: Selects and Develops Ongoing and Separate Evaluations', 'Ongoing monitoring, separate reviews or both are chosen, built and carried out to confirm the components of internal control are in place and operating.', 2, 1041, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC4.2', 'COSO Principle 17: Evaluates and Communicates Deficiencies', 'Control weaknesses are assessed and reported promptly to the people responsible for putting them right.', 2, 1042, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-50c200000000', 'CC5', 'Control Activities', 'Criteria on the policies, procedures and resulting actions that make sure management''s instructions for reducing risk are actually followed.', 1, 105, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC5.1', 'COSO Principle 10: Selects and Develops Control Activities', 'The organisation chooses and builds control activities that help bring risks to its objectives down to acceptable levels.', 2, 1051, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC5.2', 'COSO Principle 11: Selects and Develops General Controls over Technology', 'General IT controls over technology are selected and developed so that technology supports, rather than endangers, the achievement of objectives.', 2, 1052, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC5.3', 'COSO Principle 12: Deploys through Policies and Procedures', 'Control activities are put into practice through policies stating what is expected and procedures that carry those policies out.', 2, 1053, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-50c200000000', 'CC6', 'Logical and Physical Access Controls', 'Criteria on limiting logical and physical access to the system to authorised users and guarding it against unauthorised access.', 1, 106, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC7', 'System Operations', 'Criteria on spotting and monitoring unusual activity in system operations and deciding which events must be handled as security incidents.', 1, 107, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC8', 'Change Management', 'Criteria on governing changes to infrastructure, data, software and procedures so that unauthorised changes are prevented.', 1, 108, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'CC9', 'Risk Mitigation', 'Criteria on choosing and building activities that mitigate risk, including controls over vendors and business partners.', 1, 109, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- A: Availability
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-50c200000000', 'A', 'Availability', 'Trust services category about keeping the system available for operation and use to the extent promised or agreed.', 0, 200, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'A1', 'System Availability', 'Additional criteria for availability: capacity management, environmental protection, backup and recovery, and testing of recovery so that availability commitments can be met.', 1, 201, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'A1.1', 'Current Processing Capacity', 'The organisation tracks and evaluates how much processing capacity system components use and have, so that demand can be managed and capacity added when needed.', 2, 2011, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'A1.2', 'Environmental Protections', 'Environmental safeguards, supporting software, data backups and recovery infrastructure are authorised, designed or acquired, put in place, run, maintained and monitored.', 2, 2012, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'A1.3', 'Recovery Testing', 'The procedures in the recovery plan are tested to confirm the system can be restored in line with the organisation''s objectives.', 2, 2013, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- PI: Processing Integrity
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-50c200000000', 'PI', 'Processing Integrity', 'Trust services category about system processing being complete, valid, accurate, timely and authorised so the organisation''s objectives are met.', 0, 300, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'PI1', 'Processing Completeness, Accuracy, and Timeliness', 'Additional criteria for processing integrity: policies and procedures that keep inputs, processing and outputs complete, accurate, timely and authorised.', 1, 301, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'PI1.1', 'Input Processing', 'Policies and procedures govern system inputs so that data entering processing is complete, correct and received on time.', 2, 3011, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'PI1.2', 'System Processing', 'Policies and procedures make sure the system processes data completely, validly, correctly, on time and only as authorised.', 2, 3012, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'PI1.3', 'Output Processing', 'Policies and procedures make sure what the system produces is complete, correct and delivered on time.', 2, 3013, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'PI1.4', 'Error and Exception Handling', 'Policies and procedures define what counts as an error or exception and how such cases are detected and dealt with.', 2, 3014, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- C: Confidentiality
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-50c200000000', 'C', 'Confidentiality', 'Trust services category about protecting information classified as confidential in line with commitments and agreements.', 0, 400, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'C1', 'Confidential Information Protection', 'Additional criteria for confidentiality: confidential information is recognised, kept safe and handled so the organisation''s confidentiality objectives are met.', 1, 401, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'C1.1', 'Identification of Confidential Information', 'The organisation recognises which information is confidential, keeps it protected and sets how long it is to be retained.', 2, 4011, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'C1.2', 'Disposal of Confidential Information', 'Confidential information is destroyed or disposed of in a way that keeps the organisation''s confidentiality objectives intact.', 2, 4012, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- P: Privacy
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-50c200000000', 'P', 'Privacy', 'Trust services category about handling personal information across its life cycle, from collection and use to retention, disclosure and disposal, in line with the organisation''s objectives.', 0, 500, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'P1', 'Notice and Communication of Objectives', 'Data subjects are told how the organisation handles their personal information, so privacy objectives are supported by transparent notice.', 1, 501, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'P2', 'Choice and Consent', 'Data subjects learn what choices they have about how their personal information is collected, used, kept, shared and disposed of, and the organisation obtains their consent.', 1, 502, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'P3', 'Collection', 'Personal information is gathered only for the purposes stated in the privacy notice.', 1, 503, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'P4', 'Use, Retention, and Disposal', 'Use and retention of personal information stay within the purposes given in the notice, and the information is disposed of once it is no longer required.', 1, 504, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'P5', 'Access', 'Data subjects can see the personal information held about them and ask for it to be corrected, with a mechanism for obtaining consent for changes.', 1, 505, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'P6', 'Disclosure and Notification', 'Personal information goes to third parties only with the data subject''s consent, and data subjects are informed about incidents and breaches affecting them.', 1, 506, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'P7', 'Quality', 'The organisation keeps personal information correct, current, complete and relevant to the privacy objectives it pursues.', 1, 507, 'active'),
('c0000000-0000-0000-0000-50c200000000', 'P8', 'Monitoring and Enforcement', 'Compliance with privacy policies and procedures is monitored, and there is a process for handling privacy complaints and disputes.', 1, 508, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "isae3402_soc2" — generated from sql/catalog-i18n/isae3402_soc2.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('CC', NULL, 'Allgemeine Kriterien (Sicherheit)', NULL, 'Grundlegende Sicherheitskriterien, die für alle SOC-2-Prüfungen gelten; gegliedert in neun Serien vom Kontrollumfeld bis zum Änderungsmanagement.'),
  ('CC1', NULL, 'Kontrollumfeld', NULL, 'Kriterien zu Standards, Prozessen und Strukturen, auf denen die interne Kontrolle in der gesamten Organisation aufbaut.'),
  ('CC2', NULL, 'Kommunikation und Information', NULL, 'Kriterien zur internen und externen Weitergabe der Informationen, die für das Funktionieren der internen Kontrolle nötig sind.'),
  ('CC3', NULL, 'Risikobeurteilung', NULL, 'Kriterien zum Verfahren, mit dem Risiken für die Zielerreichung erkannt und beurteilt werden.'),
  ('CC4', NULL, 'Überwachungsaktivitäten', NULL, 'Kriterien zu laufenden und gesonderten Beurteilungen, mit denen festgestellt wird, ob die Komponenten der internen Kontrolle vorhanden sind und funktionieren.'),
  ('CC5', NULL, 'Kontrollaktivitäten', NULL, 'Kriterien zu Maßnahmen aus Richtlinien und Verfahren, die sicherstellen, dass Vorgaben der Geschäftsleitung zur Risikominderung umgesetzt werden.'),
  ('CC6', NULL, 'Logische und physische Zugangskontrollen', NULL, 'Kriterien zur Beschränkung des logischen und physischen Zugangs zum System und zum Schutz vor unbefugtem Zugriff.'),
  ('CC7', NULL, 'Systembetrieb', NULL, 'Kriterien zur Erkennung und Überwachung von Auffälligkeiten im Systembetrieb und zur Beurteilung, ob diese als Sicherheitsereignisse oder Sicherheitsvorfälle zu behandeln sind.'),
  ('CC8', NULL, 'Änderungsmanagement', NULL, 'Kriterien zur Steuerung von Änderungen an Infrastruktur, Daten, Software und Verfahren, um das Risiko unautorisierter Änderungen zu senken.'),
  ('CC9', NULL, 'Risikominderung', NULL, 'Kriterien zur Auswahl und Entwicklung risikomindernder Maßnahmen, einschließlich Kontrollen gegenüber Dienstleistern und Geschäftspartnern.'),
  ('A', NULL, 'Verfügbarkeit', NULL, 'Das System steht für Betrieb und Nutzung im zugesagten oder vereinbarten Umfang zur Verfügung.'),
  ('A1', NULL, 'Systemverfügbarkeit', NULL, 'Die Organisation pflegt, überwacht und beurteilt die aktuelle Verarbeitungskapazität und Auslastung der Systemkomponenten, um den Kapazitätsbedarf zu steuern und bei Bedarf zusätzliche Kapazität bereitzustellen.'),
  ('PI', NULL, 'Verarbeitungsintegrität', NULL, 'Die Systemverarbeitung erfolgt vollständig, gültig, richtig, zeitgerecht und autorisiert, sodass die Ziele der Organisation erreicht werden.'),
  ('PI1', NULL, 'Vollständigkeit, Richtigkeit und Zeitnähe der Verarbeitung', NULL, 'Die Organisation regelt die Systemverarbeitung durch Richtlinien und Verfahren, damit Eingaben, Verarbeitung und Ausgaben vollständig, richtig, zeitgerecht und autorisiert sind.'),
  ('C', NULL, 'Vertraulichkeit', NULL, 'Als vertraulich eingestufte Informationen werden im zugesagten oder vereinbarten Umfang geschützt.'),
  ('C1', NULL, 'Schutz vertraulicher Informationen', NULL, 'Die Organisation erkennt und verwaltet vertrauliche Informationen so, dass ihre Vertraulichkeitsziele erreicht werden.'),
  ('P', NULL, 'Datenschutz', NULL, 'Personenbezogene Daten werden so erhoben, genutzt, aufbewahrt, offengelegt und entsorgt, dass die Ziele der Organisation erreicht werden.'),
  ('P1', NULL, 'Information über Datenschutzpraktiken', NULL, 'Die Organisation informiert betroffene Personen über ihre Datenschutzpraktiken, um ihre Datenschutzziele zu erreichen.'),
  ('P2', NULL, 'Wahlmöglichkeiten und Einwilligung', NULL, 'Die Organisation informiert über Wahlmöglichkeiten bei Erhebung, Nutzung, Aufbewahrung, Offenlegung und Entsorgung personenbezogener Daten und holt Einwilligungen ein.'),
  ('P3', NULL, 'Erhebung', NULL, 'Die Organisation erhebt personenbezogene Daten nur für die in der Datenschutzinformation genannten Zwecke.'),
  ('P4', NULL, 'Nutzung, Aufbewahrung und Entsorgung', NULL, 'Die Organisation beschränkt Nutzung und Aufbewahrung personenbezogener Daten auf die mitgeteilten Zwecke und entsorgt sie, sobald sie nicht mehr benötigt werden.'),
  ('P5', NULL, 'Auskunft und Berichtigung', NULL, 'Die Organisation ermöglicht betroffenen Personen den Zugang zu ihren personenbezogenen Daten zur Einsicht und Berichtigung, einschließlich eines Verfahrens zur Einholung der Zustimmung zu Änderungen.'),
  ('P6', NULL, 'Offenlegung und Benachrichtigung', NULL, 'Die Organisation gibt personenbezogene Daten nur mit Einwilligung der betroffenen Person an Dritte weiter und benachrichtigt Betroffene über Vorfälle und Datenschutzverletzungen.'),
  ('P7', NULL, 'Datenqualität', NULL, 'Die Organisation erhebt und pflegt richtige, aktuelle, vollständige und relevante personenbezogene Daten, um ihre Datenschutzziele zu erreichen.'),
  ('P8', NULL, 'Überwachung und Durchsetzung', NULL, 'Die Organisation überwacht die Einhaltung ihrer Datenschutzrichtlinien und -verfahren und verfügt über Verfahren für datenschutzbezogene Beschwerden und Streitfälle.'),
  ('CC1.1', NULL, 'COSO-Prinzip 1: Bekenntnis zu Integrität und ethischen Werten', NULL, 'Die Organisation zeigt, dass sie sich Integrität und ethischen Werten verpflichtet fühlt.'),
  ('CC1.2', NULL, 'COSO-Prinzip 2: Wahrnehmung der Aufsichtsverantwortung', NULL, 'Das Aufsichtsorgan ist von der Geschäftsleitung unabhängig und nimmt seine Überwachungsaufgabe wahr.'),
  ('CC1.3', NULL, 'COSO-Prinzip 3: Festlegung von Strukturen, Befugnissen und Verantwortlichkeiten', NULL, 'Die Geschäftsleitung schafft Strukturen und Berichtswege und legt angemessene Befugnisse und Verantwortlichkeiten fest.'),
  ('CC1.4', NULL, 'COSO-Prinzip 4: Bekenntnis zu fachlicher Kompetenz', NULL, 'Die Organisation zeigt ihr Engagement, kompetente Mitarbeitende zu gewinnen, zu entwickeln und zu halten.'),
  ('CC1.5', NULL, 'COSO-Prinzip 5: Durchsetzung der Verantwortlichkeit', NULL, 'Die Organisation zieht Personen für ihre Aufgaben im Rahmen der internen Kontrolle zur Verantwortung.'),
  ('CC2.1', NULL, 'COSO-Prinzip 13: Nutzung relevanter Informationen', NULL, 'Die Organisation beschafft oder erzeugt relevante, qualitativ hochwertige Informationen und nutzt sie zur Unterstützung der internen Kontrolle.'),
  ('CC2.2', NULL, 'COSO-Prinzip 14: Interne Kommunikation', NULL, 'Die Organisation kommuniziert intern die nötigen Informationen, einschließlich Zielen und Verantwortlichkeiten für die interne Kontrolle.'),
  ('CC2.3', NULL, 'COSO-Prinzip 15: Externe Kommunikation', NULL, 'Die Organisation tauscht sich mit externen Parteien über Sachverhalte aus, die das Funktionieren der internen Kontrolle betreffen.'),
  ('CC3.1', NULL, 'COSO-Prinzip 6: Festlegung geeigneter Ziele', NULL, 'Die Organisation formuliert ihre Ziele so klar, dass Risiken erkannt und beurteilt werden können.'),
  ('CC3.2', NULL, 'COSO-Prinzip 7: Identifikation und Analyse von Risiken', NULL, 'Die Organisation erkennt Risiken für ihre Zielerreichung und analysiert sie als Grundlage für deren Steuerung.'),
  ('CC3.3', NULL, 'COSO-Prinzip 8: Beurteilung von Betrugsrisiken', NULL, 'Die Organisation bezieht bei der Risikobeurteilung die Möglichkeit von Betrug (Fraud) mit ein.'),
  ('CC3.4', NULL, 'COSO-Prinzip 9: Identifikation und Analyse wesentlicher Veränderungen', NULL, 'Die Organisation erkennt und beurteilt Veränderungen, die das interne Kontrollsystem erheblich beeinflussen könnten.'),
  ('CC4.1', NULL, 'COSO-Prinzip 16: Laufende und gesonderte Beurteilungen', NULL, 'Die Organisation wählt laufende und/oder gesonderte Beurteilungen aus, entwickelt und führt sie durch, um festzustellen, ob die Komponenten der internen Kontrolle vorhanden sind und funktionieren.'),
  ('CC4.2', NULL, 'COSO-Prinzip 17: Beurteilung und Kommunikation von Mängeln', NULL, 'Die Organisation bewertet Mängel der internen Kontrolle und meldet sie zeitnah an die für Korrekturmaßnahmen Verantwortlichen.'),
  ('CC5.1', NULL, 'COSO-Prinzip 10: Auswahl und Entwicklung von Kontrollaktivitäten', NULL, 'Die Organisation wählt Kontrollaktivitäten aus und entwickelt sie, die zur Minderung von Risiken für die Zielerreichung beitragen.'),
  ('CC5.2', NULL, 'COSO-Prinzip 11: Auswahl und Entwicklung genereller IT-Kontrollen', NULL, 'Die Organisation wählt generelle Kontrollaktivitäten für die eingesetzte Technologie aus und entwickelt sie, um die Zielerreichung zu unterstützen.'),
  ('CC5.3', NULL, 'COSO-Prinzip 12: Umsetzung durch Richtlinien und Verfahren', NULL, 'Die Organisation setzt Kontrollaktivitäten über Richtlinien, die Erwartungen festlegen, und Verfahren, die diese Richtlinien umsetzen, in die Praxis um.'),
  ('A1.1', NULL, 'Aktuelle Verarbeitungskapazität', NULL, 'Die Organisation pflegt, überwacht und beurteilt die aktuelle Verarbeitungskapazität und Auslastung der Systemkomponenten, um den Kapazitätsbedarf zu steuern.'),
  ('A1.2', NULL, 'Umgebungsschutz', NULL, 'Die Organisation genehmigt, gestaltet, entwickelt oder beschafft, implementiert, betreibt, pflegt und überwacht Schutzeinrichtungen gegen Umgebungseinflüsse, Software, Datensicherungsprozesse und Wiederherstellungsinfrastruktur.'),
  ('A1.3', NULL, 'Wiederherstellungstests', NULL, 'Die Organisation testet die Verfahren des Wiederherstellungsplans, die die Systemwiederherstellung unterstützen.'),
  ('PI1.1', NULL, 'Eingabeverarbeitung', NULL, 'Die Organisation regelt durch Richtlinien und Verfahren die Vollständigkeit, Richtigkeit und Zeitnähe von Eingaben.'),
  ('PI1.2', NULL, 'Systemverarbeitung', NULL, 'Die Organisation stellt durch Richtlinien und Verfahren sicher, dass die Verarbeitung vollständig, gültig, richtig, zeitgerecht und autorisiert erfolgt.'),
  ('PI1.3', NULL, 'Ausgabeverarbeitung', NULL, 'Die Organisation stellt durch Richtlinien und Verfahren die Vollständigkeit, Richtigkeit und Zeitnähe von Ausgaben sicher.'),
  ('PI1.4', NULL, 'Fehler- und Ausnahmebehandlung', NULL, 'Die Organisation regelt durch Richtlinien und Verfahren, wie Fehler und Ausnahmen definiert, erkannt und behandelt werden.'),
  ('C1.1', NULL, 'Identifikation vertraulicher Informationen', NULL, 'Die Organisation erkennt und verwaltet vertrauliche Informationen und legt deren Aufbewahrungsfrist fest.'),
  ('C1.2', NULL, 'Entsorgung vertraulicher Informationen', NULL, 'Die Organisation entsorgt vertrauliche Informationen so, dass ihre Vertraulichkeitsziele erreicht werden.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'isae3402_soc2'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
