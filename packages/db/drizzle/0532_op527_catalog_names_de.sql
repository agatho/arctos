-- 0532_op527_catalog_names_de.sql
--
-- Migration: 0532_op527_catalog_names_de
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op527-catalog-names-de
--
-- [OP-527] Catalog entries are bilingual since OP-492 (catalog_entry.name /
-- name_de), but the catalogs themselves had only `name` and `description`,
-- in English. Every framework name in the German UI — catalog browser,
-- activation, framework coverage, SoA, mappings, reports — therefore stayed
-- English ("GDPR Legal Bases", "EU NIS2 Directive", "Incident Categories").
--
--   1. `catalog`, `control_catalog` and `risk_catalog` get `name_de` and
--      `description_de` (nullable: a catalog without German text falls back
--      to the English one in the UI).
--   2. The German texts of all 55 platform catalogs, generated from
--      packages/db/sql/catalog-names-i18n.json. The catalog seeds carry the
--      same statement per catalog (fresh installs and every re-run of
--      deploy/seed-catalogs.sh); this migration covers existing instances and
--      the two catalogs only migrations create (KRI templates 0103/0519,
--      compliance calendar templates 0519).
--      The KRI template catalog's English description column held German;
--      it gets an English text.
--   3. The typed headers take the German texts from the generic catalog with
--      the same source (the key migration 0069 used).
--
-- Idempotent: every statement skips rows that already hold the target text,
-- so a second run updates nothing. On a fresh database the seed catalogs do
-- not exist yet; the seeds set their texts.


ALTER TABLE catalog
  ADD COLUMN IF NOT EXISTS name_de varchar(500),
  ADD COLUMN IF NOT EXISTS description_de text;

ALTER TABLE control_catalog
  ADD COLUMN IF NOT EXISTS name_de varchar(500),
  ADD COLUMN IF NOT EXISTS description_de text;

ALTER TABLE risk_catalog
  ADD COLUMN IF NOT EXISTS name_de varchar(500),
  ADD COLUMN IF NOT EXISTS description_de text;

COMMENT ON COLUMN catalog.name_de IS 'German name (name holds English) [OP-527]';
COMMENT ON COLUMN catalog.description_de IS 'German description (description holds English) [OP-527]';
COMMENT ON COLUMN control_catalog.name_de IS 'German name, projected from catalog by source [OP-527]';
COMMENT ON COLUMN control_catalog.description_de IS 'German description, projected from catalog by source [OP-527]';
COMMENT ON COLUMN risk_catalog.name_de IS 'German name, projected from catalog by source [OP-527]';
COMMENT ON COLUMN risk_catalog.description_de IS 'German description, projected from catalog by source [OP-527]';

-- The KRI template catalog (0103, 0517) kept its German description in the
-- English column, so the English UI showed German and the German column
-- would have repeated it. The English column gets English; the German text
-- moves to description_de below.
UPDATE catalog
SET description = 'Key risk indicators recommended by the platform for GRC programmes. Covers ERM, ISMS, DPMS, BCMS, audit and TPRM.',
    updated_at = now()
WHERE source = 'arctos_default'
  AND scope = 'platform'
  AND description IN (
    'Plattformseitig empfohlene Key-Risk-Indikatoren für GRC-Programme. Deckt ERM, ISMS, DPMS, BCMS, Audit und TPRM ab.',
    'Plattform-seitig empfohlene Key-Risk-Indikatoren fuer GRC-Programme. Deckt ERM, ISMS, DPMS, BCMS, Audit und TPRM ab.'
  );

-- German names and descriptions of the platform catalogs

UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('arctos_crisis_templates', 'Krisenszenario-Vorlagen', 'Vordefinierte Krisenszenarien für das Business Continuity Management auf Grundlage des BSI-Standards 200-4'),
  ('arctos_dd_template', 'Standard-Due-Diligence-Fragebogen', 'Standardfragebogen zur Due-Diligence-Prüfung von Lieferanten'),
  ('arctos_default', 'Standard-KRI-Vorlagen', 'Plattformseitig empfohlene Key-Risk-Indikatoren für GRC-Programme. Deckt ERM, ISMS, DPMS, BCMS, Audit und TPRM ab.'),
  ('arctos_default_calendar', 'Standardvorlagen für den Compliance-Kalender', 'Plattformseitig empfohlene wiederkehrende Compliance-Ereignisse: Managementbewertungen, Überprüfung des Auditplans, Überprüfung von DSFA, Penetrationstests, Business-Impact-Analysen und regulatorische Meldefristen.'),
  ('arctos_dpia_criteria', 'DSFA-Prüfkriterien', 'Kriterien zur Prüfung, ob nach Art. 35 DSGVO eine Datenschutz-Folgenabschätzung erforderlich ist'),
  ('arctos_incident_taxonomy', 'Vorfallkategorien', 'Taxonomie von Sicherheitsvorfällen auf Grundlage von NIST, BSI und ENISA'),
  ('arctos_lksg', 'LkSG-Risikokategorien', 'Risikokategorien nach dem Lieferkettensorgfaltspflichtengesetz (LkSG)'),
  ('bsi_c5_2020', 'BSI C5:2020 Kriterienkatalog Cloud Computing', 'Kriterienkatalog Cloud Computing C5:2020 des BSI. 124 Kriterien in 17 Bereichen zur Prüfung der Informationssicherheit von Cloud-Anbietern; Grundlage für Testate nach dem Vorbild von SOC 2 in Deutschland.'),
  ('bsi_itgs_bausteine', 'BSI IT-Grundschutz-Kompendium', 'IT-Grundschutz-Kompendium 2023 des BSI – Bausteine für das Informationssicherheitsmanagement. 10 Schichten mit Prozess-, System- und Infrastrukturbausteinen.'),
  ('bsi_itgs_elementar', 'BSI Elementargefährdungen', 'IT-Grundschutz-Kompendium des BSI – 47 Elementargefährdungen (G 0.1 bis G 0.47)'),
  ('cambridge_taxonomy_v2', 'Cambridge-Taxonomie der Geschäftsrisiken v2.0', 'Umfassende Taxonomie der Bedrohungen für den Unternehmenswert. 5 Risikoklassen mit Risikofamilien und Risikoarten.'),
  ('cdp_climate_2024', 'CDP-Fragebogen Klimawandel 2024', 'Carbon Disclosure Project: Aufbau des Fragebogens zum Klimawandel mit 12 Modulen. Über 23.000 Unternehmen weltweit legen damit Umweltdaten gegenüber Investoren offen.'),
  ('cis_controls_v8', 'CIS Critical Security Controls v8', 'CIS Controls v8 – 18 Controls mit 153 Safeguards in 3 Implementierungsgruppen (IG1/IG2/IG3)'),
  ('cmmc_v2', 'CMMC 2.0', 'Cybersecurity Maturity Model Certification 2.0 des US-Verteidigungsministeriums. Drei Stufen: Stufe 1 (grundlegend, 17 Praktiken), Stufe 2 (fortgeschritten, 110 Praktiken = NIST 800-171), Stufe 3 (Experte, 110 + erweiterte Anforderungen aus NIST 800-172).'),
  ('cobit_2019', 'COBIT 2019', 'COBIT 2019 – Governance- und Managementziele für die Unternehmens-IT. 5 Domänen mit 40 Zielen.'),
  ('coso_erm_2017', 'COSO-ERM-Rahmenwerk', 'COSO Enterprise Risk Management – Integration mit Strategie und Leistung (2017). 5 Komponenten mit 20 Grundsätzen.'),
  ('coso_icif_2013', 'COSO ICIF 2013 – Rahmenwerk für interne Kontrollen', 'Committee of Sponsoring Organizations: Internal Control – Integrated Framework (2013). 5 Komponenten mit 17 Grundsätzen für wirksame interne Kontrollsysteme.'),
  ('csa_ccm_v4', 'CSA Cloud Controls Matrix v4.0', 'Cloud Controls Matrix v4.0 der Cloud Security Alliance: 17 Kontrolldomänen und 197 Kontrollziele zur cloudspezifischen Sicherheit für IaaS, PaaS und SaaS.'),
  ('esrs_csrd', 'ESRS / CSRD', 'Europäische Standards für die Nachhaltigkeitsberichterstattung – Angabepflichten nach der Richtlinie zur Nachhaltigkeitsberichterstattung von Unternehmen (CSRD). Übergreifende Standards (ESRS 1–2), Umwelt (E1–E5), Soziales (S1–S4) und Unternehmensführung (G1).'),
  ('eu_ai_act', 'EU-KI-Verordnung', 'Verordnung (EU) 2024/1689 – Verordnung über künstliche Intelligenz. Harmonisierte Vorschriften für künstliche Intelligenz zu verbotenen Praktiken, Hochrisiko-KI-Systemen, Transparenzpflichten, KI-Modellen mit allgemeinem Verwendungszweck, Governance und Sanktionen.'),
  ('eu_cra_2024', 'EU-Cyberresilienzverordnung (CRA, 2024/2847)', 'EU-Cyberresilienzverordnung: horizontale Cybersicherheitsanforderungen an Produkte mit digitalen Elementen. Anhang I mit den grundlegenden Anforderungen und Anhang II zur Behandlung von Schwachstellen. CE-Kennzeichnung für alle Produkte mit digitalen Elementen auf dem EU-Markt ab 2027 verpflichtend.'),
  ('eu_dora', 'EU-DORA-Verordnung (2022/2554)', 'Verordnung (EU) 2022/2554 über die digitale operationale Resilienz im Finanzsektor. Harmonisierte Anforderungen an das IKT-Risikomanagement, die Meldung von Vorfällen, das Testen der Resilienz, das Management des IKT-Drittparteienrisikos und den Informationsaustausch für Finanzunternehmen.'),
  ('eu_gdpr', 'EU-DSGVO (2016/679)', 'Datenschutz-Grundverordnung – Verordnung der Europäischen Union zum Schutz personenbezogener Daten. Kapitel II bis XI zu Grundsätzen, Betroffenenrechten, Pflichten von Verantwortlichen und Auftragsverarbeitern, internationalen Datenübermittlungen und Durchsetzung.'),
  ('eu_nis2', 'NIS-2-Richtlinie (EU) 2022/2555', 'Richtlinie über Maßnahmen für ein hohes gemeinsames Cybersicherheitsniveau in der Union. Umfasst Governance, Risikomanagement, Bewältigung von Sicherheitsvorfällen, Aufrechterhaltung des Betriebs, Sicherheit der Lieferkette und Meldepflichten für wesentliche und wichtige Einrichtungen.'),
  ('eu_taxonomy_2023', 'EU-Taxonomie – nachhaltige Wirtschaftstätigkeiten', 'EU-Taxonomieverordnung: 6 Umweltziele mit technischen Bewertungskriterien, DNSH-Kriterien (keine erhebliche Beeinträchtigung) und Mindestschutz. Verpflichtend für Unternehmen, die nach der CSRD berichten.'),
  ('gdpr_art32_toms', 'Technische und organisatorische Maßnahmen (TOM)', 'Art. 32 DSGVO – Technische und organisatorische Maßnahmen, um ein dem Risiko angemessenes Schutzniveau zu gewährleisten. Kategorien nach Vertraulichkeit, Integrität, Verfügbarkeit und Belastbarkeit.'),
  ('gdpr_data_categories', 'DSGVO-Datenkategorien', 'Einteilung der Kategorien personenbezogener Daten nach der Datenschutz-Grundverordnung, einschließlich allgemeiner personenbezogener Daten (Art. 4), besonderer Kategorien (Art. 9) und Daten über strafrechtliche Verurteilungen (Art. 10).'),
  ('gdpr_legal_bases', 'DSGVO-Rechtsgrundlagen', 'Rechtmäßigkeit der Verarbeitung nach der Datenschutz-Grundverordnung – Rechtsgrundlagen für die allgemeine Verarbeitung (Art. 6), für besondere Kategorien (Art. 9) und für Übermittlungen in Drittländer (Art. 49).'),
  ('gri_standards_2021', 'GRI-Standards 2021', 'Global Reporting Initiative: universelle Standards (GRI 1–3) und themenspezifische Standards (Serien 200–400). Die weltweit am häufigsten verwendeten Standards für die Nachhaltigkeitsberichterstattung.'),
  ('hipaa_security', 'HIPAA Security Rule', 'HIPAA Security Rule der USA (45 CFR Part 164, Subpart C). Gilt für elektronische geschützte Gesundheitsdaten (ePHI) bei Covered Entities und Business Associates. 18 Standards zu administrativen, physischen und technischen Schutzmaßnahmen.'),
  ('idw_ps', 'IDW Prüfungsstandards (PS 980/981/982/983, PH 1/2016)', 'IDW Prüfungsstandards für Compliance-Management-, Risikomanagement-, interne Kontroll- und interne Revisionssysteme sowie der IDW Praxishinweis zu Tax-Compliance-Management-Systemen.'),
  ('iec_62443', 'IEC 62443 OT-/ICS-Sicherheit', 'Normenreihe IEC/ISA 62443 zur Sicherheit industrieller Automatisierungs- und Steuerungssysteme. Enthält die 7 grundlegenden Anforderungen sowie die meistzitierten System- und Komponentenanforderungen.'),
  ('iia_standards_2024', 'IIA Globale Standards für die Interne Revision 2024', 'Globale Standards für die Interne Revision (GIAS) 2024 – 5 Bereiche mit 23 Standards sowie themenbezogene Anforderungen an die berufliche Praxis der Internen Revision.'),
  ('isae3402_soc2', 'ISAE 3402 / SOC 2 Trust Services Criteria', 'Trust Services Criteria für Berichte nach SOC 2 und ISAE 3402. 5 Kategorien: Sicherheit (Common Criteria), Verfügbarkeit, Verarbeitungsintegrität, Vertraulichkeit und Datenschutz.'),
  ('iso27002_2022', 'ISO/IEC 27002:2022', 'Informationssicherheit, Cybersicherheit und Datenschutz – Informationssicherheitsmaßnahmen. 93 Maßnahmen in 4 Themen.'),
  ('iso_22301_2019', 'ISO 22301:2019', 'Sicherheit und Resilienz – Business-Continuity-Managementsysteme – Anforderungen. Abschnitte 4 bis 10 mit den Anforderungen an Einführung, Aufrechterhaltung und Verbesserung eines BCMS.'),
  ('iso_27001_2022_annex_a', 'ISO/IEC 27001:2022 Anhang A', 'Normativer Anhang A der ISO/IEC 27001:2022 als Referenz der Maßnahmen. 93 Maßnahmen in 4 Themen für die Erklärung zur Anwendbarkeit (SoA). Abgestimmt auf ISO/IEC 27002:2022.'),
  ('iso_27005_2022_threats', 'ISO/IEC 27005:2022 Bedrohungskatalog', 'Bedrohungsbeispiele aus ISO/IEC 27005:2022 Anhang A'),
  ('iso_27005_2022_vulnerabilities', 'ISO/IEC 27005:2022 Schwachstellenkatalog', 'Schwachstellenbeispiele aus ISO/IEC 27005:2022 Anhang D'),
  ('iso_27017_2015', 'ISO/IEC 27017:2015 Cloud-Sicherheit', 'Leitfaden für Informationssicherheitsmaßnahmen für Cloud-Dienste auf Grundlage von ISO/IEC 27002. Enthält 7 cloudspezifische Zusatzmaßnahmen (CLD) sowie Umsetzungshinweise für die Cloud zu den Maßnahmen der ISO 27002.'),
  ('iso_27018_2019', 'ISO/IEC 27018:2019 Schutz personenbezogener Daten in der Cloud', 'Leitfaden zum Schutz personenbezogener Daten (PII) in öffentlichen Clouds, die als Auftragsverarbeiter tätig sind. Ergänzt ISO 27002 um 25 Pflichten für Cloud-Auftragsverarbeiter.'),
  ('iso_27019_2017', 'ISO/IEC 27019:2017 Energieversorgung', 'Branchenspezifische Informationssicherheitsmaßnahmen für die Energieversorgung. Ergänzt ISO 27002 um 11 ENR-Maßnahmen und Hinweise zu Prozessleitsystemen.'),
  ('iso_27701_2019', 'ISO/IEC 27701:2019 PIMS', 'Erweiterung der ISO 27001/27002 um ein Datenschutz-Informationsmanagementsystem (PIMS). Enthält Erweiterungen des Managementsystems und 50 Datenschutzmaßnahmen (32 für Verantwortliche, 18 für Auftragsverarbeiter).'),
  ('iso_42001_2023', 'ISO/IEC 42001:2023 KI-Managementsystem', 'Anforderungen an ein KI-Managementsystem und Maßnahmen nach Anhang A. Ergänzendes Managementsystem zu ISO 27001 für Organisationen, die KI-Systeme entwickeln, bereitstellen oder nutzen. 38 Maßnahmen in 9 Kategorien.'),
  ('issb_ifrs_s1_s2', 'IFRS S1 & S2 – ISSB-Nachhaltigkeitsstandards', 'International Sustainability Standards Board: IFRS S1 (allgemeine Anforderungen) und IFRS S2 (klimabezogene Angaben). Anzuwenden ab Januar 2024.'),
  ('mitre_attack_enterprise', 'MITRE ATT&CK Enterprise', 'MITRE ATT&CK Enterprise Framework – Taktiken, Techniken und Erkenntnisse über Angreifer (Adversarial Tactics, Techniques, and Common Knowledge) für Unternehmens-IT-Umgebungen'),
  ('nist_800_171_r3', 'NIST SP 800-171 Rev. 3 / CMMC 2.0', 'NIST Special Publication 800-171 Rev. 3 – Sicherheitsanforderungen zum Schutz von Controlled Unclassified Information (CUI) in nicht bundesstaatlichen Systemen und Organisationen. 1:1 abgestimmt auf CMMC 2.0 Stufe 2. 17 Familien, 110 Anforderungen.'),
  ('nist_800_53_r5', 'NIST SP 800-53 Rev. 5', 'NIST Special Publication 800-53 Revision 5: Sicherheits- und Datenschutzmaßnahmen für Informationssysteme und Organisationen. 20 Maßnahmenfamilien zu Zugriff, Protokollierung, Sensibilisierung, Konfiguration, Notfallvorsorge, Identifizierung, Reaktion auf Vorfälle, Wartung, Datenträgern, physischer Sicherheit, Planung, Personal, Risikobewertung, Systemdiensten, Kommunikation, Integrität, Lieferkette und Datenschutz.'),
  ('nist_csf_2', 'NIST Cybersecurity Framework 2.0', 'NIST CSF 2.0 – 6 Funktionen, 22 Kategorien und 106 Unterkategorien für das Management von Cybersicherheitsrisiken.'),
  ('owasp_asvs', 'OWASP ASVS 4.0.3', 'OWASP Application Security Verification Standard – 14 Kapitel mit Anforderungen zur Sicherheitsverifizierung für Entwurf, Entwicklung und Test moderner Webanwendungen. Drei Verifizierungsstufen (L1, L2, L3).'),
  ('pci_dss_v4', 'PCI DSS v4.0.1', 'Payment Card Industry Data Security Standard v4.0.1: 12 Anforderungen zu sicheren Netzwerken, Schutz von Karteninhaberdaten, Schwachstellenmanagement, Zugriffskontrolle, Überwachung und Informationssicherheitsrichtlinie.'),
  ('swift_cscf_v2024', 'SWIFT CSCF v2024', 'SWIFT Customer Security Controls Framework v2024: 32 Kontrollen (24 verpflichtende und 8 empfohlene) in 7 Kontrollzielen. Jährliche Selbstbestätigung für alle SWIFT-Nutzer verpflichtend.'),
  ('tcfd_2017', 'TCFD-Empfehlungen', 'Task Force on Climate-Related Financial Disclosures: 4 Säulen (Governance, Strategie, Risikomanagement, Kennzahlen und Ziele) mit 11 Empfehlungen. Weltweit verbreitet und in die ISSB-Standards übernommen.'),
  ('vda_isa_tisax', 'TISAX / VDA ISA 6.0', 'VDA Information Security Assessment (ISA) 6.0 – Prüfkatalog für die TISAX-Zertifizierung in der Automobilindustrie'),
  ('wef_global_risks', 'WEF Globale Risiken 2025', 'Global Risks Report des Weltwirtschaftsforums – die wichtigsten globalen Risiken nach Kategorie')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);

-- Typed headers: project the German texts by source

UPDATE control_catalog AS t
SET name_de = c.name_de,
    description_de = c.description_de,
    updated_at = now()
FROM catalog AS c
WHERE c.source = t.source
  AND c.scope = 'platform'
  AND c.name_de IS NOT NULL
  AND (t.name_de, t.description_de)
      IS DISTINCT FROM (c.name_de, c.description_de);

UPDATE risk_catalog AS t
SET name_de = c.name_de,
    description_de = c.description_de,
    updated_at = now()
FROM catalog AS c
WHERE c.source = t.source
  AND c.scope = 'platform'
  AND c.name_de IS NOT NULL
  AND (t.name_de, t.description_de)
      IS DISTINCT FROM (c.name_de, c.description_de);
