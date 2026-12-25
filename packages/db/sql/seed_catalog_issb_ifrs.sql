-- Seed: ISSB / IFRS S1 + S2 Sustainability Disclosure Standards
-- IFRS S1: General Requirements for Disclosure of Sustainability-related Financial Information
-- IFRS S2: Climate-related Disclosures

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  gen_random_uuid(),
  'IFRS S1 & S2 — ISSB Sustainability Standards',
  'International Sustainability Standards Board: IFRS S1 (General Requirements) and IFRS S2 (Climate-related Disclosures). Effective from January 2024.',
  'control',
  'platform',
  'issb_ifrs_s1_s2',
  '2024',
  'en',
  true,
  ARRAY['esg']
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "issb_ifrs_s1_s2" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('issb_ifrs_s1_s2', 'IFRS S1 & S2 – ISSB-Nachhaltigkeitsstandards', 'International Sustainability Standards Board: IFRS S1 (allgemeine Anforderungen) und IFRS S2 (klimabezogene Angaben). Anzuwenden ab Januar 2024.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- IFRS S1 entries
INSERT INTO catalog_entry (id, catalog_id, code, name, name_de, description, level, sort_order, status)
SELECT gen_random_uuid(), c.id, e.code, e.name, e.name_de, e.description, e.level, e.sort_order, 'active'
FROM catalog c
CROSS JOIN (VALUES
  ('S1.1', 'Objective', 'Zielsetzung', 'Disclose sustainability-related financial information useful to users of general purpose financial reports', 0, 1),
  ('S1.2', 'Scope', 'Anwendungsbereich', 'Sustainability-related risks and opportunities that could reasonably be expected to affect cash flows, access to finance or cost of capital', 0, 2),
  ('S1.3', 'Core Content — Governance', 'Kerninhalt — Governance', 'Governance processes, controls and procedures used to monitor and manage sustainability-related risks and opportunities', 0, 3),
  ('S1.4', 'Core Content — Strategy', 'Kerninhalt — Strategie', 'Strategy for managing sustainability-related risks and opportunities', 0, 4),
  ('S1.5', 'Core Content — Risk Management', 'Kerninhalt — Risikomanagement', 'Processes used to identify, assess, prioritize and monitor sustainability-related risks and opportunities', 0, 5),
  ('S1.6', 'Core Content — Metrics and Targets', 'Kerninhalt — Metriken und Ziele', 'Performance metrics and targets for sustainability-related risks and opportunities', 0, 6),
  ('S1.7', 'Connected Information', 'Verbundene Informationen', 'Connections between sustainability-related financial disclosures and financial statements', 0, 7),
  ('S1.8', 'Materiality', 'Wesentlichkeit', 'Material sustainability-related financial information for primary users', 0, 8),
  ('S1.9', 'Comparative Information', 'Vergleichsinformationen', 'Comparative data from prior periods', 0, 9),
  ('S1.10', 'Sources of Estimation Uncertainty', 'Quellen der Schätzungsunsicherheit', 'Significant estimation uncertainties in sustainability disclosures', 0, 10),
  -- IFRS S2 Climate-specific entries
  ('S2.1', 'Climate Governance', 'Klima-Governance', 'Governance processes for climate-related risks and opportunities', 0, 11),
  ('S2.2', 'Climate Strategy', 'Klimastrategie', 'Climate-related transition plan, resilience assessment, scenario analysis', 0, 12),
  ('S2.3', 'Climate Risk Management', 'Klima-Risikomanagement', 'Processes for identifying, assessing, prioritizing climate-related risks', 0, 13),
  ('S2.4', 'GHG Emissions — Scope 1', 'THG-Emissionen — Scope 1', 'Absolute gross GHG emissions: Scope 1', 0, 14),
  ('S2.5', 'GHG Emissions — Scope 2', 'THG-Emissionen — Scope 2', 'Absolute gross GHG emissions: Scope 2', 0, 15),
  ('S2.6', 'GHG Emissions — Scope 3', 'THG-Emissionen — Scope 3', 'Absolute gross GHG emissions: Scope 3', 0, 16),
  ('S2.7', 'Climate Targets', 'Klimaziele', 'Climate-related targets including GHG emissions reduction targets', 0, 17),
  ('S2.8', 'Transition Plan', 'Transformationsplan', 'Current and anticipated effects of climate-related risks on business model and strategy', 0, 18),
  ('S2.9', 'Climate Resilience', 'Klimaresilienz', 'Assessment of climate resilience under different scenarios', 0, 19),
  ('S2.10', 'Carbon Pricing', 'CO2-Bepreisung', 'Internal carbon prices and how they are used in decision-making', 0, 20)
) AS e(code, name, name_de, description, level, sort_order)
WHERE c.source = 'issb_ifrs_s1_s2'
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "issb_ifrs_s1_s2" — generated from sql/catalog-i18n/issb_ifrs_s1_s2.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('S1.1', NULL, 'Zielsetzung', NULL, 'Angabe nachhaltigkeitsbezogener Finanzinformationen, die für die Adressaten von Mehrzweck-Finanzberichten nützlich sind.'),
  ('S1.2', NULL, 'Anwendungsbereich', NULL, 'Nachhaltigkeitsbezogene Risiken und Chancen, von denen vernünftigerweise erwartet werden kann, dass sie sich auf Zahlungsströme, Finanzierungszugang oder Kapitalkosten auswirken.'),
  ('S1.3', NULL, 'Kerninhalt — Governance', NULL, 'Governance-Prozesse, Kontrollen und Verfahren zur Überwachung und Steuerung nachhaltigkeitsbezogener Risiken und Chancen.'),
  ('S1.4', NULL, 'Kerninhalt — Strategie', NULL, 'Strategie für den Umgang mit nachhaltigkeitsbezogenen Risiken und Chancen.'),
  ('S1.5', NULL, 'Kerninhalt — Risikomanagement', NULL, 'Prozesse zur Ermittlung, Beurteilung, Priorisierung und Überwachung nachhaltigkeitsbezogener Risiken und Chancen.'),
  ('S1.6', NULL, 'Kerninhalt — Metriken und Ziele', NULL, 'Leistungskennzahlen und Ziele für nachhaltigkeitsbezogene Risiken und Chancen.'),
  ('S1.7', NULL, 'Verbundene Informationen', NULL, 'Zusammenhänge zwischen nachhaltigkeitsbezogenen Finanzangaben und dem Abschluss.'),
  ('S1.8', NULL, 'Wesentlichkeit', NULL, 'Wesentliche nachhaltigkeitsbezogene Finanzinformationen für die primären Adressaten.'),
  ('S1.9', NULL, 'Vergleichsinformationen', NULL, 'Vergleichsdaten aus früheren Berichtsperioden.'),
  ('S1.10', NULL, 'Quellen der Schätzungsunsicherheit', NULL, 'Wesentliche Schätzungsunsicherheiten in den Nachhaltigkeitsangaben.'),
  ('S2.1', NULL, 'Klima-Governance', NULL, 'Governance-Prozesse für klimabezogene Risiken und Chancen.'),
  ('S2.2', NULL, 'Klimastrategie', NULL, 'Klimabezogener Übergangsplan, Beurteilung der Resilienz und Szenarioanalyse.'),
  ('S2.3', NULL, 'Klima-Risikomanagement', NULL, 'Prozesse zur Ermittlung, Beurteilung und Priorisierung klimabezogener Risiken.'),
  ('S2.4', NULL, 'THG-Emissionen — Scope 1', NULL, 'Absolute THG-Bruttoemissionen: Scope 1.'),
  ('S2.5', NULL, 'THG-Emissionen — Scope 2', NULL, 'Absolute THG-Bruttoemissionen: Scope 2.'),
  ('S2.6', NULL, 'THG-Emissionen — Scope 3', NULL, 'Absolute THG-Bruttoemissionen: Scope 3.'),
  ('S2.7', NULL, 'Klimaziele', NULL, 'Klimabezogene Ziele einschließlich Zielen zur Verringerung der THG-Emissionen.'),
  ('S2.8', NULL, 'Transformationsplan', NULL, 'Derzeitige und erwartete Auswirkungen klimabezogener Risiken auf Geschäftsmodell und Strategie.'),
  ('S2.9', NULL, 'Klimaresilienz', NULL, 'Beurteilung der Klimaresilienz unter verschiedenen Szenarien.'),
  ('S2.10', NULL, 'CO2-Bepreisung', NULL, 'Interne CO2-Preise und ihre Verwendung bei Entscheidungen.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'issb_ifrs_s1_s2'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
