-- Seed: CDP Questionnaire Structure (Carbon Disclosure Project)
-- Climate Change Questionnaire 2024 — Key Modules

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  gen_random_uuid(),
  'CDP Climate Change Questionnaire 2024',
  'Carbon Disclosure Project: Climate Change Questionnaire structure with 12 modules. Used by 23,000+ companies worldwide to disclose environmental data to investors.',
  'control',
  'platform',
  'cdp_climate_2024',
  '2024',
  'en',
  true,
  ARRAY['esg']
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "cdp_climate_2024" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('cdp_climate_2024', 'CDP-Fragebogen Klimawandel 2024', 'Carbon Disclosure Project: Aufbau des Fragebogens zum Klimawandel mit 12 Modulen. Über 23.000 Unternehmen weltweit legen damit Umweltdaten gegenüber Investoren offen.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (id, catalog_id, code, name, name_de, description, level, sort_order, status)
SELECT gen_random_uuid(), c.id, e.code, e.name, e.name_de, e.description, e.level, e.sort_order, 'active'
FROM catalog c
CROSS JOIN (VALUES
  ('C0', 'Introduction', 'Einführung', 'Company profile, reporting year, organizational boundaries', 0, 1),
  ('C1', 'Governance', 'Governance', 'Board-level oversight and management responsibility for climate issues', 0, 2),
  ('C2', 'Risks and Opportunities', 'Risiken und Chancen', 'Climate-related risks and opportunities identification and management', 0, 3),
  ('C3', 'Business Strategy', 'Geschäftsstrategie', 'Climate-related scenarios, transition plan, financial planning', 0, 4),
  ('C4', 'Targets and Performance', 'Ziele und Leistung', 'Emission reduction targets, progress against targets', 0, 5),
  ('C5', 'Emissions Methodology', 'Emissionsmethodik', 'Base year, methodology, exclusions, GWP values', 0, 6),
  ('C6', 'Emissions Data', 'Emissionsdaten', 'Scope 1, 2, 3 emissions, biogenic emissions, intensity metrics', 0, 7),
  ('C7', 'Emissions Breakdown', 'Emissionsaufschlüsselung', 'Emissions by country/region, business division, facility, activity', 0, 8),
  ('C8', 'Energy', 'Energie', 'Energy consumption, generation, fuel sources, renewable energy', 0, 9),
  ('C9', 'Additional Metrics', 'Zusätzliche Metriken', 'Low-carbon products, R&D expenditure, internal carbon pricing', 0, 10),
  ('C10', 'Verification', 'Verifizierung', 'Third-party verification of Scope 1, 2, 3 emissions', 0, 11),
  ('C11', 'Carbon Pricing', 'CO2-Bepreisung', 'Internal carbon pricing mechanisms, ETS participation', 0, 12),
  ('C12', 'Engagement', 'Engagement', 'Value chain engagement, policy engagement, trade associations', 0, 13),
  ('C13', 'Other Land Management', 'Landnutzungsmanagement', 'Land management impacts on emissions (for relevant sectors)', 0, 14),
  ('C14', 'Signoff', 'Freigabe', 'Submission sign-off and contact information', 0, 15)
) AS e(code, name, name_de, description, level, sort_order)
WHERE c.source = 'cdp_climate_2024'
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "cdp_climate_2024" — generated from sql/catalog-i18n/cdp_climate_2024.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('C0', NULL, 'Einführung', NULL, 'Unternehmensprofil, Berichtsjahr und organisatorische Berichtsgrenzen.'),
  ('C1', NULL, 'Governance', NULL, 'Aufsicht durch das Aufsichtsorgan und Verantwortung des Managements für Klimafragen.'),
  ('C2', NULL, 'Risiken und Chancen', NULL, 'Ermittlung und Management klimabezogener Risiken und Chancen.'),
  ('C3', NULL, 'Geschäftsstrategie', NULL, 'Klimabezogene Szenarien, Übergangsplan und Finanzplanung.'),
  ('C4', NULL, 'Ziele und Leistung', NULL, 'Ziele zur Emissionsminderung und Fortschritt bei deren Erreichung.'),
  ('C5', NULL, 'Emissionsmethodik', NULL, 'Basisjahr, Methodik, Ausschlüsse und GWP-Werte.'),
  ('C6', NULL, 'Emissionsdaten', NULL, 'Emissionen nach Scope 1, 2 und 3, biogene Emissionen und Intensitätskennzahlen.'),
  ('C7', NULL, 'Emissionsaufschlüsselung', NULL, 'Emissionen nach Land bzw. Region, Geschäftsbereich, Standort und Tätigkeit.'),
  ('C8', NULL, 'Energie', NULL, 'Energieverbrauch, Energieerzeugung, Brennstoffquellen und erneuerbare Energien.'),
  ('C9', NULL, 'Zusätzliche Metriken', NULL, 'CO2-arme Produkte, Ausgaben für Forschung und Entwicklung sowie interne CO2-Bepreisung.'),
  ('C10', NULL, 'Verifizierung', NULL, 'Verifizierung der Scope-1-, Scope-2- und Scope-3-Emissionen durch Dritte.'),
  ('C11', NULL, 'CO2-Bepreisung', NULL, 'Mechanismen der internen CO2-Bepreisung und Teilnahme an Emissionshandelssystemen (ETS).'),
  ('C12', NULL, 'Engagement', NULL, 'Einbindung der Wertschöpfungskette, politisches Engagement und Mitgliedschaft in Branchenverbänden.'),
  ('C13', NULL, 'Landnutzungsmanagement', NULL, 'Auswirkungen der Landbewirtschaftung auf die Emissionen (für betroffene Sektoren).'),
  ('C14', NULL, 'Freigabe', NULL, 'Freigabe der Einreichung und Kontaktangaben.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'cdp_climate_2024'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
