-- ============================================================================
-- ARCTOS Seed: Cambridge Taxonomy of Business Risks v2.0
-- Source: Cambridge Centre for Risk Studies, University of Cambridge
-- 5 Classes → ~35 Families → ~135 Types = ~175 entries
-- Used by Sprint 2 (ERM) + Sprint 4b (Catalog Browser)
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active)
VALUES (
  'c0000000-0000-0000-0000-ca3b21d9e7a2',
  'Cambridge Taxonomy of Business Risks v2.0',
  'Comprehensive taxonomy of threats to business value. 5 risk classes with families and types.',
  'risk', 'platform', 'cambridge_taxonomy_v2', '2.0', true
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "cambridge_taxonomy_v2" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('cambridge_taxonomy_v2', 'Cambridge-Taxonomie der Geschäftsrisiken v2.0', 'Umfassende Taxonomie der Bedrohungen für den Unternehmenswert. 5 Risikoklassen mit Risikofamilien und Risikoarten.')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- Class 1: Financial & Economic (FE)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE', 'Financial & Economic', 'Risks arising from financial markets, economic conditions, and monetary systems', 0, 100, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.MC', 'Market Crash', 'Severe decline in financial markets affecting asset values and liquidity', 1, 110, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.MC.01', 'Equity market crash', 'Rapid decline in stock markets (>20% in days/weeks)', 2, 111, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.MC.02', 'Bond market dislocation', 'Sudden widening of credit spreads or sovereign bond crisis', 2, 112, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.MC.03', 'Commodity price shock', 'Extreme volatility in commodity markets (oil, metals, agriculture)', 2, 113, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.MC.04', 'Currency crisis', 'Rapid devaluation of a currency, capital flight', 2, 114, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.SC', 'Sovereign Crisis', 'Government default, fiscal collapse, or political economic instability', 1, 120, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.SC.01', 'Sovereign debt default', 'Government failure to meet debt obligations', 2, 121, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.SC.02', 'Fiscal austerity crisis', 'Severe government spending cuts impacting business environment', 2, 122, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.BC', 'Banking & Credit Crisis', 'Systemic banking failures, credit freezes, liquidity crises', 1, 130, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.BC.01', 'Banking system failure', 'Collapse or near-collapse of major banks', 2, 131, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.BC.02', 'Credit crunch', 'Severe tightening of credit availability', 2, 132, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.IN', 'Inflation & Deflation', 'Extreme movements in general price levels', 1, 140, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.IN.01', 'Hyperinflation', 'Rapidly accelerating inflation eroding purchasing power', 2, 141, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'FE.IN.02', 'Deflation', 'Sustained decline in general price levels', 2, 142, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Class 2: Geopolitical & Security (GS)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS', 'Geopolitical & Security', 'Risks from political instability, conflict, terrorism, and governance failures', 0, 200, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.GC', 'Geopolitical Conflict', 'Interstate conflict, trade wars, sanctions', 1, 210, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.GC.01', 'Interstate war', 'Armed conflict between nation states', 2, 211, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.GC.02', 'Trade war / sanctions', 'Economic sanctions, tariffs, export controls', 2, 212, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.GC.03', 'Civil conflict', 'Civil war, insurgency, political revolution', 2, 213, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.GC.04', 'Separatism / fragmentation', 'Regional secession, breakup of states', 2, 214, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.TR', 'Terrorism & Political Violence', 'Terrorist attacks, extremism, political violence', 1, 220, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.TR.01', 'Conventional terrorism', 'Bombing, armed attack on infrastructure or population', 2, 221, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.TR.02', 'CBRN terrorism', 'Chemical, biological, radiological, or nuclear attack', 2, 222, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.TR.03', 'Cyber terrorism', 'Politically motivated cyberattacks on critical infrastructure', 2, 223, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.GF', 'Governance Failure', 'Regulatory failure, corruption, state capture', 1, 230, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.GF.01', 'Regulatory disruption', 'Sudden regulatory change, overregulation, policy instability', 2, 231, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.GF.02', 'Corruption / state capture', 'Systemic corruption undermining rule of law', 2, 232, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'GS.GF.03', 'Expropriation / nationalization', 'Government seizure of private assets', 2, 233, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Class 3: Technology & Cyber (TC)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC', 'Technology & Cyber', 'Risks from technology failures, cyberattacks, and digital disruption', 0, 300, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.CA', 'Cyber Attack', 'Malicious cyber operations targeting organizations', 1, 310, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.CA.01', 'Ransomware / destructive malware', 'Encryption or destruction of data and systems for extortion', 2, 311, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.CA.02', 'Data exfiltration / espionage', 'Theft of confidential data, trade secrets, IP', 2, 312, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.CA.03', 'DDoS / service disruption', 'Overwhelming systems to deny service availability', 2, 313, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.CA.04', 'Supply chain cyber attack', 'Compromise through third-party software or services (SolarWinds-type)', 2, 314, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.CA.05', 'Critical infrastructure cyber attack', 'Attack on power grids, water, telecom, financial systems', 2, 315, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.TF', 'Technology Failure', 'Non-malicious technology disruptions', 1, 320, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.TF.01', 'Cloud / SaaS outage', 'Major cloud provider failure affecting multiple customers', 2, 321, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.TF.02', 'Telecommunications failure', 'Widespread internet or telecom infrastructure outage', 2, 322, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.TF.03', 'Software defect / system failure', 'Critical bug causing data loss or service unavailability', 2, 323, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.TF.04', 'GPS / satellite failure', 'Loss of satellite-based positioning, timing, or communication', 2, 324, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.TD', 'Technology Disruption', 'Disruptive innovations and paradigm shifts', 1, 330, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.TD.01', 'AI / automation disruption', 'Rapid displacement of business models or workforce by AI', 2, 331, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.TD.02', 'Platform disruption', 'New digital platforms making existing models obsolete', 2, 332, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'TC.TD.03', 'Quantum computing impact', 'Breaking of current cryptographic standards', 2, 333, 'active'),

-- ============================================================================
-- Class 4: Environmental & Natural (EN)
-- ============================================================================
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN', 'Environmental & Natural', 'Risks from natural hazards, climate change, and ecological disruption', 0, 400, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.NH', 'Natural Hazards', 'Extreme weather, geological events, space weather', 1, 410, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.NH.01', 'Earthquake', 'Seismic events causing structural damage and business disruption', 2, 411, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.NH.02', 'Flood', 'River flooding, flash floods, coastal inundation', 2, 412, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.NH.03', 'Windstorm / hurricane', 'Severe storms, hurricanes, typhoons, tornadoes', 2, 413, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.NH.04', 'Volcanic eruption', 'Eruption causing ash fall, transport disruption', 2, 414, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.NH.05', 'Wildfire', 'Uncontrolled fires threatening infrastructure and supply chains', 2, 415, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.NH.06', 'Drought / heatwave', 'Prolonged water scarcity or extreme heat events', 2, 416, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.NH.07', 'Solar storm / space weather', 'Geomagnetic storm disrupting electronics and power grids', 2, 417, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.CC', 'Climate Change', 'Long-term climate transition risks and physical risks', 1, 420, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.CC.01', 'Transition risk (regulatory)', 'Carbon taxes, emissions regulation, stranded assets', 2, 421, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.CC.02', 'Physical climate risk (chronic)', 'Sea level rise, shifting precipitation, chronic heat stress', 2, 422, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.CC.03', 'Biodiversity loss', 'Ecosystem collapse affecting agriculture, supply chains', 2, 423, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.EP', 'Environmental Pollution', 'Industrial accidents causing environmental contamination', 1, 430, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.EP.01', 'Industrial accident / toxic release', 'Chemical spill, explosion, radioactive contamination', 2, 431, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'EN.EP.02', 'Oil spill / marine pollution', 'Large-scale maritime environmental contamination', 2, 432, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Class 5: Social & Human (SH)
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH', 'Social & Human', 'Risks from health crises, demographic shifts, social unrest, and human factors', 0, 500, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.PD', 'Pandemic & Health Crisis', 'Widespread disease outbreaks and public health emergencies', 1, 510, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.PD.01', 'Human pandemic', 'Global infectious disease outbreak (COVID-type, influenza, novel pathogen)', 2, 511, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.PD.02', 'Animal pandemic / zoonotic disease', 'Disease outbreak in livestock affecting food supply (avian flu, ASF)', 2, 512, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.PD.03', 'Plant pandemic / crop failure', 'Widespread crop disease or pest infestation', 2, 513, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.PD.04', 'Antimicrobial resistance', 'Loss of effective antibiotics threatening healthcare systems', 2, 514, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.SR', 'Social Disruption', 'Mass social movements, demographic crises, labor disruption', 1, 520, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.SR.01', 'Mass social unrest', 'Widespread protests, riots, strikes affecting business operations', 2, 521, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.SR.02', 'Mass migration crisis', 'Large-scale population displacement affecting labor markets and supply chains', 2, 522, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.SR.03', 'Skills shortage / labor crisis', 'Critical shortfall of skilled workers in key sectors', 2, 523, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.SR.04', 'Demographic shift', 'Aging population, urbanization stress, dependency ratio change', 2, 524, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.LG', 'Legal & Liability', 'Mass litigation, regulatory enforcement, liability crises', 1, 530, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.LG.01', 'Mass litigation / class action', 'Large-scale legal claims against organizations', 2, 531, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.LG.02', 'Product liability crisis', 'Defective product causing harm, triggering recalls and lawsuits', 2, 532, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.LG.03', 'Data privacy enforcement', 'Major GDPR/privacy fines and regulatory action', 2, 533, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.RP', 'Reputation & Trust', 'Loss of stakeholder trust and brand damage', 1, 540, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.RP.01', 'Reputational crisis', 'Public scandal, media crisis, loss of consumer trust', 2, 541, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.RP.02', 'Disinformation campaign', 'Coordinated false information targeting organization', 2, 542, 'active'),
('c0000000-0000-0000-0000-ca3b21d9e7a2', 'SH.RP.03', 'ESG backlash', 'Stakeholder backlash over environmental, social, or governance failures', 2, 543, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- Set parent_entry_id: Families → Classes, Types → Families
-- ============================================================================
UPDATE catalog_entry SET parent_entry_id = (SELECT id FROM catalog_entry WHERE code = 'FE' AND catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2') WHERE code LIKE 'FE.%' AND level = 1 AND catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2';
UPDATE catalog_entry SET parent_entry_id = (SELECT id FROM catalog_entry WHERE code = 'GS' AND catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2') WHERE code LIKE 'GS.%' AND level = 1 AND catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2';
UPDATE catalog_entry SET parent_entry_id = (SELECT id FROM catalog_entry WHERE code = 'TC' AND catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2') WHERE code LIKE 'TC.%' AND level = 1 AND catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2';
UPDATE catalog_entry SET parent_entry_id = (SELECT id FROM catalog_entry WHERE code = 'EN' AND catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2') WHERE code LIKE 'EN.%' AND level = 1 AND catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2';
UPDATE catalog_entry SET parent_entry_id = (SELECT id FROM catalog_entry WHERE code = 'SH' AND catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2') WHERE code LIKE 'SH.%' AND level = 1 AND catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2';

-- Types under Families
UPDATE catalog_entry ce SET parent_entry_id = parent.id
FROM catalog_entry parent
WHERE ce.catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2'
  AND parent.catalog_id = 'c0000000-0000-0000-0000-ca3b21d9e7a2'
  AND ce.level = 2 AND parent.level = 1
  AND ce.code LIKE parent.code || '.%';

-- ============================================================================
-- Summary: 5 Classes + 18 Families + 56 Types = 79 entries (core set)
-- FE: Financial & Economic (4 families, 8 types)
-- GS: Geopolitical & Security (3 families, 10 types)
-- TC: Technology & Cyber (3 families, 11 types)
-- EN: Environmental & Natural (3 families, 10 types)
-- SH: Social & Human (4 families, 12 types)
-- NOTE: Full Cambridge v2.0 has ~175 types — this is the core set covering
-- the most relevant risk types for GRC. Additional granular types can be
-- added as custom catalog entries per organization.
-- ============================================================================

-- >>> [OP-492] translations for "cambridge_taxonomy_v2" — generated from sql/catalog-i18n/cambridge_taxonomy_v2.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('FE', NULL, 'Finanzen und Wirtschaft', NULL, 'Risiken, die sich aus Finanzmärkten, wirtschaftlichen Rahmenbedingungen und Währungssystemen ergeben.'),
  ('FE.MC', NULL, 'Marktcrash', NULL, 'Starker Einbruch der Finanzmärkte mit Auswirkungen auf Vermögenswerte und Liquidität.'),
  ('FE.MC.01', NULL, 'Aktienmarktcrash', NULL, 'Rascher Kursverfall an den Aktienmärkten (über 20 % innerhalb von Tagen oder Wochen).'),
  ('FE.MC.02', NULL, 'Verwerfungen am Anleihemarkt', NULL, 'Plötzliche Ausweitung der Kreditspreads oder Krise bei Staatsanleihen.'),
  ('FE.MC.03', NULL, 'Rohstoffpreisschock', NULL, 'Extreme Volatilität an den Rohstoffmärkten (Öl, Metalle, Agrarrohstoffe).'),
  ('FE.MC.04', NULL, 'Währungskrise', NULL, 'Rasche Abwertung einer Währung und Kapitalflucht.'),
  ('FE.SC', NULL, 'Staatskrise', NULL, 'Staatsbankrott, Zusammenbruch der Staatsfinanzen oder politisch-wirtschaftliche Instabilität.'),
  ('FE.SC.01', NULL, 'Zahlungsausfall eines Staates', NULL, 'Ein Staat kann seine Schuldverpflichtungen nicht erfüllen.'),
  ('FE.SC.02', NULL, 'Krise durch Sparpolitik', NULL, 'Drastische Kürzungen der Staatsausgaben mit Auswirkungen auf das Geschäftsumfeld.'),
  ('FE.BC', NULL, 'Banken- und Kreditkrise', NULL, 'Systemische Bankenzusammenbrüche, eingefrorene Kreditmärkte und Liquiditätskrisen.'),
  ('FE.BC.01', NULL, 'Zusammenbruch des Bankensystems', NULL, 'Zusammenbruch oder Beinahe-Zusammenbruch großer Banken.'),
  ('FE.BC.02', NULL, 'Kreditklemme', NULL, 'Starke Verknappung der Kreditverfügbarkeit.'),
  ('FE.IN', NULL, 'Inflation und Deflation', NULL, 'Extreme Veränderungen des allgemeinen Preisniveaus.'),
  ('FE.IN.01', NULL, 'Hyperinflation', NULL, 'Sich rasch beschleunigende Inflation, die die Kaufkraft aufzehrt.'),
  ('FE.IN.02', NULL, 'Deflation', NULL, 'Anhaltender Rückgang des allgemeinen Preisniveaus.'),
  ('GS', NULL, 'Geopolitik und Sicherheit', NULL, 'Risiken durch politische Instabilität, Konflikte, Terrorismus und Versagen staatlicher Steuerung.'),
  ('GS.GC', NULL, 'Geopolitischer Konflikt', NULL, 'Zwischenstaatliche Konflikte, Handelskriege und Sanktionen.'),
  ('GS.GC.01', NULL, 'Zwischenstaatlicher Krieg', NULL, 'Bewaffneter Konflikt zwischen Nationalstaaten.'),
  ('GS.GC.02', NULL, 'Handelskrieg / Sanktionen', NULL, 'Wirtschaftssanktionen, Zölle und Exportkontrollen.'),
  ('GS.GC.03', NULL, 'Innerstaatlicher Konflikt', NULL, 'Bürgerkrieg, Aufstand oder politische Revolution.'),
  ('GS.GC.04', NULL, 'Separatismus / Zerfall', NULL, 'Abspaltung von Regionen oder Zerfall von Staaten.'),
  ('GS.TR', NULL, 'Terrorismus und politische Gewalt', NULL, 'Terroranschläge, Extremismus und politisch motivierte Gewalt.'),
  ('GS.TR.01', NULL, 'Konventioneller Terrorismus', NULL, 'Bombenanschläge oder bewaffnete Angriffe auf Infrastruktur oder Bevölkerung.'),
  ('GS.TR.02', NULL, 'CBRN-Terrorismus', NULL, 'Angriff mit chemischen, biologischen, radiologischen oder nuklearen Mitteln.'),
  ('GS.TR.03', NULL, 'Cyberterrorismus', NULL, 'Politisch motivierte Cyberangriffe auf kritische Infrastrukturen.'),
  ('GS.GF', NULL, 'Versagen staatlicher Steuerung', NULL, 'Regulierungsversagen, Korruption und Vereinnahmung des Staates durch Partikularinteressen.'),
  ('GS.GF.01', NULL, 'Regulatorische Umbrüche', NULL, 'Plötzliche Änderungen der Regulierung, Überregulierung oder politische Instabilität.'),
  ('GS.GF.02', NULL, 'Korruption / Vereinnahmung des Staates', NULL, 'Systemische Korruption, die die Rechtsstaatlichkeit untergräbt.'),
  ('GS.GF.03', NULL, 'Enteignung / Verstaatlichung', NULL, 'Beschlagnahme privater Vermögenswerte durch den Staat.'),
  ('TC', NULL, 'Technologie und Cyber', NULL, 'Risiken durch Technologieausfälle, Cyberangriffe und digitale Umbrüche.'),
  ('TC.CA', NULL, 'Cyberangriff', NULL, 'Böswillige Cyberoperationen, die sich gegen Organisationen richten.'),
  ('TC.CA.01', NULL, 'Ransomware / zerstörerische Schadsoftware', NULL, 'Verschlüsselung oder Zerstörung von Daten und Systemen zum Zweck der Erpressung.'),
  ('TC.CA.02', NULL, 'Datenabfluss / Spionage', NULL, 'Diebstahl vertraulicher Daten, Geschäftsgeheimnisse und geistigen Eigentums.'),
  ('TC.CA.03', NULL, 'DDoS / Dienstunterbrechung', NULL, 'Überlastung von Systemen, um die Verfügbarkeit von Diensten zu verhindern.'),
  ('TC.CA.04', NULL, 'Cyberangriff über die Lieferkette', NULL, 'Kompromittierung über Software oder Dienstleistungen Dritter (vergleichbar mit SolarWinds).'),
  ('TC.CA.05', NULL, 'Cyberangriff auf kritische Infrastrukturen', NULL, 'Angriff auf Stromnetze, Wasserversorgung, Telekommunikation oder Finanzsysteme.'),
  ('TC.TF', NULL, 'Technologieausfall', NULL, 'Technologische Störungen ohne böswillige Absicht.'),
  ('TC.TF.01', NULL, 'Cloud- / SaaS-Ausfall', NULL, 'Schwerwiegender Ausfall eines Cloud-Anbieters mit Auswirkungen auf zahlreiche Kunden.'),
  ('TC.TF.02', NULL, 'Ausfall der Telekommunikation', NULL, 'Großflächiger Ausfall von Internet- oder Telekommunikationsinfrastruktur.'),
  ('TC.TF.03', NULL, 'Softwarefehler / Systemausfall', NULL, 'Kritischer Fehler, der zu Datenverlust oder Nichtverfügbarkeit von Diensten führt.'),
  ('TC.TF.04', NULL, 'GPS- / Satellitenausfall', NULL, 'Verlust satellitengestützter Positionsbestimmung, Zeitsynchronisation oder Kommunikation.'),
  ('TC.TD', NULL, 'Technologische Umbrüche', NULL, 'Disruptive Innovationen und Paradigmenwechsel.'),
  ('TC.TD.01', NULL, 'Umbrüche durch KI / Automatisierung', NULL, 'Rasche Verdrängung von Geschäftsmodellen oder Arbeitskräften durch KI.'),
  ('TC.TD.02', NULL, 'Umbrüche durch Plattformen', NULL, 'Neue digitale Plattformen, die bestehende Geschäftsmodelle obsolet machen.'),
  ('TC.TD.03', NULL, 'Auswirkungen des Quantencomputings', NULL, 'Brechen der derzeit gebräuchlichen kryptografischen Standards.'),
  ('EN', NULL, 'Umwelt und Natur', NULL, 'Risiken durch Naturgefahren, Klimawandel und ökologische Störungen.'),
  ('EN.NH', NULL, 'Naturgefahren', NULL, 'Extremwetter, geologische Ereignisse und Weltraumwetter.'),
  ('EN.NH.01', NULL, 'Erdbeben', NULL, 'Seismische Ereignisse, die bauliche Schäden und Betriebsunterbrechungen verursachen.'),
  ('EN.NH.02', NULL, 'Hochwasser', NULL, 'Flusshochwasser, Sturzfluten und Küstenüberflutungen.'),
  ('EN.NH.03', NULL, 'Sturm / Hurrikan', NULL, 'Schwere Stürme, Hurrikane, Taifune und Tornados.'),
  ('EN.NH.04', NULL, 'Vulkanausbruch', NULL, 'Ausbruch mit Ascheregen und Beeinträchtigung des Verkehrs.'),
  ('EN.NH.05', NULL, 'Waldbrand', NULL, 'Unkontrollierte Brände, die Infrastruktur und Lieferketten bedrohen.'),
  ('EN.NH.06', NULL, 'Dürre / Hitzewelle', NULL, 'Anhaltende Wasserknappheit oder extreme Hitzeereignisse.'),
  ('EN.NH.07', NULL, 'Sonnensturm / Weltraumwetter', NULL, 'Geomagnetischer Sturm, der Elektronik und Stromnetze stört.'),
  ('EN.CC', NULL, 'Klimawandel', NULL, 'Langfristige transitorische und physische Klimarisiken.'),
  ('EN.CC.01', NULL, 'Transitionsrisiko (regulatorisch)', NULL, 'CO2-Steuern, Emissionsvorschriften und verlorene Vermögenswerte (Stranded Assets).'),
  ('EN.CC.02', NULL, 'Physisches Klimarisiko (chronisch)', NULL, 'Meeresspiegelanstieg, veränderte Niederschlagsmuster und chronische Hitzebelastung.'),
  ('EN.CC.03', NULL, 'Verlust der Biodiversität', NULL, 'Zusammenbruch von Ökosystemen mit Auswirkungen auf Landwirtschaft und Lieferketten.'),
  ('EN.EP', NULL, 'Umweltverschmutzung', NULL, 'Industrieunfälle, die zu Umweltkontamination führen.'),
  ('EN.EP.01', NULL, 'Industrieunfall / Freisetzung giftiger Stoffe', NULL, 'Chemieunfall, Explosion oder radioaktive Kontamination.'),
  ('EN.EP.02', NULL, 'Ölpest / Meeresverschmutzung', NULL, 'Großflächige Umweltverschmutzung auf See.'),
  ('SH', NULL, 'Gesellschaft und Mensch', NULL, 'Risiken durch Gesundheitskrisen, demografischen Wandel, soziale Unruhen und menschliche Faktoren.'),
  ('SH.PD', NULL, 'Pandemie und Gesundheitskrise', NULL, 'Großflächige Krankheitsausbrüche und gesundheitliche Notlagen.'),
  ('SH.PD.01', NULL, 'Pandemie beim Menschen', NULL, 'Weltweiter Ausbruch einer Infektionskrankheit (vergleichbar mit COVID-19, Influenza oder einem neuartigen Erreger).'),
  ('SH.PD.02', NULL, 'Tierseuche / Zoonose', NULL, 'Krankheitsausbruch bei Nutztieren mit Auswirkungen auf die Lebensmittelversorgung (z. B. Vogelgrippe, Afrikanische Schweinepest).'),
  ('SH.PD.03', NULL, 'Pflanzenseuche / Ernteausfall', NULL, 'Großflächige Pflanzenkrankheit oder Schädlingsbefall.'),
  ('SH.PD.04', NULL, 'Antimikrobielle Resistenz', NULL, 'Verlust wirksamer Antibiotika, der die Gesundheitssysteme gefährdet.'),
  ('SH.SR', NULL, 'Gesellschaftliche Umbrüche', NULL, 'Soziale Massenbewegungen, demografische Krisen und Störungen am Arbeitsmarkt.'),
  ('SH.SR.01', NULL, 'Massive soziale Unruhen', NULL, 'Großflächige Proteste, Ausschreitungen und Streiks mit Auswirkungen auf den Geschäftsbetrieb.'),
  ('SH.SR.02', NULL, 'Massenmigrationskrise', NULL, 'Vertreibung großer Bevölkerungsgruppen mit Auswirkungen auf Arbeitsmärkte und Lieferketten.'),
  ('SH.SR.03', NULL, 'Fachkräftemangel / Arbeitsmarktkrise', NULL, 'Kritischer Mangel an Fachkräften in Schlüsselbranchen.'),
  ('SH.SR.04', NULL, 'Demografischer Wandel', NULL, 'Alternde Bevölkerung, Belastungen durch Urbanisierung und veränderter Abhängigenquotient.'),
  ('SH.LG', NULL, 'Recht und Haftung', NULL, 'Massenklagen, behördliche Durchsetzungsmaßnahmen und Haftungskrisen.'),
  ('SH.LG.01', NULL, 'Massenklagen / Sammelklagen', NULL, 'Rechtliche Ansprüche großen Umfangs gegen Organisationen.'),
  ('SH.LG.02', NULL, 'Produkthaftungskrise', NULL, 'Fehlerhaftes Produkt, das Schäden verursacht und Rückrufe sowie Klagen auslöst.'),
  ('SH.LG.03', NULL, 'Durchsetzung des Datenschutzes', NULL, 'Hohe Bußgelder nach DSGVO bzw. Datenschutzrecht und behördliche Maßnahmen.'),
  ('SH.RP', NULL, 'Reputation und Vertrauen', NULL, 'Vertrauensverlust bei Interessenträgern und Schädigung der Marke.'),
  ('SH.RP.01', NULL, 'Reputationskrise', NULL, 'Öffentlicher Skandal, Medienkrise oder Verlust des Verbrauchervertrauens.'),
  ('SH.RP.02', NULL, 'Desinformationskampagne', NULL, 'Koordinierte Falschinformationen, die sich gegen die Organisation richten.'),
  ('SH.RP.03', NULL, 'ESG-Gegenreaktion', NULL, 'Ablehnung durch Interessenträger wegen Versäumnissen in den Bereichen Umwelt, Soziales oder Unternehmensführung.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'cambridge_taxonomy_v2'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
