-- ============================================================================
-- ARCTOS Seed: WEF Global Risks Report 2025
-- Source: World Economic Forum Global Risks Report
-- 5 Categories with top risks per category
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active)
VALUES ('c0000000-0000-0000-0000-aef910ba1250', 'WEF Global Risks 2025', 'World Economic Forum Global Risks Report — Top global risks by category', 'risk', 'platform', 'wef_global_risks', '2025', true)
ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "wef_global_risks" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('wef_global_risks', 'WEF Globale Risiken 2025', 'Global Risks Report des Weltwirtschaftsforums – die wichtigsten globalen Risiken nach Kategorie')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
-- Categories
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ENV', 'Environmental', 'Climate and ecological risks', 0, 100, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-GEO', 'Geopolitical', 'Interstate and governance risks', 0, 200, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-SOC', 'Societal', 'Social cohesion and public health risks', 0, 300, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-TEC', 'Technological', 'Technology-related risks', 0, 400, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ECO', 'Economic', 'Financial and economic risks', 0, 500, 'active'),
-- Environmental
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ENV-01', 'Extreme weather events', 'Increasing frequency and severity of floods, storms, heatwaves, and wildfires', 1, 101, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ENV-02', 'Biodiversity loss and ecosystem collapse', 'Irreversible loss of species and ecosystem services', 1, 102, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ENV-03', 'Critical change to Earth systems', 'Tipping points in climate, ocean circulation, ice sheets', 1, 103, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ENV-04', 'Natural resource crises', 'Water scarcity, soil degradation, deforestation', 1, 104, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ENV-05', 'Pollution', 'Air, water, soil contamination from industrial activities', 1, 105, 'active'),
-- Geopolitical
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-GEO-01', 'Interstate armed conflict', 'Military confrontation between nation states', 1, 201, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-GEO-02', 'Geoeconomic confrontation', 'Trade wars, sanctions, economic decoupling', 1, 202, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-GEO-03', 'State collapse or instability', 'Failed states, governance breakdown', 1, 203, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-GEO-04', 'Weapons of mass destruction', 'Nuclear, biological, chemical weapon proliferation', 1, 204, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
-- Societal
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-SOC-01', 'Misinformation and disinformation', 'Deliberate spread of false information undermining trust', 1, 301, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-SOC-02', 'Involuntary migration', 'Large-scale forced displacement due to conflict or climate', 1, 302, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-SOC-03', 'Erosion of social cohesion', 'Polarization, inequality, loss of trust in institutions', 1, 303, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-SOC-04', 'Infectious diseases', 'Pandemic risk, antimicrobial resistance, zoonotic spillover', 1, 304, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-SOC-05', 'Cost of living crisis', 'Sustained increase in living costs affecting workforce and demand', 1, 305, 'active'),
-- Technological
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-TEC-01', 'Adverse outcomes of AI technologies', 'Uncontrolled AI causing economic disruption, bias, or safety risks', 1, 401, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-TEC-02', 'Cyber insecurity', 'Growing sophistication and scale of cyber threats', 1, 402, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-TEC-03', 'Concentration of technological power', 'Monopolistic control over digital infrastructure and data', 1, 403, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-TEC-04', 'Digital inequality', 'Unequal access to digital infrastructure and skills', 1, 404, 'active'),
-- Economic
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ECO-01', 'Debt crises', 'Sovereign and corporate debt sustainability concerns', 1, 501, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ECO-02', 'Economic downturn / recession', 'Prolonged economic contraction affecting global trade', 1, 502, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ECO-03', 'Asset bubble burst', 'Collapse of overvalued asset markets (real estate, equities)', 1, 503, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ECO-04', 'Supply chain disruption', 'Persistent disruption to global supply chains', 1, 504, 'active'),
('c0000000-0000-0000-0000-aef910ba1250', 'WEF-ECO-05', 'Energy supply crisis', 'Severe shortage or price spike in energy markets', 1, 505, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- Parent linkage
UPDATE catalog_entry SET parent_entry_id = (SELECT id FROM catalog_entry WHERE code = 'WEF-ENV' AND catalog_id = 'c0000000-0000-0000-0000-aef910ba1250') WHERE code LIKE 'WEF-ENV-%' AND catalog_id = 'c0000000-0000-0000-0000-aef910ba1250';
UPDATE catalog_entry SET parent_entry_id = (SELECT id FROM catalog_entry WHERE code = 'WEF-GEO' AND catalog_id = 'c0000000-0000-0000-0000-aef910ba1250') WHERE code LIKE 'WEF-GEO-%' AND catalog_id = 'c0000000-0000-0000-0000-aef910ba1250';
UPDATE catalog_entry SET parent_entry_id = (SELECT id FROM catalog_entry WHERE code = 'WEF-SOC' AND catalog_id = 'c0000000-0000-0000-0000-aef910ba1250') WHERE code LIKE 'WEF-SOC-%' AND catalog_id = 'c0000000-0000-0000-0000-aef910ba1250';
UPDATE catalog_entry SET parent_entry_id = (SELECT id FROM catalog_entry WHERE code = 'WEF-TEC' AND catalog_id = 'c0000000-0000-0000-0000-aef910ba1250') WHERE code LIKE 'WEF-TEC-%' AND catalog_id = 'c0000000-0000-0000-0000-aef910ba1250';
UPDATE catalog_entry SET parent_entry_id = (SELECT id FROM catalog_entry WHERE code = 'WEF-ECO' AND catalog_id = 'c0000000-0000-0000-0000-aef910ba1250') WHERE code LIKE 'WEF-ECO-%' AND catalog_id = 'c0000000-0000-0000-0000-aef910ba1250';

-- Summary: 5 categories + 23 risks = 28 entries

-- >>> [OP-492] translations for "wef_global_risks" — generated from sql/catalog-i18n/wef_global_risks.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('WEF-ENV', NULL, 'Umwelt', NULL, 'Klima- und ökologische Risiken.'),
  ('WEF-ENV-01', NULL, 'Extreme Wetterereignisse', NULL, 'Zunehmende Häufigkeit und Schwere von Überschwemmungen, Stürmen, Hitzewellen und Waldbränden.'),
  ('WEF-ENV-02', NULL, 'Verlust der Biodiversität und Zusammenbruch von Ökosystemen', NULL, 'Unumkehrbarer Verlust von Arten und Ökosystemleistungen.'),
  ('WEF-ENV-03', NULL, 'Kritische Veränderungen der Erdsysteme', NULL, 'Kipppunkte bei Klima, Meeresströmungen und Eisschilden.'),
  ('WEF-ENV-04', NULL, 'Krisen bei natürlichen Ressourcen', NULL, 'Wasserknappheit, Bodendegradation und Entwaldung.'),
  ('WEF-ENV-05', NULL, 'Umweltverschmutzung', NULL, 'Verschmutzung von Luft, Wasser und Boden durch industrielle Tätigkeiten.'),
  ('WEF-GEO', NULL, 'Geopolitik', NULL, 'Zwischenstaatliche Risiken und Risiken staatlicher Steuerung.'),
  ('WEF-GEO-01', NULL, 'Bewaffneter zwischenstaatlicher Konflikt', NULL, 'Militärische Konfrontation zwischen Nationalstaaten.'),
  ('WEF-GEO-02', NULL, 'Geoökonomische Konfrontation', NULL, 'Handelskriege, Sanktionen und wirtschaftliche Entkopplung.'),
  ('WEF-GEO-03', NULL, 'Staatszerfall oder Instabilität', NULL, 'Gescheiterte Staaten und Zusammenbruch staatlicher Ordnung.'),
  ('WEF-GEO-04', NULL, 'Massenvernichtungswaffen', NULL, 'Verbreitung nuklearer, biologischer und chemischer Waffen.'),
  ('WEF-SOC', NULL, 'Gesellschaft', NULL, 'Risiken für den gesellschaftlichen Zusammenhalt und die öffentliche Gesundheit.'),
  ('WEF-SOC-01', NULL, 'Fehl- und Desinformation', NULL, 'Gezielte Verbreitung falscher Informationen, die das Vertrauen untergräbt.'),
  ('WEF-SOC-02', NULL, 'Unfreiwillige Migration', NULL, 'Großflächige Zwangsvertreibung infolge von Konflikten oder Klimaveränderungen.'),
  ('WEF-SOC-03', NULL, 'Erosion des gesellschaftlichen Zusammenhalts', NULL, 'Polarisierung, Ungleichheit und Vertrauensverlust in Institutionen.'),
  ('WEF-SOC-04', NULL, 'Infektionskrankheiten', NULL, 'Pandemierisiko, antimikrobielle Resistenz und Übertragung von Tieren auf Menschen (Zoonosen).'),
  ('WEF-SOC-05', NULL, 'Krise der Lebenshaltungskosten', NULL, 'Anhaltender Anstieg der Lebenshaltungskosten mit Auswirkungen auf Belegschaft und Nachfrage.'),
  ('WEF-TEC', NULL, 'Technologie', NULL, 'Technologiebezogene Risiken.'),
  ('WEF-TEC-01', NULL, 'Nachteilige Folgen von KI-Technologien', NULL, 'Unkontrollierte KI, die wirtschaftliche Umbrüche, Verzerrungen (Bias) oder Sicherheitsrisiken verursacht.'),
  ('WEF-TEC-02', NULL, 'Cyberunsicherheit', NULL, 'Zunehmende Raffinesse und Größenordnung von Cyberbedrohungen.'),
  ('WEF-TEC-03', NULL, 'Konzentration technologischer Macht', NULL, 'Monopolartige Kontrolle über digitale Infrastruktur und Daten.'),
  ('WEF-TEC-04', NULL, 'Digitale Ungleichheit', NULL, 'Ungleicher Zugang zu digitaler Infrastruktur und digitalen Kompetenzen.'),
  ('WEF-ECO', NULL, 'Wirtschaft', NULL, 'Finanzielle und wirtschaftliche Risiken.'),
  ('WEF-ECO-01', NULL, 'Schuldenkrisen', NULL, 'Zweifel an der Tragfähigkeit staatlicher und privatwirtschaftlicher Verschuldung.'),
  ('WEF-ECO-02', NULL, 'Konjunkturabschwung / Rezession', NULL, 'Anhaltende wirtschaftliche Schrumpfung mit Auswirkungen auf den Welthandel.'),
  ('WEF-ECO-03', NULL, 'Platzen einer Vermögenspreisblase', NULL, 'Zusammenbruch überbewerteter Vermögensmärkte (Immobilien, Aktien).'),
  ('WEF-ECO-04', NULL, 'Störung der Lieferketten', NULL, 'Anhaltende Störungen globaler Lieferketten.'),
  ('WEF-ECO-05', NULL, 'Energieversorgungskrise', NULL, 'Schwere Knappheit oder sprunghafter Preisanstieg auf den Energiemärkten.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'wef_global_risks'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
