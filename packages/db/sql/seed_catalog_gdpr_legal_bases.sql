-- ============================================================================
-- ARCTOS Seed: GDPR Legal Bases Catalog
-- Source: GDPR Art. 6(1), Art. 9(2), Art. 49
-- Structure: Article (Level 0) -> Legal bases (Level 1) -> Conditions (Level 2)
-- Target Modules: dpms
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-1e9a10000000',
  'GDPR Legal Bases',
  'Lawfulness of processing under the General Data Protection Regulation — Legal bases for standard processing (Art. 6), special categories (Art. 9), and international transfers (Art. 49).',
  'reference', 'platform', 'gdpr_legal_bases', '2018', true, '{dpms}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "gdpr_legal_bases" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('gdpr_legal_bases', 'DSGVO-Rechtsgrundlagen', 'Rechtmäßigkeit der Verarbeitung nach der Datenschutz-Grundverordnung – Rechtsgrundlagen für die allgemeine Verarbeitung (Art. 6), für besondere Kategorien (Art. 9) und für Übermittlungen in Drittländer (Art. 49).')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Art. 6(1): Legal bases for processing
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-1e9a10000000', 'Art.6', 'Art. 6(1) — Lawfulness of processing', 'Processing shall be lawful only if and to the extent that at least one of the following legal bases applies', 0, 100, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.6.1a', 'Consent', 'The data subject has given consent to the processing of his or her personal data for one or more specific purposes (Art. 6(1)(a))', 1, 101, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.6.1b', 'Contractual necessity', 'Processing is necessary for the performance of a contract to which the data subject is party or to take steps at the request of the data subject prior to entering into a contract (Art. 6(1)(b))', 1, 102, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.6.1c', 'Legal obligation', 'Processing is necessary for compliance with a legal obligation to which the controller is subject (Art. 6(1)(c))', 1, 103, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.6.1d', 'Vital interests', 'Processing is necessary in order to protect the vital interests of the data subject or of another natural person (Art. 6(1)(d))', 1, 104, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.6.1e', 'Public interest', 'Processing is necessary for the performance of a task carried out in the public interest or in the exercise of official authority vested in the controller (Art. 6(1)(e))', 1, 105, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.6.1f', 'Legitimate interests', 'Processing is necessary for the purposes of the legitimate interests pursued by the controller or by a third party, except where such interests are overridden by the interests or fundamental rights of the data subject (Art. 6(1)(f))', 1, 106, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Art. 9(2): Exceptions for special categories of personal data
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-1e9a10000000', 'Art.9', 'Art. 9(2) — Processing of special categories', 'Exceptions to the prohibition on processing special categories of personal data (Art. 9(1))', 0, 200, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.9.2a', 'Explicit consent', 'The data subject has given explicit consent to the processing for one or more specified purposes (Art. 9(2)(a))', 1, 201, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.9.2b', 'Employment and social security law', 'Processing is necessary for carrying out obligations in the field of employment, social security and social protection law (Art. 9(2)(b))', 1, 202, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.9.2c', 'Vital interests (incapacity)', 'Processing is necessary to protect the vital interests of the data subject or another person where the data subject is physically or legally incapable of giving consent (Art. 9(2)(c))', 1, 203, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.9.2d', 'Non-profit bodies', 'Processing is carried out by a foundation, association or non-profit body with a political, philosophical, religious or trade union aim, relating solely to members or former members (Art. 9(2)(d))', 1, 204, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.9.2e', 'Manifestly made public', 'Processing relates to personal data which are manifestly made public by the data subject (Art. 9(2)(e))', 1, 205, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.9.2f', 'Legal claims', 'Processing is necessary for the establishment, exercise or defence of legal claims or whenever courts are acting in their judicial capacity (Art. 9(2)(f))', 1, 206, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.9.2g', 'Substantial public interest', 'Processing is necessary for reasons of substantial public interest on the basis of Union or Member State law (Art. 9(2)(g))', 1, 207, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.9.2h', 'Health and social care', 'Processing is necessary for purposes of preventive or occupational medicine, medical diagnosis, provision of health or social care, or management of health or social care systems (Art. 9(2)(h))', 1, 208, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.9.2i', 'Public health', 'Processing is necessary for reasons of public interest in the area of public health, such as cross-border health threats or ensuring high standards of quality and safety of health care and medicinal products (Art. 9(2)(i))', 1, 209, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.9.2j', 'Archiving and research', 'Processing is necessary for archiving purposes in the public interest, scientific or historical research purposes or statistical purposes (Art. 9(2)(j))', 1, 210, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Art. 49: Derogations for international transfers
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-1e9a10000000', 'Art.49', 'Art. 49 — Derogations for specific situations', 'Derogations for transfers of personal data to third countries or international organisations in the absence of an adequacy decision or appropriate safeguards', 0, 300, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.49.1a', 'Explicit consent for transfer', 'The data subject has explicitly consented to the proposed transfer after being informed of the possible risks (Art. 49(1)(a))', 1, 301, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.49.1b', 'Contractual necessity for transfer', 'The transfer is necessary for the performance of a contract between the data subject and the controller or for pre-contractual measures taken at the data subject''s request (Art. 49(1)(b))', 1, 302, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.49.1c', 'Contract in interest of data subject', 'The transfer is necessary for the conclusion or performance of a contract concluded in the interest of the data subject between the controller and another person (Art. 49(1)(c))', 1, 303, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.49.1d', 'Public interest for transfer', 'The transfer is necessary for important reasons of public interest (Art. 49(1)(d))', 1, 304, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.49.1e', 'Legal claims for transfer', 'The transfer is necessary for the establishment, exercise or defence of legal claims (Art. 49(1)(e))', 1, 305, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.49.1f', 'Vital interests for transfer', 'The transfer is necessary to protect the vital interests of the data subject or other persons where the data subject is incapable of giving consent (Art. 49(1)(f))', 1, 306, 'active'),
('c0000000-0000-0000-0000-1e9a10000000', 'Art.49.1g', 'Public register', 'The transfer is made from a register intended to provide information to the public and open to consultation (Art. 49(1)(g))', 1, 307, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "gdpr_legal_bases" — generated from sql/catalog-i18n/gdpr_legal_bases.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('Art.6', NULL, 'Art. 6 Abs. 1 – Rechtmäßigkeit der Verarbeitung', NULL, 'Die Verarbeitung ist nur rechtmäßig, wenn und soweit mindestens eine der folgenden Rechtsgrundlagen vorliegt'),
  ('Art.6.1a', NULL, 'Einwilligung', NULL, 'Die betroffene Person hat ihre Einwilligung zu der Verarbeitung der sie betreffenden personenbezogenen Daten für einen oder mehrere bestimmte Zwecke gegeben (Art. 6 Abs. 1 lit. a)'),
  ('Art.6.1b', NULL, 'Vertragserfüllung', NULL, 'Die Verarbeitung ist für die Erfüllung eines Vertrags, dessen Vertragspartei die betroffene Person ist, oder zur Durchführung vorvertraglicher Maßnahmen auf Anfrage der betroffenen Person erforderlich (Art. 6 Abs. 1 lit. b)'),
  ('Art.6.1c', NULL, 'Rechtliche Verpflichtung', NULL, 'Die Verarbeitung ist zur Erfüllung einer rechtlichen Verpflichtung erforderlich, der der Verantwortliche unterliegt (Art. 6 Abs. 1 lit. c)'),
  ('Art.6.1d', NULL, 'Lebenswichtige Interessen', NULL, 'Die Verarbeitung ist erforderlich, um lebenswichtige Interessen der betroffenen Person oder einer anderen natürlichen Person zu schützen (Art. 6 Abs. 1 lit. d)'),
  ('Art.6.1e', NULL, 'Öffentliches Interesse', NULL, 'Die Verarbeitung ist für die Wahrnehmung einer Aufgabe erforderlich, die im öffentlichen Interesse liegt oder in Ausübung öffentlicher Gewalt erfolgt, die dem Verantwortlichen übertragen wurde (Art. 6 Abs. 1 lit. e)'),
  ('Art.6.1f', NULL, 'Berechtigte Interessen', NULL, 'Die Verarbeitung ist zur Wahrung der berechtigten Interessen des Verantwortlichen oder eines Dritten erforderlich, sofern nicht die Interessen oder Grundrechte der betroffenen Person überwiegen (Art. 6 Abs. 1 lit. f)'),
  ('Art.9', NULL, 'Art. 9 Abs. 2 – Verarbeitung besonderer Kategorien', NULL, 'Ausnahmen vom Verbot der Verarbeitung besonderer Kategorien personenbezogener Daten (Art. 9 Abs. 1)'),
  ('Art.9.2a', NULL, 'Ausdrückliche Einwilligung', NULL, 'Die betroffene Person hat in die Verarbeitung für einen oder mehrere festgelegte Zwecke ausdrücklich eingewilligt (Art. 9 Abs. 2 lit. a)'),
  ('Art.9.2b', NULL, 'Arbeitsrecht und Recht der sozialen Sicherheit', NULL, 'Die Verarbeitung ist erforderlich, um Pflichten aus dem Arbeitsrecht und dem Recht der sozialen Sicherheit und des Sozialschutzes nachzukommen (Art. 9 Abs. 2 lit. b)'),
  ('Art.9.2c', NULL, 'Lebenswichtige Interessen (Einwilligungsunfähigkeit)', NULL, 'Die Verarbeitung ist zum Schutz lebenswichtiger Interessen der betroffenen Person oder einer anderen Person erforderlich, wenn die betroffene Person aus körperlichen oder rechtlichen Gründen außerstande ist, ihre Einwilligung zu geben (Art. 9 Abs. 2 lit. c)'),
  ('Art.9.2d', NULL, 'Organisationen ohne Gewinnerzielungsabsicht', NULL, 'Die Verarbeitung erfolgt durch eine Stiftung, Vereinigung oder sonstige Organisation ohne Gewinnerzielungsabsicht mit politischer, weltanschaulicher, religiöser oder gewerkschaftlicher Ausrichtung und bezieht sich ausschließlich auf Mitglieder oder ehemalige Mitglieder (Art. 9 Abs. 2 lit. d)'),
  ('Art.9.2e', NULL, 'Offensichtlich öffentlich gemachte Daten', NULL, 'Die Verarbeitung bezieht sich auf personenbezogene Daten, die die betroffene Person offensichtlich öffentlich gemacht hat (Art. 9 Abs. 2 lit. e)'),
  ('Art.9.2f', NULL, 'Rechtsansprüche', NULL, 'Die Verarbeitung ist zur Geltendmachung, Ausübung oder Verteidigung von Rechtsansprüchen oder bei Handlungen der Gerichte im Rahmen ihrer justiziellen Tätigkeit erforderlich (Art. 9 Abs. 2 lit. f)'),
  ('Art.9.2g', NULL, 'Erhebliches öffentliches Interesse', NULL, 'Die Verarbeitung ist auf Grundlage des Unionsrechts oder des Rechts eines Mitgliedstaats aus Gründen eines erheblichen öffentlichen Interesses erforderlich (Art. 9 Abs. 2 lit. g)'),
  ('Art.9.2h', NULL, 'Gesundheits- und Sozialbereich', NULL, 'Die Verarbeitung ist für Zwecke der Gesundheitsvorsorge oder der Arbeitsmedizin, für die medizinische Diagnostik, die Versorgung oder Behandlung im Gesundheits- oder Sozialbereich oder für die Verwaltung von Systemen und Diensten im Gesundheits- oder Sozialbereich erforderlich (Art. 9 Abs. 2 lit. h)'),
  ('Art.9.2i', NULL, 'Öffentliche Gesundheit', NULL, 'Die Verarbeitung ist aus Gründen des öffentlichen Interesses im Bereich der öffentlichen Gesundheit erforderlich, etwa zum Schutz vor schwerwiegenden grenzüberschreitenden Gesundheitsgefahren oder zur Gewährleistung hoher Qualitäts- und Sicherheitsstandards bei der Gesundheitsversorgung und bei Arzneimitteln (Art. 9 Abs. 2 lit. i)'),
  ('Art.9.2j', NULL, 'Archivzwecke und Forschung', NULL, 'Die Verarbeitung ist für im öffentlichen Interesse liegende Archivzwecke, für wissenschaftliche oder historische Forschungszwecke oder für statistische Zwecke erforderlich (Art. 9 Abs. 2 lit. j)'),
  ('Art.49', NULL, 'Art. 49 – Ausnahmen für bestimmte Fälle', NULL, 'Ausnahmen für die Übermittlung personenbezogener Daten an Drittländer oder internationale Organisationen, wenn weder ein Angemessenheitsbeschluss noch geeignete Garantien vorliegen'),
  ('Art.49.1a', NULL, 'Ausdrückliche Einwilligung in die Übermittlung', NULL, 'Die betroffene Person hat in die vorgeschlagene Übermittlung ausdrücklich eingewilligt, nachdem sie über die möglichen Risiken unterrichtet wurde (Art. 49 Abs. 1 lit. a)'),
  ('Art.49.1b', NULL, 'Vertragserfüllung als Grundlage der Übermittlung', NULL, 'Die Übermittlung ist für die Erfüllung eines Vertrags zwischen der betroffenen Person und dem Verantwortlichen oder zur Durchführung vorvertraglicher Maßnahmen auf Antrag der betroffenen Person erforderlich (Art. 49 Abs. 1 lit. b)'),
  ('Art.49.1c', NULL, 'Vertrag im Interesse der betroffenen Person', NULL, 'Die Übermittlung ist zum Abschluss oder zur Erfüllung eines im Interesse der betroffenen Person zwischen dem Verantwortlichen und einer anderen Person geschlossenen Vertrags erforderlich (Art. 49 Abs. 1 lit. c)'),
  ('Art.49.1d', NULL, 'Öffentliches Interesse als Grundlage der Übermittlung', NULL, 'Die Übermittlung ist aus wichtigen Gründen des öffentlichen Interesses notwendig (Art. 49 Abs. 1 lit. d)'),
  ('Art.49.1e', NULL, 'Rechtsansprüche als Grundlage der Übermittlung', NULL, 'Die Übermittlung ist zur Geltendmachung, Ausübung oder Verteidigung von Rechtsansprüchen erforderlich (Art. 49 Abs. 1 lit. e)'),
  ('Art.49.1f', NULL, 'Lebenswichtige Interessen als Grundlage der Übermittlung', NULL, 'Die Übermittlung ist zum Schutz lebenswichtiger Interessen der betroffenen Person oder anderer Personen erforderlich, wenn die betroffene Person außerstande ist, ihre Einwilligung zu geben (Art. 49 Abs. 1 lit. f)'),
  ('Art.49.1g', NULL, 'Öffentliches Register', NULL, 'Die Übermittlung erfolgt aus einem Register, das zur Information der Öffentlichkeit bestimmt ist und zur Einsichtnahme offensteht (Art. 49 Abs. 1 lit. g)')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'gdpr_legal_bases'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
