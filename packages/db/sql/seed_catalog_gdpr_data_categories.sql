-- ============================================================================
-- ARCTOS Seed: GDPR Data Categories Catalog
-- Source: GDPR Art. 4, Art. 9, Art. 10 — Personal Data Categories
-- Structure: Category Groups (Level 0) -> Specific categories (Level 1)
-- Target Modules: dpms
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-da7a00000000',
  'GDPR Data Categories',
  'Classification of personal data categories under the General Data Protection Regulation, including standard personal data (Art. 4), special categories (Art. 9), and criminal records (Art. 10).',
  'reference', 'platform', 'gdpr_data_categories', '2018', true, '{dpms}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "gdpr_data_categories" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('gdpr_data_categories', 'DSGVO-Datenkategorien', 'Einteilung der Kategorien personenbezogener Daten nach der Datenschutz-Grundverordnung, einschließlich allgemeiner personenbezogener Daten (Art. 4), besonderer Kategorien (Art. 9) und Daten über strafrechtliche Verurteilungen (Art. 10).')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- DC-PID: Personal Identification Data
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-da7a00000000', 'DC-PID', 'Personal Identification Data', 'Data that directly identifies a natural person', 0, 100, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-PID.01', 'Full name', 'First name, last name, maiden name, aliases', 1, 101, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-PID.02', 'Residential address', 'Street address, city, postal code, country of residence', 1, 102, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-PID.03', 'Date of birth', 'Date and place of birth', 1, 103, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-PID.04', 'National identification numbers', 'Government-issued ID numbers (e.g. national ID, passport number, social security number)', 1, 104, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-PID.05', 'Photographs and images', 'Photographs, video recordings, and other visual representations of a person', 1, 105, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- DC-CON: Contact Data
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-da7a00000000', 'DC-CON', 'Contact Data', 'Data used to contact or communicate with a natural person', 0, 200, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-CON.01', 'Email address', 'Personal and professional email addresses', 1, 201, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-CON.02', 'Phone number', 'Mobile, landline, and fax numbers', 1, 202, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-CON.03', 'Postal address', 'Mailing address for correspondence', 1, 203, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- DC-EMP: Employment Data
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-da7a00000000', 'DC-EMP', 'Employment Data', 'Data relating to a person''s employment and professional activities', 0, 300, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-EMP.01', 'Job title and role', 'Current and previous job titles, department, organizational role', 1, 301, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-EMP.02', 'Employer information', 'Name and address of current and previous employers', 1, 302, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-EMP.03', 'Salary and compensation', 'Salary, bonuses, benefits, pension contributions', 1, 303, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-EMP.04', 'Work history', 'Employment history, performance reviews, disciplinary records', 1, 304, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-EMP.05', 'Employment contracts', 'Terms of employment, contractual obligations, termination records', 1, 305, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- DC-FIN: Financial Data
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-da7a00000000', 'DC-FIN', 'Financial Data', 'Data relating to a person''s financial situation and transactions', 0, 400, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-FIN.01', 'Bank account details', 'Bank name, IBAN, BIC, account numbers', 1, 401, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-FIN.02', 'Credit information', 'Credit scores, credit history, creditworthiness assessments', 1, 402, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-FIN.03', 'Payment data', 'Credit card numbers, payment transaction records, billing information', 1, 403, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-FIN.04', 'Tax identification', 'Tax ID numbers, tax returns, tax-related correspondence', 1, 404, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- DC-HEA: Health Data (Art. 9 GDPR — Special Category)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-da7a00000000', 'DC-HEA', 'Health Data (Art. 9)', 'Special category: data concerning the physical or mental health of a natural person, including the provision of health care services', 0, 500, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-HEA.01', 'Medical records', 'Diagnoses, treatment records, medical history, prescriptions', 1, 501, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-HEA.02', 'Disability information', 'Physical or mental disability status, degree of disability, accommodation needs', 1, 502, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-HEA.03', 'Health insurance data', 'Health insurance provider, policy numbers, claims history', 1, 503, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-HEA.04', 'Genetic data', 'Data relating to the inherited or acquired genetic characteristics of a natural person (Art. 4(13) GDPR)', 1, 504, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- DC-BIO: Biometric Data (Art. 9 GDPR — Special Category)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-da7a00000000', 'DC-BIO', 'Biometric Data (Art. 9)', 'Special category: biometric data processed for the purpose of uniquely identifying a natural person (Art. 4(14) GDPR)', 0, 600, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-BIO.01', 'Fingerprints', 'Fingerprint scans and templates used for identification', 1, 601, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-BIO.02', 'Facial recognition data', 'Facial geometry data, facial recognition templates', 1, 602, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-BIO.03', 'Iris scans', 'Iris pattern data used for biometric identification', 1, 603, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- DC-ART9: Other Art. 9 Special Categories
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-da7a00000000', 'DC-RAC', 'Racial or Ethnic Origin (Art. 9)', 'Special category: data revealing racial or ethnic origin', 0, 700, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-POL', 'Political Opinions (Art. 9)', 'Special category: data revealing political opinions or political party membership', 0, 800, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-REL', 'Religious or Philosophical Beliefs (Art. 9)', 'Special category: data revealing religious or philosophical beliefs', 0, 900, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-TRU', 'Trade Union Membership (Art. 9)', 'Special category: data revealing trade union membership', 0, 1000, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-SEX', 'Sexual Orientation (Art. 9)', 'Special category: data concerning a natural person''s sex life or sexual orientation', 0, 1100, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- DC-CRM: Criminal Records (Art. 10 GDPR)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-da7a00000000', 'DC-CRM', 'Criminal Records (Art. 10)', 'Data relating to criminal convictions and offences, may only be processed under the control of official authority or when authorized by Union or Member State law (Art. 10 GDPR)', 0, 1200, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- DC-OID: Online Identifiers
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-da7a00000000', 'DC-OID', 'Online Identifiers', 'Data relating to a person''s online presence and digital identity (Recital 30 GDPR)', 0, 1300, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-OID.01', 'IP addresses', 'IPv4 and IPv6 addresses assigned to user devices', 1, 1301, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-OID.02', 'Cookies and tracking identifiers', 'Cookie IDs, advertising IDs, browser fingerprints', 1, 1302, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-OID.03', 'Device identifiers', 'IMEI, MAC addresses, device serial numbers, hardware IDs', 1, 1303, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-OID.04', 'Location data', 'GPS coordinates, cell tower data, Wi-Fi-based location, geolocation history', 1, 1304, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- DC-BEH: Behavioral Data
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-da7a00000000', 'DC-BEH', 'Behavioral Data', 'Data relating to a person''s behavior, preferences, and habits', 0, 1400, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-BEH.01', 'Browsing history', 'Websites visited, search queries, page views, click patterns', 1, 1401, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-BEH.02', 'Purchase history', 'Products and services purchased, transaction amounts, purchase dates', 1, 1402, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-BEH.03', 'Preferences and interests', 'User preferences, stated interests, profile settings, marketing segments', 1, 1403, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- DC-COM: Communication Data
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-da7a00000000', 'DC-COM', 'Communication Data', 'Data relating to a person''s communications', 0, 1500, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-COM.01', 'Email content', 'Content of sent and received emails, attachments', 1, 1501, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-COM.02', 'Call records', 'Phone call metadata, call duration, caller/callee information', 1, 1502, 'active'),
('c0000000-0000-0000-0000-da7a00000000', 'DC-COM.03', 'Chat and messaging logs', 'Instant messaging content, chat history, messaging metadata', 1, 1503, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "gdpr_data_categories" — generated from sql/catalog-i18n/gdpr_data_categories.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('DC-PID', NULL, 'Identifikationsdaten', NULL, 'Daten, die eine natürliche Person unmittelbar identifizieren'),
  ('DC-PID.01', NULL, 'Vollständiger Name', NULL, 'Vorname, Nachname, Geburtsname, Aliasnamen'),
  ('DC-PID.02', NULL, 'Wohnanschrift', NULL, 'Straße und Hausnummer, Ort, Postleitzahl, Wohnsitzland'),
  ('DC-PID.03', NULL, 'Geburtsdatum', NULL, 'Geburtsdatum und Geburtsort'),
  ('DC-PID.04', NULL, 'Nationale Kennnummern', NULL, 'Behördlich vergebene Identifikationsnummern (z. B. Personalausweisnummer, Reisepassnummer, Sozialversicherungsnummer)'),
  ('DC-PID.05', NULL, 'Fotos und Bildaufnahmen', NULL, 'Fotos, Videoaufnahmen und sonstige bildliche Darstellungen einer Person'),
  ('DC-CON', NULL, 'Kontaktdaten', NULL, 'Daten, die zur Kontaktaufnahme oder Kommunikation mit einer natürlichen Person verwendet werden'),
  ('DC-CON.01', NULL, 'E-Mail-Adresse', NULL, 'Private und berufliche E-Mail-Adressen'),
  ('DC-CON.02', NULL, 'Telefonnummer', NULL, 'Mobil-, Festnetz- und Faxnummern'),
  ('DC-CON.03', NULL, 'Postanschrift', NULL, 'Anschrift für den Schriftverkehr'),
  ('DC-EMP', NULL, 'Beschäftigtendaten', NULL, 'Daten zum Beschäftigungsverhältnis und zur beruflichen Tätigkeit einer Person'),
  ('DC-EMP.01', NULL, 'Stellenbezeichnung und Funktion', NULL, 'Aktuelle und frühere Stellenbezeichnungen, Abteilung, Funktion in der Organisation'),
  ('DC-EMP.02', NULL, 'Angaben zum Arbeitgeber', NULL, 'Name und Anschrift aktueller und früherer Arbeitgeber'),
  ('DC-EMP.03', NULL, 'Gehalt und Vergütung', NULL, 'Gehalt, Boni, Zusatzleistungen, Beiträge zur Altersversorgung'),
  ('DC-EMP.04', NULL, 'Beruflicher Werdegang', NULL, 'Beschäftigungshistorie, Leistungsbeurteilungen, Unterlagen zu Disziplinarmaßnahmen'),
  ('DC-EMP.05', NULL, 'Arbeitsverträge', NULL, 'Beschäftigungsbedingungen, vertragliche Pflichten, Unterlagen zur Beendigung des Arbeitsverhältnisses'),
  ('DC-FIN', NULL, 'Finanzdaten', NULL, 'Daten zur finanziellen Situation und zu Transaktionen einer Person'),
  ('DC-FIN.01', NULL, 'Bankverbindung', NULL, 'Name der Bank, IBAN, BIC, Kontonummern'),
  ('DC-FIN.02', NULL, 'Bonitätsdaten', NULL, 'Bonitäts-Scores, Kredithistorie, Bewertungen der Kreditwürdigkeit'),
  ('DC-FIN.03', NULL, 'Zahlungsdaten', NULL, 'Kreditkartennummern, Aufzeichnungen über Zahlungsvorgänge, Rechnungsinformationen'),
  ('DC-FIN.04', NULL, 'Steuerliche Identifikation', NULL, 'Steuer-Identifikationsnummern, Steuererklärungen, steuerbezogener Schriftverkehr'),
  ('DC-HEA', NULL, 'Gesundheitsdaten (Art. 9)', NULL, 'Besondere Kategorie: Daten, die sich auf die körperliche oder geistige Gesundheit einer natürlichen Person beziehen, einschließlich der Erbringung von Gesundheitsdienstleistungen'),
  ('DC-HEA.01', NULL, 'Medizinische Unterlagen', NULL, 'Diagnosen, Behandlungsunterlagen, Krankengeschichte, Verordnungen'),
  ('DC-HEA.02', NULL, 'Angaben zu Behinderungen', NULL, 'Status einer körperlichen oder geistigen Behinderung, Grad der Behinderung, Bedarf an Anpassungen'),
  ('DC-HEA.03', NULL, 'Krankenversicherungsdaten', NULL, 'Krankenversicherer, Versicherungsnummern, Leistungshistorie'),
  ('DC-HEA.04', NULL, 'Genetische Daten', NULL, 'Daten zu den ererbten oder erworbenen genetischen Eigenschaften einer natürlichen Person (Art. 4 Nr. 13 DSGVO)'),
  ('DC-BIO', NULL, 'Biometrische Daten (Art. 9)', NULL, 'Besondere Kategorie: biometrische Daten, die zur eindeutigen Identifizierung einer natürlichen Person verarbeitet werden (Art. 4 Nr. 14 DSGVO)'),
  ('DC-BIO.01', NULL, 'Fingerabdrücke', NULL, 'Fingerabdruck-Scans und -Templates zur Identifizierung'),
  ('DC-BIO.02', NULL, 'Gesichtserkennungsdaten', NULL, 'Daten zur Gesichtsgeometrie, Templates für die Gesichtserkennung'),
  ('DC-BIO.03', NULL, 'Iris-Scans', NULL, 'Irismusterdaten zur biometrischen Identifizierung'),
  ('DC-RAC', NULL, 'Rassische oder ethnische Herkunft (Art. 9)', NULL, 'Besondere Kategorie: Daten, aus denen die rassische oder ethnische Herkunft hervorgeht'),
  ('DC-POL', NULL, 'Politische Meinungen (Art. 9)', NULL, 'Besondere Kategorie: Daten, aus denen politische Meinungen oder die Mitgliedschaft in einer politischen Partei hervorgehen'),
  ('DC-REL', NULL, 'Religiöse oder weltanschauliche Überzeugungen (Art. 9)', NULL, 'Besondere Kategorie: Daten, aus denen religiöse oder weltanschauliche Überzeugungen hervorgehen'),
  ('DC-TRU', NULL, 'Gewerkschaftszugehörigkeit (Art. 9)', NULL, 'Besondere Kategorie: Daten, aus denen die Gewerkschaftszugehörigkeit hervorgeht'),
  ('DC-SEX', NULL, 'Sexuelle Orientierung (Art. 9)', NULL, 'Besondere Kategorie: Daten zum Sexualleben oder zur sexuellen Orientierung einer natürlichen Person'),
  ('DC-CRM', NULL, 'Strafrechtliche Daten (Art. 10)', NULL, 'Daten über strafrechtliche Verurteilungen und Straftaten; ihre Verarbeitung ist nur unter behördlicher Aufsicht oder auf Grundlage des Unionsrechts oder des Rechts eines Mitgliedstaats zulässig (Art. 10 DSGVO)'),
  ('DC-OID', NULL, 'Online-Kennungen', NULL, 'Daten zur Online-Präsenz und digitalen Identität einer Person (Erwägungsgrund 30 DSGVO)'),
  ('DC-OID.01', NULL, 'IP-Adressen', NULL, 'IPv4- und IPv6-Adressen, die Endgeräten von Nutzern zugewiesen sind'),
  ('DC-OID.02', NULL, 'Cookies und Tracking-Kennungen', NULL, 'Cookie-IDs, Werbe-IDs, Browser-Fingerprints'),
  ('DC-OID.03', NULL, 'Gerätekennungen', NULL, 'IMEI, MAC-Adressen, Geräteseriennummern, Hardware-IDs'),
  ('DC-OID.04', NULL, 'Standortdaten', NULL, 'GPS-Koordinaten, Funkzellendaten, WLAN-basierte Ortung, Standortverlauf'),
  ('DC-BEH', NULL, 'Verhaltensdaten', NULL, 'Daten zum Verhalten, zu Vorlieben und Gewohnheiten einer Person'),
  ('DC-BEH.01', NULL, 'Browserverlauf', NULL, 'Besuchte Websites, Suchanfragen, Seitenaufrufe, Klickmuster'),
  ('DC-BEH.02', NULL, 'Kaufhistorie', NULL, 'Gekaufte Produkte und Dienstleistungen, Transaktionsbeträge, Kaufdaten'),
  ('DC-BEH.03', NULL, 'Präferenzen und Interessen', NULL, 'Nutzerpräferenzen, angegebene Interessen, Profileinstellungen, Marketingsegmente'),
  ('DC-COM', NULL, 'Kommunikationsdaten', NULL, 'Daten zur Kommunikation einer Person'),
  ('DC-COM.01', NULL, 'E-Mail-Inhalte', NULL, 'Inhalte gesendeter und empfangener E-Mails, Anhänge'),
  ('DC-COM.02', NULL, 'Verbindungsdaten von Anrufen', NULL, 'Metadaten von Telefonanrufen, Gesprächsdauer, Angaben zu Anrufer und Angerufenem'),
  ('DC-COM.03', NULL, 'Chat- und Messaging-Verläufe', NULL, 'Inhalte von Instant Messaging, Chatverläufe, Metadaten von Nachrichten')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'gdpr_data_categories'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
