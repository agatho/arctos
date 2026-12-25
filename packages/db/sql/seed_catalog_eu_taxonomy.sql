-- Seed: EU Taxonomy for Sustainable Activities
-- 6 Environmental Objectives + DNSH + Minimum Safeguards

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, language, is_active, target_modules)
VALUES (
  gen_random_uuid(),
  'EU Taxonomy — Sustainable Activities',
  'EU Taxonomy Regulation: 6 environmental objectives with technical screening criteria, DNSH (Do No Significant Harm) criteria, and Minimum Safeguards. Mandatory for CSRD-reporting companies.',
  'control',
  'platform',
  'eu_taxonomy_2023',
  '2023',
  'en',
  true,
  ARRAY['esg']
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "eu_taxonomy_2023" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('eu_taxonomy_2023', 'EU-Taxonomie – nachhaltige Wirtschaftstätigkeiten', 'EU-Taxonomieverordnung: 6 Umweltziele mit technischen Bewertungskriterien, DNSH-Kriterien (keine erhebliche Beeinträchtigung) und Mindestschutz. Verpflichtend für Unternehmen, die nach der CSRD berichten.')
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
  ('OBJ1', 'Climate Change Mitigation', 'Klimaschutz', 'Substantial contribution to stabilization of GHG concentrations consistent with Paris Agreement', 0, 1),
  ('OBJ2', 'Climate Change Adaptation', 'Anpassung an den Klimawandel', 'Substantial contribution to reducing or preventing adverse impact of current/expected climate', 0, 2),
  ('OBJ3', 'Sustainable Use of Water and Marine Resources', 'Nachhaltige Nutzung von Wasserressourcen', 'Substantial contribution to achieving good status of water bodies', 0, 3),
  ('OBJ4', 'Transition to Circular Economy', 'Übergang zur Kreislaufwirtschaft', 'Substantial contribution to circular economy including waste prevention and recycling', 0, 4),
  ('OBJ5', 'Pollution Prevention and Control', 'Vermeidung und Verminderung der Umweltverschmutzung', 'Substantial contribution to preventing or reducing pollutant emissions', 0, 5),
  ('OBJ6', 'Protection of Biodiversity and Ecosystems', 'Schutz der Biodiversität und Ökosysteme', 'Substantial contribution to protecting, conserving or restoring biodiversity', 0, 6),
  ('DNSH', 'Do No Significant Harm', 'Keine erhebliche Beeinträchtigung', 'Activity does not significantly harm any of the other 5 environmental objectives', 0, 7),
  ('MS', 'Minimum Safeguards', 'Mindestschutzmaßnahmen', 'Compliance with OECD Guidelines, UN Guiding Principles on Business and Human Rights, ILO Core Conventions', 0, 8),
  ('ART8', 'Article 8 Disclosure (Non-financial)', 'Artikel 8 Offenlegung', 'Taxonomy-eligible and taxonomy-aligned KPIs: turnover, CapEx, OpEx', 0, 9),
  ('KPI-T', 'Turnover KPI', 'Umsatz-KPI', 'Proportion of taxonomy-eligible and taxonomy-aligned turnover', 1, 10),
  ('KPI-C', 'CapEx KPI', 'CapEx-KPI', 'Proportion of taxonomy-eligible and taxonomy-aligned capital expenditure', 1, 11),
  ('KPI-O', 'OpEx KPI', 'OpEx-KPI', 'Proportion of taxonomy-eligible and taxonomy-aligned operating expenditure', 1, 12),
  ('TSC', 'Technical Screening Criteria', 'Technische Bewertungskriterien', 'Activity-specific criteria determining substantial contribution', 0, 13),
  ('NACE', 'NACE Activity Mapping', 'NACE-Aktivitätszuordnung', 'Mapping of eligible activities to NACE codes', 0, 14)
) AS e(code, name, name_de, description, level, sort_order)
WHERE c.source = 'eu_taxonomy_2023'
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "eu_taxonomy_2023" — generated from sql/catalog-i18n/eu_taxonomy_2023.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('OBJ1', NULL, 'Klimaschutz', NULL, 'Wesentlicher Beitrag zur Stabilisierung der Treibhausgaskonzentrationen im Einklang mit dem Übereinkommen von Paris.'),
  ('OBJ2', NULL, 'Anpassung an den Klimawandel', NULL, 'Wesentlicher Beitrag zur Verringerung oder Vermeidung nachteiliger Auswirkungen des derzeitigen oder erwarteten Klimas.'),
  ('OBJ3', NULL, 'Nachhaltige Nutzung und Schutz von Wasser- und Meeresressourcen', NULL, 'Wesentlicher Beitrag zur Erreichung eines guten Zustands der Gewässer.'),
  ('OBJ4', NULL, 'Übergang zur Kreislaufwirtschaft', NULL, 'Wesentlicher Beitrag zur Kreislaufwirtschaft einschließlich Abfallvermeidung und Recycling.'),
  ('OBJ5', NULL, 'Vermeidung und Verminderung der Umweltverschmutzung', NULL, 'Wesentlicher Beitrag zur Vermeidung oder Verringerung von Schadstoffemissionen.'),
  ('OBJ6', NULL, 'Schutz der Biodiversität und Ökosysteme', NULL, 'Wesentlicher Beitrag zum Schutz, zur Erhaltung oder zur Wiederherstellung der Biodiversität.'),
  ('DNSH', NULL, 'Keine erhebliche Beeinträchtigung', NULL, 'Die Tätigkeit beeinträchtigt keines der übrigen fünf Umweltziele erheblich (Do No Significant Harm).'),
  ('MS', NULL, 'Mindestschutz', NULL, 'Einhaltung der OECD-Leitsätze, der UN-Leitprinzipien für Wirtschaft und Menschenrechte und der ILO-Kernarbeitsnormen.'),
  ('ART8', NULL, 'Artikel 8 Offenlegung', NULL, 'Leistungsindikatoren (KPIs) zu taxonomiefähigen und taxonomiekonformen Umsatzerlösen, Investitionsausgaben (CapEx) und Betriebsausgaben (OpEx).'),
  ('KPI-T', NULL, 'Umsatz-KPI', NULL, 'Anteil der taxonomiefähigen und taxonomiekonformen Umsatzerlöse.'),
  ('KPI-C', NULL, 'CapEx-KPI', NULL, 'Anteil der taxonomiefähigen und taxonomiekonformen Investitionsausgaben.'),
  ('KPI-O', NULL, 'OpEx-KPI', NULL, 'Anteil der taxonomiefähigen und taxonomiekonformen Betriebsausgaben.'),
  ('TSC', NULL, 'Technische Bewertungskriterien', NULL, 'Tätigkeitsspezifische Kriterien, anhand derer ein wesentlicher Beitrag festgestellt wird.'),
  ('NACE', NULL, 'NACE-Aktivitätszuordnung', NULL, 'Zuordnung der taxonomiefähigen Tätigkeiten zu NACE-Codes.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'eu_taxonomy_2023'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
