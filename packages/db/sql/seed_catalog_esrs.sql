-- ============================================================================
-- ARCTOS Seed: ESRS / CSRD — European Sustainability Reporting Standards
-- Source: EFRAG ESRS Set 1 (Delegated Regulation EU 2023/2772)
-- Structure: Standards (Level 0) -> Disclosure requirements (Level 1)
-- Target Modules: esg
-- ============================================================================

INSERT INTO catalog (id, name, description, catalog_type, scope, source, version, is_active, target_modules)
VALUES (
  'c0000000-0000-0000-0000-e525c52d0000',
  'ESRS / CSRD',
  'European Sustainability Reporting Standards — Disclosure requirements under the Corporate Sustainability Reporting Directive (CSRD). Cross-cutting standards (ESRS 1-2), environmental (E1-E5), social (S1-S4), and governance (G1).',
  'control', 'platform', 'esrs_csrd', '2023', true, '{esg}'
) ON CONFLICT DO NOTHING;

-- >>> [OP-527] German name of catalog "esrs_csrd" — generated from sql/catalog-names-i18n.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog AS c
SET name_de = v.name_de,
    description_de = v.description_de,
    updated_at = now()
FROM (VALUES
  ('esrs_csrd', 'ESRS / CSRD', 'Europäische Standards für die Nachhaltigkeitsberichterstattung – Angabepflichten nach der Richtlinie zur Nachhaltigkeitsberichterstattung von Unternehmen (CSRD). Übergreifende Standards (ESRS 1–2), Umwelt (E1–E5), Soziales (S1–S4) und Unternehmensführung (G1).')
) AS v(source, name_de, description_de)
WHERE c.source = v.source
  AND c.scope = 'platform'
  AND (c.name_de, c.description_de)
      IS DISTINCT FROM (v.name_de, v.description_de);
-- <<< [OP-527] end of generated catalog name

-- ============================================================================
-- ESRS 1: General requirements
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 1', 'General requirements', 'General principles, structure and conventions for sustainability reporting under ESRS', 0, 100, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 1-GP', 'General principles', 'Materiality, due diligence, value chain, time horizons, preparation and presentation of sustainability information', 1, 101, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- ESRS 2: General disclosures
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2', 'General disclosures', 'General disclosures applicable to all undertakings regardless of materiality assessment', 0, 200, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 BP-1', 'General basis for preparation of sustainability statements', 'Scope of consolidation, information about upstream and downstream value chain, and any exemptions used', 1, 201, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 BP-2', 'Disclosures in relation to specific circumstances', 'Information on changes in preparation and presentation, errors in prior periods, and disclosures stemming from other legislation', 1, 202, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 GOV-1', 'The role of the administrative, management and supervisory bodies', 'Composition, roles and responsibilities of governance bodies with regard to sustainability matters', 1, 203, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 GOV-2', 'Information provided to and sustainability matters addressed by the undertaking''s administrative, management and supervisory bodies', 'How governance bodies are informed about sustainability matters and how these matters are addressed', 1, 204, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 GOV-3', 'Integration of sustainability-related performance in incentive schemes', 'Whether and how sustainability-related performance is integrated into incentive schemes', 1, 205, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 GOV-4', 'Statement on due diligence', 'Mapping of information provided in sustainability statements to the due diligence process steps', 1, 206, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 GOV-5', 'Risk management and internal controls over sustainability reporting', 'Main features of the risk management and internal control system in relation to sustainability reporting', 1, 207, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 SBM-1', 'Strategy, business model and value chain', 'Key elements of strategy, business model and value chain, including sustainability-related aspects', 1, 208, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 SBM-2', 'Interests and views of stakeholders', 'How interests and views of stakeholders are taken into account by the undertaking''s strategy and business model', 1, 209, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 SBM-3', 'Material impacts, risks and opportunities and their interaction with strategy and business model', 'Description of material impacts, risks and opportunities and how they interact with strategy and business model', 1, 210, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 IRO-1', 'Description of the processes to identify and assess material impacts, risks and opportunities', 'Methodologies and processes used to identify material sustainability impacts, risks and opportunities', 1, 211, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 IRO-2', 'Disclosure requirements in ESRS covered by the undertaking''s sustainability statements', 'List of sustainability matters assessed to be material and the related ESRS disclosure requirements reported', 1, 212, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS 2 MDR', 'Minimum disclosure requirements for policies, actions, targets and metrics', 'Minimum disclosure requirement structure applicable to each topical ESRS', 1, 213, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- ESRS E1: Climate change
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E1', 'Climate change', 'Disclosure requirements related to climate change mitigation and adaptation', 0, 300, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E1-1', 'Transition plan for climate change mitigation', 'The undertaking''s transition plan for climate change mitigation, including targets, actions and resources', 1, 301, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E1-2', 'Policies related to climate change mitigation and adaptation', 'Policies adopted to manage material impacts, risks and opportunities related to climate change', 1, 302, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E1-3', 'Actions and resources in relation to climate change policies', 'Key actions taken and resources allocated to implement climate change policies and achieve targets', 1, 303, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E1-4', 'Targets related to climate change mitigation and adaptation', 'Climate-related targets set by the undertaking, including GHG emission reduction targets', 1, 304, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E1-5', 'Energy consumption and mix', 'Information on energy consumption and energy mix, including the share of renewable energy', 1, 305, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E1-6', 'Gross Scopes 1, 2, 3 and Total GHG emissions', 'Gross GHG emissions in Scope 1, 2, 3, and total, in metric tons of CO2 equivalent', 1, 306, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E1-7', 'GHG removals and GHG mitigation projects financed through carbon credits', 'GHG removals from own operations, and GHG emission reductions or removals from carbon credits', 1, 307, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E1-8', 'Internal carbon pricing', 'Whether the undertaking applies internal carbon pricing schemes and the related details', 1, 308, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E1-9', 'Anticipated financial effects from material physical and transition risks and potential climate-related opportunities', 'Anticipated financial effects of material physical risks, transition risks and climate-related opportunities', 1, 309, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- ESRS E2: Pollution
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E2', 'Pollution', 'Disclosure requirements related to pollution of air, water and soil', 0, 400, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E2-1', 'Policies related to pollution', 'Policies adopted to manage material impacts, risks and opportunities related to pollution prevention and control', 1, 401, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E2-2', 'Actions and resources related to pollution', 'Key actions taken and resources allocated to implement pollution-related policies and achieve targets', 1, 402, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E2-3', 'Targets related to pollution', 'Pollution-related targets set by the undertaking', 1, 403, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E2-4', 'Pollution of air, water and soil', 'Amounts of pollutants emitted to air, water and soil, including microplastics', 1, 404, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E2-5', 'Substances of concern and substances of very high concern', 'Information on substances of concern and SVHC produced or used', 1, 405, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E2-6', 'Anticipated financial effects from material pollution-related risks and opportunities', 'Anticipated financial effects of material pollution-related risks and opportunities', 1, 406, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- ESRS E3: Water and marine resources
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E3', 'Water and marine resources', 'Disclosure requirements related to water and marine resources', 0, 500, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E3-1', 'Policies related to water and marine resources', 'Policies adopted to manage material impacts, risks and opportunities related to water and marine resources', 1, 501, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E3-2', 'Actions and resources related to water and marine resources', 'Key actions taken and resources allocated to implement water and marine resources policies', 1, 502, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E3-3', 'Targets related to water and marine resources', 'Water and marine resources-related targets set by the undertaking', 1, 503, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E3-4', 'Water consumption', 'Information on water consumption including total water consumption and water consumption in areas at risk', 1, 504, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E3-5', 'Anticipated financial effects from material water and marine resources-related risks and opportunities', 'Anticipated financial effects of material water and marine resources-related risks and opportunities', 1, 505, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- ESRS E4: Biodiversity and ecosystems
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E4', 'Biodiversity and ecosystems', 'Disclosure requirements related to biodiversity and ecosystems', 0, 600, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E4-1', 'Transition plan on biodiversity and ecosystems', 'Transition plan and consideration of biodiversity and ecosystems in strategy and business model', 1, 601, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E4-2', 'Policies related to biodiversity and ecosystems', 'Policies adopted to manage material impacts, risks and opportunities related to biodiversity and ecosystems', 1, 602, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E4-3', 'Actions and resources related to biodiversity and ecosystems', 'Key actions taken and resources allocated to implement biodiversity and ecosystems policies', 1, 603, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E4-4', 'Targets related to biodiversity and ecosystems', 'Biodiversity and ecosystems-related targets set by the undertaking', 1, 604, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E4-5', 'Impact metrics related to biodiversity and ecosystems change', 'Information on material impact drivers and metrics related to biodiversity and ecosystems change', 1, 605, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E4-6', 'Anticipated financial effects from material biodiversity and ecosystem-related risks and opportunities', 'Anticipated financial effects of material biodiversity and ecosystem-related risks and opportunities', 1, 606, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- ESRS E5: Resource use and circular economy
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E5', 'Resource use and circular economy', 'Disclosure requirements related to resource use and circular economy', 0, 700, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E5-1', 'Policies related to resource use and circular economy', 'Policies adopted to manage material impacts, risks and opportunities related to resource use and circular economy', 1, 701, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E5-2', 'Actions and resources related to resource use and circular economy', 'Key actions taken and resources allocated to implement resource use and circular economy policies', 1, 702, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E5-3', 'Targets related to resource use and circular economy', 'Resource use and circular economy-related targets set by the undertaking', 1, 703, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E5-4', 'Resource inflows', 'Information on material resource inflows including the circularity of material resource inflows', 1, 704, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E5-5', 'Resource outflows', 'Information on resource outflows including products, materials, and waste', 1, 705, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS E5-6', 'Anticipated financial effects from material resource use and circular economy-related risks and opportunities', 'Anticipated financial effects of material resource use and circular economy-related risks and opportunities', 1, 706, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- ESRS S1: Own workforce
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1', 'Own workforce', 'Disclosure requirements related to the undertaking''s own workforce', 0, 800, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-1', 'Policies related to own workforce', 'Policies to manage material impacts, risks and opportunities related to own workforce', 1, 801, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-2', 'Processes for engaging with own workers and workers'' representatives about impacts', 'General and specific processes for engaging with own workforce and their representatives', 1, 802, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-3', 'Processes to remediate negative impacts and channels for own workers to raise concerns', 'Processes to remediate negative impacts and channels for own workers to raise grievances', 1, 803, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-4', 'Taking action on material impacts on own workforce, and approaches to managing material risks and pursuing material opportunities related to own workforce, and effectiveness of those actions', 'Actions taken, planned or underway to prevent, mitigate or remediate material negative impacts on own workforce', 1, 804, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-5', 'Targets related to managing material negative impacts, advancing positive impacts, and managing material risks and opportunities', 'Time-bound and outcome-oriented targets related to own workforce', 1, 805, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-6', 'Characteristics of the undertaking''s employees', 'Key characteristics of employees including headcount, gender breakdown, country breakdown and employment type', 1, 806, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-7', 'Characteristics of non-employee workers in the undertaking''s own workforce', 'Key characteristics of non-employee workers in the own workforce including type of engagement and headcount', 1, 807, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-8', 'Collective bargaining coverage and social dialogue', 'Extent to which employment terms are determined or influenced by collective bargaining agreements and extent of social dialogue', 1, 808, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-9', 'Diversity metrics', 'Gender distribution at top management and age distribution of employees', 1, 809, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-10', 'Adequate wages', 'Whether all employees are paid an adequate wage and the methodology used', 1, 810, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-11', 'Social protection', 'Whether all employees are covered by social protection against loss of income', 1, 811, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-12', 'Persons with disabilities', 'Percentage of employees with disabilities', 1, 812, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-13', 'Training and skills development metrics', 'Extent to which training and skills development is provided to own workforce', 1, 813, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-14', 'Health and safety metrics', 'Information on work-related injuries, ill health and fatalities', 1, 814, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-15', 'Work-life balance metrics', 'Percentage of employees entitled to and taking family-related leave', 1, 815, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-16', 'Compensation metrics (pay gap and total compensation)', 'Gender pay gap and ratio of CEO total compensation to median employee compensation', 1, 816, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S1-17', 'Incidents, complaints and severe human rights impacts', 'Work-related incidents, complaints and severe human rights impacts connected to own workforce', 1, 817, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- ESRS S2: Workers in the value chain
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S2', 'Workers in the value chain', 'Disclosure requirements related to workers in the value chain', 0, 900, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S2-1', 'Policies related to value chain workers', 'Policies to manage material impacts, risks and opportunities related to workers in the value chain', 1, 901, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S2-2', 'Processes for engaging with value chain workers about impacts', 'General and specific processes for engaging with value chain workers about actual and potential impacts', 1, 902, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S2-3', 'Processes to remediate negative impacts and channels for value chain workers to raise concerns', 'Processes to remediate negative impacts and grievance mechanisms for value chain workers', 1, 903, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S2-4', 'Taking action on material impacts on value chain workers', 'Actions taken, planned or underway to prevent, mitigate or remediate negative impacts on value chain workers', 1, 904, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S2-5', 'Targets related to managing material negative impacts, advancing positive impacts, and managing material risks and opportunities', 'Time-bound and outcome-oriented targets related to value chain workers', 1, 905, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- ESRS S3: Affected communities
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S3', 'Affected communities', 'Disclosure requirements related to affected communities', 0, 1000, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S3-1', 'Policies related to affected communities', 'Policies to manage material impacts, risks and opportunities related to affected communities', 1, 1001, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S3-2', 'Processes for engaging with affected communities about impacts', 'General and specific processes for engaging with affected communities about actual and potential impacts', 1, 1002, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S3-3', 'Processes to remediate negative impacts and channels for affected communities to raise concerns', 'Processes to remediate negative impacts and grievance mechanisms for affected communities', 1, 1003, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S3-4', 'Taking action on material impacts on affected communities', 'Actions taken, planned or underway to prevent, mitigate or remediate negative impacts on affected communities', 1, 1004, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S3-5', 'Targets related to managing material negative impacts, advancing positive impacts, and managing material risks and opportunities', 'Time-bound and outcome-oriented targets related to affected communities', 1, 1005, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- ESRS S4: Consumers and end-users
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S4', 'Consumers and end-users', 'Disclosure requirements related to consumers and end-users', 0, 1100, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S4-1', 'Policies related to consumers and end-users', 'Policies to manage material impacts, risks and opportunities related to consumers and end-users', 1, 1101, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S4-2', 'Processes for engaging with consumers and end-users about impacts', 'General and specific processes for engaging with consumers and end-users about actual and potential impacts', 1, 1102, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S4-3', 'Processes to remediate negative impacts and channels for consumers and end-users to raise concerns', 'Processes to remediate negative impacts and grievance mechanisms for consumers and end-users', 1, 1103, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S4-4', 'Taking action on material impacts on consumers and end-users', 'Actions taken, planned or underway to prevent, mitigate or remediate negative impacts on consumers and end-users', 1, 1104, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS S4-5', 'Targets related to managing material negative impacts, advancing positive impacts, and managing material risks and opportunities', 'Time-bound and outcome-oriented targets related to consumers and end-users', 1, 1105, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- ============================================================================
-- ESRS G1: Business conduct
-- ============================================================================
INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status) VALUES
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS G1', 'Business conduct', 'Disclosure requirements related to business conduct including anti-corruption, political engagement and payment practices', 0, 1200, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS G1-1', 'Business conduct policies and corporate culture', 'Policies with respect to business conduct matters and how the undertaking fosters its corporate culture', 1, 1201, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS G1-2', 'Management of relationships with suppliers', 'Information about the management of relationships with suppliers and the related impacts on the supply chain', 1, 1202, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS G1-3', 'Prevention and detection of corruption and bribery', 'Procedures and measures in place for the prevention and detection of corruption and bribery', 1, 1203, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS G1-4', 'Incidents of corruption or bribery', 'Information on confirmed incidents of corruption or bribery', 1, 1204, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS G1-5', 'Political influence and lobbying activities', 'Information on activities and commitments related to political influence and lobbying', 1, 1205, 'active'),
('c0000000-0000-0000-0000-e525c52d0000', 'ESRS G1-6', 'Payment practices', 'Information on payment practices especially with regard to late payment to small and medium enterprises', 1, 1206, 'active')
ON CONFLICT (catalog_id, code) DO NOTHING;

-- >>> [OP-492] translations for "esrs_csrd" — generated from sql/catalog-i18n/esrs_csrd.json, do not edit by hand
-- Regenerate: npx tsx src/generate-catalog-translations.ts (from packages/db)
UPDATE catalog_entry AS ce
SET name = COALESCE(v.name, ce.name),
    name_de = v.name_de,
    description = COALESCE(v.description, ce.description),
    description_de = COALESCE(v.description_de, ce.description_de)
FROM catalog AS c, (VALUES
  ('ESRS 1', NULL, 'Allgemeine Anforderungen', NULL, 'Allgemeine Grundsätze, Aufbau und Konventionen für die Nachhaltigkeitsberichterstattung nach den ESRS.'),
  ('ESRS 1-GP', NULL, 'Allgemeine Grundsätze', NULL, 'Wesentlichkeit, Sorgfaltspflicht, Wertschöpfungskette, Zeithorizonte sowie Erstellung und Darstellung von Nachhaltigkeitsinformationen.'),
  ('ESRS 2', NULL, 'Allgemeine Angaben', NULL, 'Allgemeine Angaben, die unabhängig vom Ergebnis der Wesentlichkeitsbewertung für alle Unternehmen gelten.'),
  ('ESRS 2 BP-1', NULL, 'Allgemeine Grundlagen für die Erstellung der Nachhaltigkeitserklärung', NULL, 'Konsolidierungskreis, Informationen über die vor- und nachgelagerte Wertschöpfungskette sowie in Anspruch genommene Ausnahmen.'),
  ('ESRS 2 BP-2', NULL, 'Angaben im Zusammenhang mit konkreten Umständen', NULL, 'Informationen über Änderungen bei Erstellung und Darstellung, Fehler in früheren Berichtszeiträumen und Angaben, die sich aus anderen Rechtsvorschriften ergeben.'),
  ('ESRS 2 GOV-1', NULL, 'Die Rolle der Verwaltungs-, Leitungs- und Aufsichtsorgane', NULL, 'Zusammensetzung, Rollen und Zuständigkeiten der Governance-Organe in Bezug auf Nachhaltigkeitsaspekte.'),
  ('ESRS 2 GOV-2', NULL, 'Informationen und Nachhaltigkeitsaspekte, mit denen sich die Verwaltungs-, Leitungs- und Aufsichtsorgane des Unternehmens befassen', NULL, 'Wie die Governance-Organe über Nachhaltigkeitsaspekte informiert werden und wie sie sich mit diesen Aspekten befassen.'),
  ('ESRS 2 GOV-3', NULL, 'Einbeziehung der nachhaltigkeitsbezogenen Leistung in Anreizsysteme', NULL, 'Ob und wie die nachhaltigkeitsbezogene Leistung in Anreizsysteme einbezogen wird.'),
  ('ESRS 2 GOV-4', NULL, 'Erklärung zur Sorgfaltspflicht', NULL, 'Zuordnung der in der Nachhaltigkeitserklärung enthaltenen Informationen zu den Schritten des Verfahrens zur Erfüllung der Sorgfaltspflicht.'),
  ('ESRS 2 GOV-5', NULL, 'Risikomanagement und interne Kontrollen in Bezug auf die Nachhaltigkeitsberichterstattung', NULL, 'Wesentliche Merkmale des Risikomanagements und des internen Kontrollsystems im Zusammenhang mit der Nachhaltigkeitsberichterstattung.'),
  ('ESRS 2 SBM-1', NULL, 'Strategie, Geschäftsmodell und Wertschöpfungskette', NULL, 'Zentrale Elemente von Strategie, Geschäftsmodell und Wertschöpfungskette einschließlich nachhaltigkeitsbezogener Aspekte.'),
  ('ESRS 2 SBM-2', NULL, 'Interessen und Standpunkte der Interessenträger', NULL, 'Wie die Interessen und Standpunkte der Interessenträger in Strategie und Geschäftsmodell des Unternehmens berücksichtigt werden.'),
  ('ESRS 2 SBM-3', NULL, 'Wesentliche Auswirkungen, Risiken und Chancen und ihr Zusammenspiel mit Strategie und Geschäftsmodell', NULL, 'Beschreibung der wesentlichen Auswirkungen, Risiken und Chancen und ihres Zusammenspiels mit Strategie und Geschäftsmodell.'),
  ('ESRS 2 IRO-1', NULL, 'Beschreibung der Verfahren zur Ermittlung und Bewertung der wesentlichen Auswirkungen, Risiken und Chancen', NULL, 'Methoden und Verfahren, mit denen wesentliche nachhaltigkeitsbezogene Auswirkungen, Risiken und Chancen ermittelt werden.'),
  ('ESRS 2 IRO-2', NULL, 'In ESRS enthaltene, von der Nachhaltigkeitserklärung des Unternehmens abgedeckte Angabepflichten', NULL, 'Liste der als wesentlich bewerteten Nachhaltigkeitsaspekte und der zugehörigen berichteten ESRS-Angabepflichten.'),
  ('ESRS 2 MDR', NULL, 'Mindestangabepflichten für Strategien, Maßnahmen, Ziele und Parameter', NULL, 'Struktur der Mindestangabepflichten, die für jeden themenbezogenen ESRS gilt.'),
  ('ESRS E1', NULL, 'Klimawandel', NULL, 'Angabepflichten zum Klimaschutz und zur Anpassung an den Klimawandel.'),
  ('ESRS E1-1', NULL, 'Übergangsplan für den Klimaschutz', NULL, 'Der Übergangsplan des Unternehmens für den Klimaschutz einschließlich Zielen, Maßnahmen und Mitteln.'),
  ('ESRS E1-2', NULL, 'Strategien im Zusammenhang mit dem Klimaschutz und der Anpassung an den Klimawandel', NULL, 'Strategien, die zum Management wesentlicher Auswirkungen, Risiken und Chancen im Zusammenhang mit dem Klimawandel verabschiedet wurden.'),
  ('ESRS E1-3', NULL, 'Maßnahmen und Mittel im Zusammenhang mit den Klimastrategien', NULL, 'Wichtigste ergriffene Maßnahmen und zugewiesene Mittel zur Umsetzung der Klimastrategien und zur Erreichung der Ziele.'),
  ('ESRS E1-4', NULL, 'Ziele im Zusammenhang mit dem Klimaschutz und der Anpassung an den Klimawandel', NULL, 'Vom Unternehmen festgelegte klimabezogene Ziele einschließlich Zielen zur Verringerung der THG-Emissionen.'),
  ('ESRS E1-5', NULL, 'Energieverbrauch und Energiemix', NULL, 'Informationen über Energieverbrauch und Energiemix einschließlich des Anteils erneuerbarer Energien.'),
  ('ESRS E1-6', NULL, 'THG-Bruttoemissionen der Kategorien Scope 1, 2 und 3 sowie THG-Gesamtemissionen', NULL, 'THG-Bruttoemissionen der Kategorien Scope 1, 2 und 3 sowie insgesamt, in Tonnen CO2-Äquivalent.'),
  ('ESRS E1-7', NULL, 'Entnahme von Treibhausgasen und Projekte zur Verringerung von Treibhausgasen, finanziert über CO2-Gutschriften', NULL, 'THG-Entnahmen aus der eigenen Geschäftstätigkeit sowie THG-Emissionsreduktionen oder -Entnahmen aus CO2-Gutschriften.'),
  ('ESRS E1-8', NULL, 'Interne CO2-Bepreisung', NULL, 'Ob das Unternehmen Systeme zur internen CO2-Bepreisung anwendet, und die zugehörigen Einzelheiten.'),
  ('ESRS E1-9', NULL, 'Erwartete finanzielle Effekte wesentlicher physischer Risiken und Übergangsrisiken und potenzielle klimabezogene Chancen', NULL, 'Erwartete finanzielle Effekte wesentlicher physischer Risiken, Übergangsrisiken und klimabezogener Chancen.'),
  ('ESRS E2', NULL, 'Umweltverschmutzung', NULL, 'Angabepflichten zur Verschmutzung von Luft, Wasser und Boden.'),
  ('ESRS E2-1', NULL, 'Strategien im Zusammenhang mit Umweltverschmutzung', NULL, 'Strategien, die zum Management wesentlicher Auswirkungen, Risiken und Chancen im Zusammenhang mit der Vermeidung und Verminderung von Umweltverschmutzung verabschiedet wurden.'),
  ('ESRS E2-2', NULL, 'Maßnahmen und Mittel im Zusammenhang mit Umweltverschmutzung', NULL, 'Wichtigste ergriffene Maßnahmen und zugewiesene Mittel zur Umsetzung der Strategien zur Umweltverschmutzung und zur Erreichung der Ziele.'),
  ('ESRS E2-3', NULL, 'Ziele im Zusammenhang mit Umweltverschmutzung', NULL, 'Vom Unternehmen festgelegte Ziele im Zusammenhang mit Umweltverschmutzung.'),
  ('ESRS E2-4', NULL, 'Luft-, Wasser- und Bodenverschmutzung', NULL, 'Mengen der in Luft, Wasser und Boden emittierten Schadstoffe einschließlich Mikroplastik.'),
  ('ESRS E2-5', NULL, 'Besorgniserregende Stoffe und besonders besorgniserregende Stoffe', NULL, 'Informationen über hergestellte oder verwendete besorgniserregende Stoffe und besonders besorgniserregende Stoffe (SVHC).'),
  ('ESRS E2-6', NULL, 'Erwartete finanzielle Effekte durch wesentliche Risiken und Chancen im Zusammenhang mit Umweltverschmutzung', NULL, 'Erwartete finanzielle Effekte wesentlicher Risiken und Chancen im Zusammenhang mit Umweltverschmutzung.'),
  ('ESRS E3', NULL, 'Wasser- und Meeresressourcen', NULL, 'Angabepflichten zu Wasser- und Meeresressourcen.'),
  ('ESRS E3-1', NULL, 'Strategien im Zusammenhang mit Wasser- und Meeresressourcen', NULL, 'Strategien, die zum Management wesentlicher Auswirkungen, Risiken und Chancen im Zusammenhang mit Wasser- und Meeresressourcen verabschiedet wurden.'),
  ('ESRS E3-2', NULL, 'Maßnahmen und Mittel im Zusammenhang mit Wasser- und Meeresressourcen', NULL, 'Wichtigste ergriffene Maßnahmen und zugewiesene Mittel zur Umsetzung der Strategien zu Wasser- und Meeresressourcen.'),
  ('ESRS E3-3', NULL, 'Ziele im Zusammenhang mit Wasser- und Meeresressourcen', NULL, 'Vom Unternehmen festgelegte Ziele im Zusammenhang mit Wasser- und Meeresressourcen.'),
  ('ESRS E3-4', NULL, 'Wasserverbrauch', NULL, 'Informationen über den Wasserverbrauch einschließlich des gesamten Wasserverbrauchs und des Wasserverbrauchs in von Wasserrisiken betroffenen Gebieten.'),
  ('ESRS E3-5', NULL, 'Erwartete finanzielle Effekte durch wesentliche Risiken und Chancen im Zusammenhang mit Wasser- und Meeresressourcen', NULL, 'Erwartete finanzielle Effekte wesentlicher Risiken und Chancen im Zusammenhang mit Wasser- und Meeresressourcen.'),
  ('ESRS E4', NULL, 'Biologische Vielfalt und Ökosysteme', NULL, 'Angabepflichten zu biologischer Vielfalt und Ökosystemen.'),
  ('ESRS E4-1', NULL, 'Übergangsplan und Berücksichtigung von biologischer Vielfalt und Ökosystemen in Strategie und Geschäftsmodell', NULL, 'Übergangsplan sowie Berücksichtigung von biologischer Vielfalt und Ökosystemen in Strategie und Geschäftsmodell.'),
  ('ESRS E4-2', NULL, 'Strategien im Zusammenhang mit biologischer Vielfalt und Ökosystemen', NULL, 'Strategien, die zum Management wesentlicher Auswirkungen, Risiken und Chancen im Zusammenhang mit biologischer Vielfalt und Ökosystemen verabschiedet wurden.'),
  ('ESRS E4-3', NULL, 'Maßnahmen und Mittel im Zusammenhang mit biologischer Vielfalt und Ökosystemen', NULL, 'Wichtigste ergriffene Maßnahmen und zugewiesene Mittel zur Umsetzung der Strategien zu biologischer Vielfalt und Ökosystemen.'),
  ('ESRS E4-4', NULL, 'Ziele im Zusammenhang mit biologischer Vielfalt und Ökosystemen', NULL, 'Vom Unternehmen festgelegte Ziele im Zusammenhang mit biologischer Vielfalt und Ökosystemen.'),
  ('ESRS E4-5', NULL, 'Parameter für Auswirkungen im Zusammenhang mit Biodiversität und Veränderungen von Ökosystemen', NULL, 'Informationen über wesentliche Auswirkungstreiber und Parameter im Zusammenhang mit Biodiversität und Veränderungen von Ökosystemen.'),
  ('ESRS E4-6', NULL, 'Erwartete finanzielle Effekte durch wesentliche Risiken und Chancen im Zusammenhang mit biologischer Vielfalt und Ökosystemen', NULL, 'Erwartete finanzielle Effekte wesentlicher Risiken und Chancen im Zusammenhang mit biologischer Vielfalt und Ökosystemen.'),
  ('ESRS E5', NULL, 'Ressourcennutzung und Kreislaufwirtschaft', NULL, 'Angabepflichten zu Ressourcennutzung und Kreislaufwirtschaft.'),
  ('ESRS E5-1', NULL, 'Strategien im Zusammenhang mit Ressourcennutzung und Kreislaufwirtschaft', NULL, 'Strategien, die zum Management wesentlicher Auswirkungen, Risiken und Chancen im Zusammenhang mit Ressourcennutzung und Kreislaufwirtschaft verabschiedet wurden.'),
  ('ESRS E5-2', NULL, 'Maßnahmen und Mittel im Zusammenhang mit Ressourcennutzung und Kreislaufwirtschaft', NULL, 'Wichtigste ergriffene Maßnahmen und zugewiesene Mittel zur Umsetzung der Strategien zu Ressourcennutzung und Kreislaufwirtschaft.'),
  ('ESRS E5-3', NULL, 'Ziele im Zusammenhang mit Ressourcennutzung und Kreislaufwirtschaft', NULL, 'Vom Unternehmen festgelegte Ziele im Zusammenhang mit Ressourcennutzung und Kreislaufwirtschaft.'),
  ('ESRS E5-4', NULL, 'Ressourcenzuflüsse', NULL, 'Informationen über wesentliche Ressourcenzuflüsse einschließlich ihrer Zirkularität.'),
  ('ESRS E5-5', NULL, 'Ressourcenabflüsse', NULL, 'Informationen über Ressourcenabflüsse einschließlich Produkten, Materialien und Abfällen.'),
  ('ESRS E5-6', NULL, 'Erwartete finanzielle Effekte durch wesentliche Risiken und Chancen im Zusammenhang mit Ressourcennutzung und Kreislaufwirtschaft', NULL, 'Erwartete finanzielle Effekte wesentlicher Risiken und Chancen im Zusammenhang mit Ressourcennutzung und Kreislaufwirtschaft.'),
  ('ESRS S1', NULL, 'Arbeitskräfte des Unternehmens', NULL, 'Angabepflichten zu den Arbeitskräften des Unternehmens (eigene Belegschaft).'),
  ('ESRS S1-1', NULL, 'Strategien im Zusammenhang mit den Arbeitskräften des Unternehmens', NULL, 'Strategien zum Management wesentlicher Auswirkungen, Risiken und Chancen im Zusammenhang mit den Arbeitskräften des Unternehmens.'),
  ('ESRS S1-2', NULL, 'Verfahren zur Einbeziehung der Arbeitskräfte des Unternehmens und von Arbeitnehmervertretern in Bezug auf Auswirkungen', NULL, 'Allgemeine und spezifische Verfahren zur Einbeziehung der eigenen Arbeitskräfte und ihrer Vertreter.'),
  ('ESRS S1-3', NULL, 'Verfahren zur Behebung negativer Auswirkungen und Kanäle, über die die Arbeitskräfte des Unternehmens Bedenken äußern können', NULL, 'Verfahren zur Behebung negativer Auswirkungen und Kanäle, über die die eigenen Arbeitskräfte Beschwerden vorbringen können.'),
  ('ESRS S1-4', NULL, 'Ergreifung von Maßnahmen in Bezug auf wesentliche Auswirkungen auf die Arbeitskräfte des Unternehmens und Ansätze zum Management wesentlicher Risiken und zur Nutzung wesentlicher Chancen im Zusammenhang mit den Arbeitskräften des Unternehmens sowie die Wirksamkeit dieser Maßnahmen', NULL, 'Ergriffene, geplante oder laufende Maßnahmen zur Vermeidung, Minderung oder Behebung wesentlicher negativer Auswirkungen auf die eigenen Arbeitskräfte.'),
  ('ESRS S1-5', NULL, 'Ziele im Zusammenhang mit der Bewältigung wesentlicher negativer Auswirkungen, der Förderung positiver Auswirkungen und dem Umgang mit wesentlichen Risiken und Chancen', NULL, 'Termingebundene und ergebnisorientierte Ziele im Zusammenhang mit den eigenen Arbeitskräften.'),
  ('ESRS S1-6', NULL, 'Merkmale der Arbeitnehmer des Unternehmens', NULL, 'Wesentliche Merkmale der Arbeitnehmer einschließlich Personenzahl, Aufschlüsselung nach Geschlecht und Ländern sowie Art des Beschäftigungsverhältnisses.'),
  ('ESRS S1-7', NULL, 'Merkmale der nicht angestellten Beschäftigten in der eigenen Belegschaft des Unternehmens', NULL, 'Wesentliche Merkmale der nicht angestellten Beschäftigten in der eigenen Belegschaft einschließlich Art der Beauftragung und Personenzahl.'),
  ('ESRS S1-8', NULL, 'Tarifvertragliche Abdeckung und sozialer Dialog', NULL, 'Umfang, in dem Beschäftigungsbedingungen durch Tarifverträge festgelegt oder beeinflusst werden, und Umfang des sozialen Dialogs.'),
  ('ESRS S1-9', NULL, 'Diversitätsparameter', NULL, 'Geschlechterverteilung auf der obersten Führungsebene und Altersstruktur der Arbeitnehmer.'),
  ('ESRS S1-10', NULL, 'Angemessene Entlohnung', NULL, 'Ob alle Arbeitnehmer eine angemessene Entlohnung erhalten, und die dabei angewandte Methode.'),
  ('ESRS S1-11', NULL, 'Sozialschutz', NULL, 'Ob alle Arbeitnehmer durch Sozialschutz gegen Einkommensverluste abgesichert sind.'),
  ('ESRS S1-12', NULL, 'Menschen mit Behinderungen', NULL, 'Prozentsatz der Arbeitnehmer mit Behinderungen.'),
  ('ESRS S1-13', NULL, 'Parameter für Schulungen und Kompetenzentwicklung', NULL, 'Umfang, in dem den eigenen Arbeitskräften Schulungen und Kompetenzentwicklung angeboten werden.'),
  ('ESRS S1-14', NULL, 'Parameter für Gesundheitsschutz und Sicherheit', NULL, 'Informationen über arbeitsbedingte Verletzungen, Erkrankungen und Todesfälle.'),
  ('ESRS S1-15', NULL, 'Parameter für die Vereinbarkeit von Berufs- und Privatleben', NULL, 'Prozentsatz der Arbeitnehmer, die Anspruch auf Urlaub aus familiären Gründen haben und diesen in Anspruch nehmen.'),
  ('ESRS S1-16', NULL, 'Vergütungsparameter (Verdienstgefälle und Gesamtvergütung)', NULL, 'Geschlechtsspezifisches Verdienstgefälle und Verhältnis der Gesamtvergütung des CEO zur Medianvergütung der Arbeitnehmer.'),
  ('ESRS S1-17', NULL, 'Vorfälle, Beschwerden und schwerwiegende Auswirkungen im Zusammenhang mit Menschenrechten', NULL, 'Arbeitsbezogene Vorfälle, Beschwerden und schwerwiegende Auswirkungen auf die Menschenrechte im Zusammenhang mit den eigenen Arbeitskräften.'),
  ('ESRS S2', NULL, 'Arbeitskräfte in der Wertschöpfungskette', NULL, 'Angabepflichten zu den Arbeitskräften in der Wertschöpfungskette.'),
  ('ESRS S2-1', NULL, 'Strategien im Zusammenhang mit Arbeitskräften in der Wertschöpfungskette', NULL, 'Strategien zum Management wesentlicher Auswirkungen, Risiken und Chancen im Zusammenhang mit Arbeitskräften in der Wertschöpfungskette.'),
  ('ESRS S2-2', NULL, 'Verfahren zur Einbeziehung der Arbeitskräfte in der Wertschöpfungskette in Bezug auf Auswirkungen', NULL, 'Allgemeine und spezifische Verfahren zur Einbeziehung der Arbeitskräfte in der Wertschöpfungskette in Bezug auf tatsächliche und potenzielle Auswirkungen.'),
  ('ESRS S2-3', NULL, 'Verfahren zur Behebung negativer Auswirkungen und Kanäle, über die Arbeitskräfte in der Wertschöpfungskette Bedenken äußern können', NULL, 'Verfahren zur Behebung negativer Auswirkungen und Beschwerdemechanismen für Arbeitskräfte in der Wertschöpfungskette.'),
  ('ESRS S2-4', NULL, 'Ergreifung von Maßnahmen in Bezug auf wesentliche Auswirkungen auf Arbeitskräfte in der Wertschöpfungskette', NULL, 'Ergriffene, geplante oder laufende Maßnahmen zur Vermeidung, Minderung oder Behebung negativer Auswirkungen auf Arbeitskräfte in der Wertschöpfungskette.'),
  ('ESRS S2-5', NULL, 'Ziele im Zusammenhang mit der Bewältigung wesentlicher negativer Auswirkungen, der Förderung positiver Auswirkungen und dem Umgang mit wesentlichen Risiken und Chancen', NULL, 'Termingebundene und ergebnisorientierte Ziele im Zusammenhang mit Arbeitskräften in der Wertschöpfungskette.'),
  ('ESRS S3', NULL, 'Betroffene Gemeinschaften', NULL, 'Angabepflichten zu betroffenen Gemeinschaften.'),
  ('ESRS S3-1', NULL, 'Strategien im Zusammenhang mit betroffenen Gemeinschaften', NULL, 'Strategien zum Management wesentlicher Auswirkungen, Risiken und Chancen im Zusammenhang mit betroffenen Gemeinschaften.'),
  ('ESRS S3-2', NULL, 'Verfahren zur Einbeziehung betroffener Gemeinschaften in Bezug auf Auswirkungen', NULL, 'Allgemeine und spezifische Verfahren zur Einbeziehung betroffener Gemeinschaften in Bezug auf tatsächliche und potenzielle Auswirkungen.'),
  ('ESRS S3-3', NULL, 'Verfahren zur Behebung negativer Auswirkungen und Kanäle, über die betroffene Gemeinschaften Bedenken äußern können', NULL, 'Verfahren zur Behebung negativer Auswirkungen und Beschwerdemechanismen für betroffene Gemeinschaften.'),
  ('ESRS S3-4', NULL, 'Ergreifung von Maßnahmen in Bezug auf wesentliche Auswirkungen auf betroffene Gemeinschaften', NULL, 'Ergriffene, geplante oder laufende Maßnahmen zur Vermeidung, Minderung oder Behebung negativer Auswirkungen auf betroffene Gemeinschaften.'),
  ('ESRS S3-5', NULL, 'Ziele im Zusammenhang mit der Bewältigung wesentlicher negativer Auswirkungen, der Förderung positiver Auswirkungen und dem Umgang mit wesentlichen Risiken und Chancen', NULL, 'Termingebundene und ergebnisorientierte Ziele im Zusammenhang mit betroffenen Gemeinschaften.'),
  ('ESRS S4', NULL, 'Verbraucher und Endnutzer', NULL, 'Angabepflichten zu Verbrauchern und Endnutzern.'),
  ('ESRS S4-1', NULL, 'Strategien im Zusammenhang mit Verbrauchern und Endnutzern', NULL, 'Strategien zum Management wesentlicher Auswirkungen, Risiken und Chancen im Zusammenhang mit Verbrauchern und Endnutzern.'),
  ('ESRS S4-2', NULL, 'Verfahren zur Einbeziehung von Verbrauchern und Endnutzern in Bezug auf Auswirkungen', NULL, 'Allgemeine und spezifische Verfahren zur Einbeziehung von Verbrauchern und Endnutzern in Bezug auf tatsächliche und potenzielle Auswirkungen.'),
  ('ESRS S4-3', NULL, 'Verfahren zur Behebung negativer Auswirkungen und Kanäle, über die Verbraucher und Endnutzer Bedenken äußern können', NULL, 'Verfahren zur Behebung negativer Auswirkungen und Beschwerdemechanismen für Verbraucher und Endnutzer.'),
  ('ESRS S4-4', NULL, 'Ergreifung von Maßnahmen in Bezug auf wesentliche Auswirkungen auf Verbraucher und Endnutzer', NULL, 'Ergriffene, geplante oder laufende Maßnahmen zur Vermeidung, Minderung oder Behebung negativer Auswirkungen auf Verbraucher und Endnutzer.'),
  ('ESRS S4-5', NULL, 'Ziele im Zusammenhang mit der Bewältigung wesentlicher negativer Auswirkungen, der Förderung positiver Auswirkungen und dem Umgang mit wesentlichen Risiken und Chancen', NULL, 'Termingebundene und ergebnisorientierte Ziele im Zusammenhang mit Verbrauchern und Endnutzern.'),
  ('ESRS G1', NULL, 'Unternehmensführung', NULL, 'Angabepflichten zur Unternehmensführung (Geschäftsgebaren) einschließlich Korruptionsbekämpfung, politischer Einflussnahme und Zahlungspraktiken.'),
  ('ESRS G1-1', NULL, 'Unternehmenskultur und Strategien für die Unternehmensführung', NULL, 'Strategien in Bezug auf Fragen der Unternehmensführung und wie das Unternehmen seine Unternehmenskultur fördert.'),
  ('ESRS G1-2', NULL, 'Management der Beziehungen zu Lieferanten', NULL, 'Informationen über das Management der Beziehungen zu Lieferanten und die damit verbundenen Auswirkungen auf die Lieferkette.'),
  ('ESRS G1-3', NULL, 'Verhinderung und Aufdeckung von Korruption und Bestechung', NULL, 'Bestehende Verfahren und Maßnahmen zur Verhinderung und Aufdeckung von Korruption und Bestechung.'),
  ('ESRS G1-4', NULL, 'Korruptions- oder Bestechungsfälle', NULL, 'Informationen über bestätigte Korruptions- oder Bestechungsfälle.'),
  ('ESRS G1-5', NULL, 'Politische Einflussnahme und Lobbytätigkeiten', NULL, 'Informationen über Tätigkeiten und Verpflichtungen im Zusammenhang mit politischer Einflussnahme und Lobbyarbeit.'),
  ('ESRS G1-6', NULL, 'Zahlungspraktiken', NULL, 'Informationen über Zahlungspraktiken, insbesondere im Hinblick auf Zahlungsverzug gegenüber kleinen und mittleren Unternehmen.')
) AS v(code, name, name_de, description, description_de)
WHERE c.source = 'esrs_csrd'
  AND c.scope = 'platform'
  AND ce.catalog_id = c.id
  AND ce.code = v.code
  AND (ce.name, ce.name_de, ce.description, ce.description_de)
      IS DISTINCT FROM (COALESCE(v.name, ce.name), v.name_de,
                        COALESCE(v.description, ce.description),
                        COALESCE(v.description_de, ce.description_de));
-- <<< [OP-492] end of generated translations
