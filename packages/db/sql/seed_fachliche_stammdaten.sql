-- ============================================================================
-- ARCTOS Seed: platform reference catalogs (domain reference data)
--   1. Incident categories          arctos_incident_taxonomy  (ISMS)
--   2. Crisis scenario templates    arctos_crisis_templates   (BCMS)
--   3. Due diligence questionnaire  arctos_dd_template        (TPRM)
--   4. LkSG risk categories         arctos_lksg               (TPRM)
--   5. DPIA screening criteria      arctos_dpia_criteria      (DPMS)
--
-- [OP-525] Bilingual, and applied to every tenant.
--
-- The platform convention (seed_catalog_gdpr_legal_bases.sql, OP-492) is
-- English in catalog.name / description and catalog_entry.name /
-- description, German in catalog_entry.name_de / description_de. This file
-- used to write German into the English columns and left name_de empty.
--
-- The file is idempotent AND corrective: every INSERT is an upsert keyed by
-- the catalog id or by (catalog_id, code) that rewrites the text columns when
-- they differ, so a database seeded from the old German-only version gets the
-- bilingual texts in place. Entry ids are kept, so references to the entries
-- stay valid. Rows that already carry the target text are skipped, so a
-- second run writes nothing.
--
-- It is applied by deploy/seed-catalogs.sh (every tenant database, from
-- deploy/update-all.sh and deploy/create-tenant.sh) and by the demo seed
-- runners. Migration 0068 set target_modules for these catalogs, but on a
-- fresh database the migrations run before the seeds, so the catalog rows
-- carry target_modules themselves.
-- ============================================================================

-- ============================================================================
-- 1. Incident categories (Sprint 5a, I-NEW-11)
-- Based on NIST SP 800-61, BSI IT-Grundschutz and the ENISA taxonomy
-- ============================================================================
INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES ('c0000000-0000-0000-0000-14c1de47ca75', 'Incident Categories', 'Taxonomy of security incidents based on NIST, BSI and ENISA', 'reference', 'platform', 'arctos_incident_taxonomy', '1.0', true, '{isms}')
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description,
    target_modules = EXCLUDED.target_modules,
    updated_at = now()
WHERE (catalog.name, catalog.description, catalog.target_modules)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.description, EXCLUDED.target_modules);

-- >>> [OP-527] German name of catalog "arctos_incident_taxonomy" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('arctos_incident_taxonomy', 'Vorfallkategorien', 'Taxonomie von Sicherheitsvorfällen auf Grundlage von NIST, BSI und ENISA')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, name_de, description, description_de, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-01', 'Malware', 'Malware / Schadprogramme', 'Ransomware, trojans, viruses, worms, spyware, rootkits', 'Ransomware, Trojaner, Viren, Würmer, Spyware, Rootkits', 0, 1, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-02', 'Phishing and social engineering', 'Phishing / Social Engineering', 'Spear phishing, vishing, pretexting, baiting, CEO fraud', 'Spear-Phishing, Vishing, Pretexting, Baiting, CEO-Fraud', 0, 2, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-03', 'Unauthorised access', 'Unbefugter Zugriff', 'Account compromise, brute force, credential stuffing, privilege escalation', 'Account-Kompromittierung, Brute-Force, Credential Stuffing, Rechteausweitung', 0, 3, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-04', 'Denial of service (DoS/DDoS)', 'Überlastungsangriff (DoS/DDoS)', 'Volumetric attacks, protocol attacks, application-layer attacks', 'Volumetrische Angriffe, Protokollangriffe, Angriffe auf Anwendungsebene', 0, 4, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-05', 'Data loss or data leak', 'Datenverlust / Datenleck', 'Unintended disclosure, misdirected transmission, cloud misconfiguration', 'Unbeabsichtigte Offenlegung, Fehlversand, Cloud-Fehlkonfiguration', 0, 5, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-06', 'Insider threat', 'Insider-Bedrohung', 'Malicious insiders, negligent behaviour, sabotage by employees', 'Böswillige Insider, fahrlässiges Verhalten, Sabotage durch Mitarbeitende', 0, 6, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-07', 'Web application attack', 'Angriff auf Webanwendungen', 'SQL injection, XSS, CSRF, malicious file upload, API abuse', 'SQL-Injection, XSS, CSRF, schädlicher Datei-Upload, API-Missbrauch', 0, 7, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-08', 'Supply chain attack', 'Supply-Chain-Angriff', 'Compromise of third-party software or services', 'Kompromittierung von Software oder Diensten von Drittanbietern', 0, 8, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-09', 'Physical security incident', 'Physischer Sicherheitsvorfall', 'Break-in, theft of devices, tampering with hardware', 'Einbruch, Diebstahl von Geräten, Manipulation von Hardware', 0, 9, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-10', 'Cryptographic incident', 'Kryptografischer Vorfall', 'Certificate compromise, key leak, protocol downgrade', 'Kompromittierung von Zertifikaten, Offenlegung von Schlüsseln, Protokoll-Downgrade', 0, 10, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-11', 'Misconfiguration', 'Konfigurationsfehler', 'Misconfigured systems, open ports, default credentials', 'Fehlkonfiguration von Systemen, offene Ports, Standard-Zugangsdaten', 0, 11, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-12', 'System failure or loss of availability', 'Systemausfall / Verfügbarkeit', 'Hardware fault, software error, infrastructure outage (without an attack)', 'Hardware-Defekt, Softwarefehler, Infrastruktur-Ausfall (ohne Angriff)', 0, 12, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-13', 'Personal data breach', 'Datenschutzvorfall', 'Notification duty under the GDPR, unlawful processing, infringement of data subject rights', 'Meldepflicht nach DSGVO, unrechtmäßige Verarbeitung, Verletzung von Betroffenenrechten', 0, 13, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-14', 'Compliance violation', 'Compliance-Verstoß', 'Regulatory violations (NIS2, PCI DSS, SOX), policy violations', 'Regulatorische Verstöße (NIS2, PCI DSS, SOX), Verstöße gegen Richtlinien', 0, 14, 'active'),
('c0000000-0000-0000-0000-14c1de47ca75', 'IC-15', 'Other', 'Sonstiges', 'Incidents that fit no other category', 'Nicht kategorisierbare Vorfälle', 0, 15, 'active')
ON CONFLICT (catalog_id, code) DO UPDATE
SET name = EXCLUDED.name,
    name_de = EXCLUDED.name_de,
    description = EXCLUDED.description,
    description_de = EXCLUDED.description_de
WHERE (catalog_entry.name, catalog_entry.name_de, catalog_entry.description, catalog_entry.description_de)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.name_de, EXCLUDED.description, EXCLUDED.description_de);

-- ============================================================================
-- 2. Crisis scenario templates (Sprint 6)
-- Based on BSI Standard 200-4, ISO 22301 and common enterprise scenarios
-- ============================================================================
INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES ('c0000000-0000-0000-0000-c215155ce420', 'Crisis Scenario Templates', 'Predefined crisis scenarios for business continuity management based on BSI Standard 200-4', 'reference', 'platform', 'arctos_crisis_templates', '1.0', true, '{bcms}')
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description,
    target_modules = EXCLUDED.target_modules,
    updated_at = now()
WHERE (catalog.name, catalog.description, catalog.target_modules)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.description, EXCLUDED.target_modules);

-- >>> [OP-527] German name of catalog "arctos_crisis_templates" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('arctos_crisis_templates', 'Krisenszenario-Vorlagen', 'Vordefinierte Krisenszenarien für das Business Continuity Management auf Grundlage des BSI-Standards 200-4')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, name_de, description, description_de, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-c215155ce420', 'CS-01', 'Cyber attack (ransomware)', 'Cyberangriff (Ransomware)',
 'Ransomware encrypts critical systems. Affects: IT infrastructure, databases, ERP. Escalation: level 3. Expected duration: 3-14 days. Immediate actions: isolate the network, check the backup status, convene the crisis team, inform the BSI and the Federal Criminal Police Office (BKA).',
 'Verschlüsselung kritischer Systeme durch Ransomware. Betrifft: IT-Infrastruktur, Datenbanken, ERP. Eskalation: Stufe 3. Erwartete Dauer: 3–14 Tage. Sofortmaßnahmen: Netzwerk isolieren, Backup-Status prüfen, Krisenstab einberufen, BSI/BKA informieren.', 0, 1, 'active'),
('c0000000-0000-0000-0000-c215155ce420', 'CS-02', 'Total outage of the data centre', 'IT-Totalausfall Rechenzentrum',
 'Complete failure of the primary data centre (power, cooling, hardware). Affects: all IT services. Escalation: level 3. Expected duration: 4-48 hours. Immediate actions: activate the disaster recovery site, start emergency communication, contact suppliers.',
 'Vollständiger Ausfall des primären Rechenzentrums (Strom, Kühlung, Hardware). Betrifft: alle IT-Dienste. Eskalation: Stufe 3. Erwartete Dauer: 4–48 Stunden. Sofortmaßnahmen: Ausweichrechenzentrum aktivieren, Notfallkommunikation starten, Lieferanten kontaktieren.', 0, 2, 'active'),
('c0000000-0000-0000-0000-c215155ce420', 'CS-03', 'Pandemic or staff shortage', 'Pandemie / Personalmangel',
 'Large-scale absence of staff (more than 30%) due to a pandemic or other causes. Affects: all business processes. Escalation: level 2-3. Expected duration: weeks to months. Immediate actions: enable remote work, prioritise essential processes, apply deputy arrangements.',
 'Großflächiger Ausfall von Personal (mehr als 30 %) durch eine Pandemie oder andere Ursachen. Betrifft: alle Geschäftsprozesse. Eskalation: Stufe 2–3. Erwartete Dauer: Wochen bis Monate. Sofortmaßnahmen: Remote-Arbeit aktivieren, wesentliche Prozesse priorisieren, Stellvertreterregelungen anwenden.', 0, 3, 'active'),
('c0000000-0000-0000-0000-c215155ce420', 'CS-04', 'Supply chain disruption', 'Lieferkettenunterbrechung',
 'Failure of a critical supplier or shortage of key components. Affects: production, logistics. Escalation: level 2. Expected duration: days to weeks. Immediate actions: activate alternative suppliers, check inventory, communicate with customers.',
 'Ausfall eines kritischen Lieferanten oder Engpass bei Schlüsselkomponenten. Betrifft: Produktion, Logistik. Eskalation: Stufe 2. Erwartete Dauer: Tage bis Wochen. Sofortmaßnahmen: alternative Lieferanten aktivieren, Lagerbestände prüfen, Kundenkommunikation.', 0, 4, 'active'),
('c0000000-0000-0000-0000-c215155ce420', 'CS-05', 'Natural disaster or building damage', 'Naturkatastrophe / Gebäudeschaden',
 'Flood, storm, fire or earthquake that damages buildings. Affects: physical infrastructure, employee safety. Escalation: level 3-4. Immediate actions: evacuate, call the emergency numbers, move to the alternative site, notify the insurer.',
 'Überschwemmung, Sturm, Brand oder Erdbeben mit Gebäudeschaden. Betrifft: physische Infrastruktur, Sicherheit der Mitarbeitenden. Eskalation: Stufe 3–4. Sofortmaßnahmen: Evakuierung, Notrufnummern, Ausweichstandort, Versicherung informieren.', 0, 5, 'active'),
('c0000000-0000-0000-0000-c215155ce420', 'CS-06', 'Large-scale personal data breach', 'Datenschutzverletzung (groß)',
 'Compromise of the personal data of more than 10,000 data subjects. Affects: data protection, reputation, regulatory standing. Escalation: level 2-3. Notification to the supervisory authority within 72 hours (Art. 33 GDPR). Immediate actions: inform the data protection officer, contain the cause, prepare the notification, inform the data subjects.',
 'Kompromittierung personenbezogener Daten von mehr als 10.000 Betroffenen. Betrifft: Datenschutz, Reputation, Regulierung. Eskalation: Stufe 2–3. Meldung an die Aufsichtsbehörde binnen 72 Stunden (Art. 33 DSGVO). Sofortmaßnahmen: Datenschutzbeauftragte informieren, Ursache eingrenzen, Meldung vorbereiten, Betroffene benachrichtigen.', 0, 6, 'active')
ON CONFLICT (catalog_id, code) DO UPDATE
SET name = EXCLUDED.name,
    name_de = EXCLUDED.name_de,
    description = EXCLUDED.description,
    description_de = EXCLUDED.description_de
WHERE (catalog_entry.name, catalog_entry.name_de, catalog_entry.description, catalog_entry.description_de)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.name_de, EXCLUDED.description, EXCLUDED.description_de);

-- ============================================================================
-- 3. Due diligence questionnaire template (Sprint 9)
-- Standard supplier assessment questions for TPRM
-- ============================================================================
INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES ('c0000000-0000-0000-0000-dd00e5710420', 'Standard Due Diligence Questionnaire', 'Standard due diligence questionnaire for supplier assessment', 'reference', 'platform', 'arctos_dd_template', '1.0', true, '{tprm}')
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description,
    target_modules = EXCLUDED.target_modules,
    updated_at = now()
WHERE (catalog.name, catalog.description, catalog.target_modules)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.description, EXCLUDED.target_modules);

-- >>> [OP-527] German name of catalog "arctos_dd_template" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('arctos_dd_template', 'Standard-Due-Diligence-Fragebogen', 'Standardfragebogen zur Due-Diligence-Prüfung von Lieferanten')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, name_de, description, description_de, level, sort_order, status) VALUES
-- Information security
('c0000000-0000-0000-0000-dd00e5710420', 'DD-IS', 'Information security', 'Informationssicherheit', 'Questions on the supplier''s IT and information security', 'Fragen zur IT- und Informationssicherheit des Lieferanten', 0, 100, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-IS-01', 'Are you certified to ISO 27001 or an equivalent standard?', 'Sind Sie nach ISO 27001 oder vergleichbar zertifiziert?', 'Certification, SOC 2, BSI IT-Grundschutz certificate', 'Zertifizierung, SOC 2, Zertifikat nach BSI IT-Grundschutz', 1, 101, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-IS-02', 'Do you operate a documented ISMS?', 'Verfügen Sie über ein dokumentiertes ISMS?', 'Policies, responsibilities, risk management', 'Richtlinien, Verantwortlichkeiten, Risikomanagement', 1, 102, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-IS-03', 'How is your access control organised?', 'Wie ist Ihre Zugriffskontrolle organisiert?', 'MFA, authorisation concept, privileged access management', 'MFA, Berechtigungskonzept, Privileged Access Management', 1, 103, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-IS-04', 'How do you manage vulnerabilities?', 'Wie handhaben Sie das Schwachstellenmanagement?', 'Patch frequency, vulnerability scanning, penetration tests', 'Patch-Frequenz, Schwachstellenscans, Penetrationstests', 1, 104, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-IS-05', 'Do you have an incident response plan?', 'Verfügen Sie über einen Incident-Response-Plan?', 'Notification deadlines, escalation, communication to the customer', 'Meldefristen, Eskalation, Kommunikation an den Auftraggeber', 1, 105, 'active'),
-- Data protection
('c0000000-0000-0000-0000-dd00e5710420', 'DD-DP', 'Data protection', 'Datenschutz', 'Questions on GDPR compliance and data processing', 'Fragen zur DSGVO-Konformität und Datenverarbeitung', 0, 200, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-DP-01', 'Is a data processing agreement (DPA) in place?', 'Liegt ein Auftragsverarbeitungsvertrag (AVV) vor?', 'Art. 28 GDPR, standard contractual clauses for third countries', 'Art. 28 DSGVO, Standardvertragsklauseln bei Drittländern', 1, 201, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-DP-02', 'Where is the data processed and stored?', 'Wo werden die Daten verarbeitet und gespeichert?', 'EU/EEA, third country, sub-processors', 'EU/EWR, Drittland, Unterauftragsverarbeiter', 1, 202, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-DP-03', 'How do you safeguard the rights of data subjects?', 'Wie gewährleisten Sie die Rechte der Betroffenen?', 'Access, erasure, data portability', 'Auskunft, Löschung, Datenübertragbarkeit', 1, 203, 'active'),
-- Business continuity
('c0000000-0000-0000-0000-dd00e5710420', 'DD-BC', 'Business continuity', 'Geschäftskontinuität', 'Questions on business continuity and disaster recovery', 'Fragen zur Geschäftskontinuität und Notfallwiederherstellung', 0, 300, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-BC-01', 'Do you have a business continuity plan?', 'Verfügen Sie über einen Notfallplan zur Geschäftsfortführung?', 'BIA, BCP, disaster recovery plans, backup strategies', 'BIA, BCP, Wiederanlaufpläne, Backup-Strategien', 1, 301, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-BC-02', 'How often do you test your contingency plans?', 'Wie oft testen Sie Ihre Notfallpläne?', 'Exercise frequency, type (tabletop, functional, simulation)', 'Übungsfrequenz, Art (Planspiel, Funktionstest, Simulation)', 1, 302, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-BC-03', 'What are your RTO and RPO targets?', 'Was sind Ihre RTO-/RPO-Ziele?', 'Recovery time and recovery point objectives, SLA commitments', 'Wiederanlaufzeit und maximal tolerierbarer Datenverlust, SLA-Zusagen', 1, 303, 'active'),
-- Financial stability
('c0000000-0000-0000-0000-dd00e5710420', 'DD-FI', 'Financial stability', 'Finanzielle Stabilität', 'Questions on financial capacity', 'Fragen zur finanziellen Leistungsfähigkeit', 0, 400, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-FI-01', 'What is your current credit rating?', 'Wie ist Ihre aktuelle Bonität / Kreditwürdigkeit?', 'Rating agency or credit reference agency report', 'Bewertung einer Ratingagentur oder Auskunftei', 1, 401, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-FI-02', 'Do you hold professional liability insurance?', 'Verfügen Sie über eine Berufshaftpflichtversicherung?', 'Sum insured, cyber insurance', 'Deckungssumme, Cyber-Versicherung', 1, 402, 'active'),
-- Compliance
('c0000000-0000-0000-0000-dd00e5710420', 'DD-CO', 'Compliance and governance', 'Compliance und Unternehmensführung', 'Questions on regulatory compliance', 'Fragen zur Einhaltung regulatorischer Vorgaben', 0, 500, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-CO-01', 'Do you have a code of conduct?', 'Haben Sie einen Verhaltenskodex?', 'Ethics policy, anti-corruption policy', 'Ethikrichtlinie, Antikorruptionsrichtlinie', 1, 501, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-CO-02', 'Do you operate a whistleblowing system?', 'Verfügen Sie über ein Hinweisgebersystem?', 'Reporting channel, anonymity', 'Meldekanal, Anonymität', 1, 502, 'active'),
-- Geopolitical
('c0000000-0000-0000-0000-dd00e5710420', 'DD-GP', 'Geopolitical risk', 'Geopolitisches Risiko', 'Questions on location and geopolitical risks', 'Fragen zu Standort- und geopolitischen Risiken', 0, 600, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-GP-01', 'In which countries do you have sites?', 'In welchen Ländern haben Sie Standorte?', 'Sanctions list screening, political stability', 'Prüfung gegen Sanktionslisten, politische Stabilität', 1, 601, 'active'),
('c0000000-0000-0000-0000-dd00e5710420', 'DD-GP-02', 'Are you subject to the US CLOUD Act or comparable legislation?', 'Unterliegen Sie dem US CLOUD Act oder vergleichbaren Regelungen?', 'Risk of data access by foreign authorities', 'Risiko des Datenzugriffs durch ausländische Behörden', 1, 602, 'active')
ON CONFLICT (catalog_id, code) DO UPDATE
SET name = EXCLUDED.name,
    name_de = EXCLUDED.name_de,
    description = EXCLUDED.description,
    description_de = EXCLUDED.description_de
WHERE (catalog_entry.name, catalog_entry.name_de, catalog_entry.description, catalog_entry.description_de)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.name_de, EXCLUDED.description, EXCLUDED.description_de);

-- ============================================================================
-- 4. LkSG risk categories (Sprint 9, German Supply Chain Due Diligence Act)
-- Human rights risks: section 2(2) LkSG; environment-related risks: section
-- 2(3) LkSG (Minamata, Stockholm and Basel Conventions) and the
-- environmental harm covered by section 2(2) no. 9 LkSG
-- ============================================================================
INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES ('c0000000-0000-0000-0000-1a5921540a75', 'LkSG Risk Categories', 'Risk categories under the German Supply Chain Due Diligence Act (LkSG)', 'reference', 'platform', 'arctos_lksg', '1.0', true, '{tprm}')
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description,
    target_modules = EXCLUDED.target_modules,
    updated_at = now()
WHERE (catalog.name, catalog.description, catalog.target_modules)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.description, EXCLUDED.target_modules);

-- >>> [OP-527] German name of catalog "arctos_lksg" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('arctos_lksg', 'LkSG-Risikokategorien', 'Risikokategorien nach dem Lieferkettensorgfaltspflichtengesetz (LkSG)')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, name_de, description, description_de, level, sort_order, status) VALUES
-- Human rights (section 2(2) LkSG)
('c0000000-0000-0000-0000-1a5921540a75', 'LK-HR', 'Human rights risks', 'Menschenrechtsrisiken', 'Risks relating to internationally recognised human rights (section 2(2) LkSG)', 'Risiken bezüglich international anerkannter Menschenrechte (§ 2 Abs. 2 LkSG)', 0, 100, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-HR-01', 'Child labour', 'Kinderarbeit', 'Employment of children below the minimum age and the worst forms of child labour (ILO Conventions No. 138 and No. 182)', 'Beschäftigung von Kindern unter dem Mindestalter und schlimmste Formen der Kinderarbeit (ILO-Übereinkommen Nr. 138 und Nr. 182)', 1, 101, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-HR-02', 'Forced labour', 'Zwangsarbeit', 'Any form of forced or compulsory labour, including slavery (ILO Conventions No. 29 and No. 105)', 'Jede Form von Zwangs- oder Pflichtarbeit einschließlich Sklaverei (ILO-Übereinkommen Nr. 29 und Nr. 105)', 1, 102, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-HR-03', 'Occupational health and safety', 'Arbeitsschutz', 'Disregard of occupational health and safety obligations, unsafe working conditions', 'Missachtung von Arbeitsschutzpflichten, unsichere Arbeitsbedingungen', 1, 103, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-HR-04', 'Freedom of association', 'Vereinigungsfreiheit', 'Restriction of the freedom of association and of the right to collective bargaining (ILO Conventions No. 87 and No. 98)', 'Einschränkung der Koalitionsfreiheit und des Rechts auf Kollektivverhandlungen (ILO-Übereinkommen Nr. 87 und Nr. 98)', 1, 104, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-HR-05', 'Discrimination', 'Diskriminierung', 'Unequal treatment in employment, for example on the grounds of national or ethnic origin, sex or religion', 'Ungleichbehandlung in der Beschäftigung, etwa aufgrund nationaler oder ethnischer Abstammung, des Geschlechts oder der Religion', 1, 105, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-HR-06', 'Fair wages', 'Entlohnung', 'Withholding of an adequate wage (at least the minimum wage set by applicable law)', 'Vorenthalten eines angemessenen Lohns (mindestens des nach anwendbarem Recht festgelegten Mindestlohns)', 1, 106, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-HR-07', 'Land grabbing', 'Landraub', 'Unlawful forced eviction or unlawful taking of land, forests or waters that secure a person''s livelihood', 'Widerrechtliche Zwangsräumung oder widerrechtlicher Entzug von Land, Wäldern oder Gewässern, die die Lebensgrundlage einer Person sichern', 1, 107, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-HR-08', 'Security forces', 'Einsatz von Sicherheitskräften', 'Use of private or public security forces that cause torture, inhuman treatment or harm to life and limb', 'Einsatz privater oder öffentlicher Sicherheitskräfte, die Folter, unmenschliche Behandlung oder Verletzungen von Leib und Leben verursachen', 1, 108, 'active'),
-- Environment (section 2(3) LkSG and section 2(2) no. 9 LkSG)
('c0000000-0000-0000-0000-1a5921540a75', 'LK-ENV', 'Environmental risks', 'Umweltrisiken', 'Risks relating to environmental standards (Minamata, Stockholm and Basel Conventions) and environmental harm that affects people (section 2(2) no. 9 and section 2(3) LkSG)', 'Risiken bezüglich Umweltstandards (Minamata-, Stockholmer und Basler Übereinkommen) und Umweltschäden, die Menschen beeinträchtigen (§ 2 Abs. 2 Nr. 9 und § 2 Abs. 3 LkSG)', 0, 200, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-ENV-01', 'Mercury (Minamata Convention)', 'Quecksilber (Minamata-Übereinkommen)', 'Use of mercury in products or processes contrary to the Minamata Convention', 'Verwendung von Quecksilber in Produkten oder Prozessen entgegen dem Minamata-Übereinkommen', 1, 201, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-ENV-02', 'Persistent organic pollutants (Stockholm Convention)', 'Persistente organische Schadstoffe (Stockholmer Übereinkommen)', 'Production or use of persistent organic pollutants contrary to the Stockholm Convention', 'Herstellung oder Verwendung persistenter organischer Schadstoffe entgegen dem Stockholmer Übereinkommen', 1, 202, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-ENV-03', 'Hazardous waste (Basel Convention)', 'Gefährliche Abfälle (Basler Übereinkommen)', 'Export or disposal of hazardous waste contrary to the Basel Convention', 'Ausfuhr oder Entsorgung gefährlicher Abfälle entgegen dem Basler Übereinkommen', 1, 203, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-ENV-04', 'Water pollution', 'Wasserverschmutzung', 'Significant contamination of waters by production processes', 'Erhebliche Verunreinigung von Gewässern durch Produktionsprozesse', 1, 204, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-ENV-05', 'Soil pollution', 'Bodenverschmutzung', 'Contamination of soil by chemicals or waste', 'Kontaminierung von Böden durch Chemikalien oder Abfälle', 1, 205, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-ENV-06', 'Air pollution', 'Luftverschmutzung', 'Excessive emissions contrary to local regulation or WHO guideline values', 'Übermäßige Emissionen entgegen lokaler Regulierung oder WHO-Richtwerten', 1, 206, 'active'),
('c0000000-0000-0000-0000-1a5921540a75', 'LK-ENV-07', 'Excessive water consumption', 'Übermäßiger Wasserverbrauch', 'Water abstraction that endangers the local water supply', 'Wasserentnahme, die die lokale Wasserversorgung gefährdet', 1, 207, 'active')
ON CONFLICT (catalog_id, code) DO UPDATE
SET name = EXCLUDED.name,
    name_de = EXCLUDED.name_de,
    description = EXCLUDED.description,
    description_de = EXCLUDED.description_de
WHERE (catalog_entry.name, catalog_entry.name_de, catalog_entry.description, catalog_entry.description_de)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.name_de, EXCLUDED.description, EXCLUDED.description_de);

-- ============================================================================
-- 5. DPIA screening criteria (Sprint 7: Art. 35(1) and (3) GDPR and the
-- criteria of the Article 29 Working Party guidelines on DPIA, WP 248 rev.01)
-- ============================================================================
INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES ('c0000000-0000-0000-0000-d91a14d1ca72', 'DPIA Screening Criteria', 'Criteria for determining whether a data protection impact assessment is required under Art. 35 GDPR', 'reference', 'platform', 'arctos_dpia_criteria', '1.0', true, '{dpms}')
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description,
    target_modules = EXCLUDED.target_modules,
    updated_at = now()
WHERE (catalog.name, catalog.description, catalog.target_modules)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.description, EXCLUDED.target_modules);

-- >>> [OP-527] German name of catalog "arctos_dpia_criteria" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('arctos_dpia_criteria', 'DSFA-Prüfkriterien', 'Kriterien zur Prüfung, ob nach Art. 35 DSGVO eine Datenschutz-Folgenabschätzung erforderlich ist')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, name_de, description, description_de, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-d91a14d1ca72', 'DPIA-01', 'Automated decision-making (profiling)', 'Automatisierte Einzelentscheidungen (Profiling)', 'Art. 35(3)(a) GDPR: systematic and extensive evaluation of personal aspects of natural persons, including profiling, on which decisions are based that produce legal effects or similarly significant effects', 'Art. 35 Abs. 3 lit. a DSGVO: systematische und umfassende Bewertung persönlicher Aspekte natürlicher Personen einschließlich Profiling, die als Grundlage für Entscheidungen mit Rechtswirkung oder ähnlich erheblicher Wirkung dient', 0, 1, 'active'),
('c0000000-0000-0000-0000-d91a14d1ca72', 'DPIA-02', 'Large-scale processing of special categories', 'Umfangreiche Verarbeitung besonderer Kategorien', 'Art. 35(3)(b) GDPR: processing on a large scale of special categories of personal data (Art. 9(1)) or of personal data relating to criminal convictions and offences (Art. 10)', 'Art. 35 Abs. 3 lit. b DSGVO: umfangreiche Verarbeitung besonderer Kategorien personenbezogener Daten (Art. 9 Abs. 1) oder von Daten über strafrechtliche Verurteilungen und Straftaten (Art. 10)', 0, 2, 'active'),
('c0000000-0000-0000-0000-d91a14d1ca72', 'DPIA-03', 'Systematic monitoring of public areas', 'Systematische Überwachung öffentlicher Bereiche', 'Art. 35(3)(c) GDPR: systematic monitoring of a publicly accessible area on a large scale (for example video surveillance)', 'Art. 35 Abs. 3 lit. c DSGVO: systematische umfangreiche Überwachung öffentlich zugänglicher Bereiche (z. B. Videoüberwachung)', 0, 3, 'active'),
('c0000000-0000-0000-0000-d91a14d1ca72', 'DPIA-04', 'New technologies', 'Neue Technologien', 'Use of new technologies (AI, biometrics, IoT) that may result in a high risk to data subjects', 'Einsatz neuer Technologien (KI, Biometrie, IoT), die ein hohes Risiko für Betroffene bergen können', 0, 4, 'active'),
('c0000000-0000-0000-0000-d91a14d1ca72', 'DPIA-05', 'Scoring or evaluation', 'Scoring / Bewertung', 'Evaluation or scoring of persons (creditworthiness, work performance, health, behaviour)', 'Bewertung oder Einstufung von Personen (Kreditwürdigkeit, Arbeitsleistung, Gesundheit, Verhalten)', 0, 5, 'active'),
('c0000000-0000-0000-0000-d91a14d1ca72', 'DPIA-06', 'Matching or combining datasets', 'Umfangreiche Datenzusammenführung', 'Combining datasets from different sources in a way that exceeds the reasonable expectations of the data subjects', 'Zusammenführung von Datensätzen aus verschiedenen Quellen, die über die vernünftigen Erwartungen der Betroffenen hinausgeht', 0, 6, 'active'),
('c0000000-0000-0000-0000-d91a14d1ca72', 'DPIA-07', 'Processing data of vulnerable persons', 'Verarbeitung vulnerabler Gruppen', 'Processing of data concerning vulnerable persons (minors, employees, patients, asylum seekers)', 'Verarbeitung von Daten schutzbedürftiger Personen (Minderjährige, Beschäftigte, Patientinnen und Patienten, Asylsuchende)', 0, 7, 'active'),
('c0000000-0000-0000-0000-d91a14d1ca72', 'DPIA-08', 'Innovative use of biometric data', 'Innovative Nutzung biometrischer Daten', 'Processing of biometric data for the purpose of uniquely identifying a natural person', 'Verarbeitung biometrischer Daten zur eindeutigen Identifizierung natürlicher Personen', 0, 8, 'active'),
('c0000000-0000-0000-0000-d91a14d1ca72', 'DPIA-09', 'Transfers to third countries', 'Datenübermittlung in Drittländer', 'Transfer of personal data to countries without an adequate level of data protection', 'Übermittlung personenbezogener Daten in Länder ohne angemessenes Datenschutzniveau', 0, 9, 'active')
ON CONFLICT (catalog_id, code) DO UPDATE
SET name = EXCLUDED.name,
    name_de = EXCLUDED.name_de,
    description = EXCLUDED.description,
    description_de = EXCLUDED.description_de
WHERE (catalog_entry.name, catalog_entry.name_de, catalog_entry.description, catalog_entry.description_de)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.name_de, EXCLUDED.description, EXCLUDED.description_de);

-- ============================================================================
-- Hierarchy: questions under their DD section, LkSG risks under their group.
-- Only rows whose parent differs are written, so a re-run changes nothing.
-- ============================================================================
UPDATE catalog_entry AS child
SET parent_entry_id = parent.id
FROM catalog_entry AS parent
WHERE child.catalog_id IN ('c0000000-0000-0000-0000-dd00e5710420', 'c0000000-0000-0000-0000-1a5921540a75')
  AND parent.catalog_id = child.catalog_id
  AND child.level = 1
  AND parent.level = 0
  AND child.code LIKE parent.code || '-%'
  AND child.parent_entry_id IS DISTINCT FROM parent.id;

-- ============================================================================
-- Summary:
-- Incident categories: 15 entries (IC-01 to IC-15)
-- Crisis scenarios: 6 templates (CS-01 to CS-06)
-- DD questionnaire: 6 sections + 17 questions = 23 entries
-- LkSG: 2 groups + 15 risk categories = 17 entries
-- DPIA criteria: 9 entries
-- Total: 70 entries in 5 catalogs
-- ============================================================================
