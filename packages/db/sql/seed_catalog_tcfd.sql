-- Seed: TCFD Recommendations (Task Force on Climate-Related Financial Disclosures)
-- 4 pillars, 11 recommendations

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  gen_random_uuid(),
  'TCFD Recommendations',
  'Task Force on Climate-Related Financial Disclosures: 4 pillars (Governance, Strategy, Risk Management, Metrics & Targets) with 11 recommendations. Widely adopted globally, integrated into ISSB.',
  'control',
  'platform',
  'tcfd_2017',
  '2017',
  'en',
  true,
  ARRAY['esg', 'erm']
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "tcfd_2017" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('tcfd_2017', 'TCFD-Empfehlungen', 'Task Force on Climate-Related Financial Disclosures: 4 Säulen (Governance, Strategie, Risikomanagement, Kennzahlen und Ziele) mit 11 Empfehlungen. Weltweit verbreitet und in die ISSB-Standards übernommen.')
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
  ('GOV', 'Governance', 'Governance', 'Board oversight and management role in climate-related risks and opportunities', 0, 1),
  ('GOV-a', 'Board Oversight', 'Aufsicht des Vorstands', 'Board oversight of climate-related risks and opportunities', 1, 2),
  ('GOV-b', 'Management Role', 'Rolle des Managements', 'Management role in assessing and managing climate-related risks and opportunities', 1, 3),
  ('STR', 'Strategy', 'Strategie', 'Actual and potential impacts of climate-related risks and opportunities', 0, 4),
  ('STR-a', 'Climate Risks & Opportunities', 'Klimarisiken und -chancen', 'Climate-related risks and opportunities identified over short, medium, and long term', 1, 5),
  ('STR-b', 'Impact on Business', 'Auswirkungen auf Geschäft', 'Impact on business, strategy, and financial planning', 1, 6),
  ('STR-c', 'Resilience of Strategy', 'Resilienz der Strategie', 'Resilience of strategy under different climate scenarios including 2°C or lower', 1, 7),
  ('RM', 'Risk Management', 'Risikomanagement', 'Processes for identifying, assessing, and managing climate-related risks', 0, 8),
  ('RM-a', 'Risk Identification & Assessment', 'Risikoidentifikation und -bewertung', 'Processes for identifying and assessing climate-related risks', 1, 9),
  ('RM-b', 'Risk Management Processes', 'Risikomanagementprozesse', 'Processes for managing climate-related risks', 1, 10),
  ('RM-c', 'Integration into ERM', 'Integration in ERM', 'How processes for identifying, assessing, and managing climate-related risks are integrated into overall risk management', 1, 11),
  ('MT', 'Metrics & Targets', 'Metriken und Ziele', 'Metrics and targets used to assess and manage relevant climate-related risks and opportunities', 0, 12),
  ('MT-a', 'Climate Metrics', 'Klimametriken', 'Metrics used to assess climate-related risks and opportunities', 1, 13),
  ('MT-b', 'GHG Emissions', 'THG-Emissionen', 'Scope 1, Scope 2, and Scope 3 greenhouse gas emissions', 1, 14),
  ('MT-c', 'Climate Targets', 'Klimaziele', 'Targets used to manage climate-related risks and opportunities and performance against targets', 1, 15)
) AS e(code, name, name_de, description, level, sort_order)
WHERE c.source = 'tcfd_2017'
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "tcfd_2017" — generated from sql/catalog-i18n/tcfd_2017.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('GOV', NULL, 'Governance', NULL, 'Aufsicht durch das Aufsichtsorgan und Rolle des Managements in Bezug auf klimabezogene Risiken und Chancen.'),
  ('GOV-a', NULL, 'Aufsicht durch das Aufsichtsorgan', NULL, 'Aufsicht des Aufsichtsorgans über klimabezogene Risiken und Chancen.'),
  ('GOV-b', NULL, 'Rolle des Managements', NULL, 'Rolle des Managements bei der Beurteilung und Steuerung klimabezogener Risiken und Chancen.'),
  ('STR', NULL, 'Strategie', NULL, 'Tatsächliche und potenzielle Auswirkungen klimabezogener Risiken und Chancen.'),
  ('STR-a', NULL, 'Klimarisiken und -chancen', NULL, 'Kurz-, mittel- und langfristig ermittelte klimabezogene Risiken und Chancen.'),
  ('STR-b', NULL, 'Auswirkungen auf Geschäft', NULL, 'Auswirkungen auf Geschäftstätigkeit, Strategie und Finanzplanung.'),
  ('STR-c', NULL, 'Resilienz der Strategie', NULL, 'Widerstandsfähigkeit der Strategie unter verschiedenen Klimaszenarien einschließlich eines Szenarios von 2 °C oder weniger.'),
  ('RM', NULL, 'Risikomanagement', NULL, 'Prozesse zur Ermittlung, Beurteilung und Steuerung klimabezogener Risiken.'),
  ('RM-a', NULL, 'Risikoidentifikation und -bewertung', NULL, 'Prozesse zur Ermittlung und Beurteilung klimabezogener Risiken.'),
  ('RM-b', NULL, 'Risikomanagementprozesse', NULL, 'Prozesse zur Steuerung klimabezogener Risiken.'),
  ('RM-c', NULL, 'Integration in ERM', NULL, 'Wie die Prozesse zur Ermittlung, Beurteilung und Steuerung klimabezogener Risiken in das übergreifende Risikomanagement integriert sind.'),
  ('MT', NULL, 'Metriken und Ziele', NULL, 'Kennzahlen und Ziele zur Beurteilung und Steuerung relevanter klimabezogener Risiken und Chancen.'),
  ('MT-a', NULL, 'Klimametriken', NULL, 'Kennzahlen zur Beurteilung klimabezogener Risiken und Chancen.'),
  ('MT-b', NULL, 'THG-Emissionen', NULL, 'Treibhausgasemissionen nach Scope 1, Scope 2 und Scope 3.'),
  ('MT-c', NULL, 'Klimaziele', NULL, 'Ziele zur Steuerung klimabezogener Risiken und Chancen sowie Leistung im Vergleich zu diesen Zielen.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'tcfd_2017'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
