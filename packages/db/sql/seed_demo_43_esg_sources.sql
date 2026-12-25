-- =============================================================================
-- ARCTOS demo data seed 43 -- ESG, second part: emission sources and the
-- materiality assessment of the reporting year (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   emission_source          carbon accounting sources, scope breakdown
--   emission_activity_data   activity data and CO2e per source (OP-473)
--   materiality_assessment   materiality assessment list
--
-- Rows as their create routes write them:
--
--   * POST /esg/carbon/sources: scope, category, name, type, fuel, facility;
--     active by default, nothing computed.
--   * POST /esg/emissions (OP-473): activity data per source for the
--     previous and the current reporting year. The factor is looked up the
--     way the route resolves it (activity type, fuel, unit; German factors
--     before the EU average, newest first); the compute_co2e trigger derives
--     computed_co2e_tonnes from it. Business travel and commuting have no
--     fuel on the source, so their rows name the variant's factor directly,
--     as a caller passing emissionFactorId would.
--   * POST /esg/materiality: the reporting year, both thresholds as
--     {"scoreThreshold":50}, status `draft` -- no route finalises this
--     table (the finalise route works on esg_materiality_assessment).
--
-- NOT seeded (OP-356): esg_collection_campaign and esg_collection_assignment
-- have no writer.
--
-- Depends on: seed_demo_00 (tenant, personas).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e4300000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', true);
SELECT set_config('app.current_user_email', 'demo.compliance@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Thomas Schmidt', true);

INSERT INTO emission_source (id, org_id, scope, scope3_category, source_name, source_type,
                             fuel_type, facility_name)
SELECT v.id::uuid, o.id, v.scope, v.cat, v.name, v.stype, v.fuel, v.facility
FROM (VALUES
  ('e4300000-0000-4000-8000-000000000101', 1, NULL, 'Heizzentrale Verwaltungsgebaeude',
   'stationary_combustion', 'natural_gas', 'Hauptsitz'),
  ('e4300000-0000-4000-8000-000000000102', 1, NULL, 'Fuhrpark Auslieferung',
   'mobile_combustion', 'diesel', 'Logistikzentrum'),
  ('e4300000-0000-4000-8000-000000000103', 2, NULL, 'Strombezug Logistikzentrum',
   'electricity', 'grid_mix', 'Logistikzentrum'),
  ('e4300000-0000-4000-8000-000000000104', 2, NULL, 'Fernwaerme Hauptsitz',
   'district_heating', 'heat_mix', 'Hauptsitz'),
  ('e4300000-0000-4000-8000-000000000105', 3, 6, 'Geschaeftsreisen',
   'business_travel', NULL, NULL),
  ('e4300000-0000-4000-8000-000000000106', 3, 7, 'Pendelverkehr der Beschaeftigten',
   'commuting', NULL, NULL)
) AS v(id, scope, cat, name, stype, fuel, facility)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

INSERT INTO emission_activity_data (id, source_id, org_id, reporting_period_start,
                                    reporting_period_end, quantity, unit, data_quality,
                                    evidence_reference, emission_factor_id,
                                    computation_method, created_by, created_at)
SELECT v.id::uuid, v.source_id::uuid, o.id, v.p_start::date, v.p_end::date, v.qty, v.unit,
       v.quality, v.evidence, f.id, v.method,
       'd4e5f6a7-b8c9-0123-def0-456789abcdef', v.p_end::date + 15
FROM (VALUES
  ('e4300000-0000-4000-8000-000000000301', 'e4300000-0000-4000-8000-000000000101',
   '2025-01-01', '2025-12-31', 420000, 'kWh', 'measured', 'Gas bill 2025',
   'stationary_combustion', 'natural_gas', 'kgCO2e/kWh', NULL),
  ('e4300000-0000-4000-8000-000000000302', 'e4300000-0000-4000-8000-000000000101',
   '2026-01-01', '2026-09-30', 296000, 'kWh', 'measured', 'Gas meter readings Q1-Q3',
   'stationary_combustion', 'natural_gas', 'kgCO2e/kWh', NULL),
  ('e4300000-0000-4000-8000-000000000303', 'e4300000-0000-4000-8000-000000000102',
   '2025-01-01', '2025-12-31', 38000, 'liters', 'measured', 'Fuel card statements 2025',
   'mobile_combustion', 'diesel', 'kgCO2e/liter', NULL),
  ('e4300000-0000-4000-8000-000000000304', 'e4300000-0000-4000-8000-000000000102',
   '2026-01-01', '2026-09-30', 26500, 'liters', 'measured', 'Fuel card statements Q1-Q3',
   'mobile_combustion', 'diesel', 'kgCO2e/liter', NULL),
  ('e4300000-0000-4000-8000-000000000305', 'e4300000-0000-4000-8000-000000000103',
   '2025-01-01', '2025-12-31', 610000, 'kWh', 'measured', 'Electricity bill 2025',
   'electricity', 'grid_mix', 'kgCO2e/kWh', 'location_based'),
  ('e4300000-0000-4000-8000-000000000306', 'e4300000-0000-4000-8000-000000000103',
   '2026-01-01', '2026-09-30', 455000, 'kWh', 'measured', 'Smart meter export Q1-Q3',
   'electricity', 'grid_mix', 'kgCO2e/kWh', 'location_based'),
  ('e4300000-0000-4000-8000-000000000307', 'e4300000-0000-4000-8000-000000000104',
   '2025-01-01', '2025-12-31', 180000, 'kWh', 'calculated', 'District heating bill 2025',
   'district_heating', 'heat_mix', 'kgCO2e/kWh', 'location_based'),
  ('e4300000-0000-4000-8000-000000000308', 'e4300000-0000-4000-8000-000000000104',
   '2026-01-01', '2026-09-30', 121000, 'kWh', 'estimated', 'Pro-rata estimate Q1-Q3',
   'district_heating', 'heat_mix', 'kgCO2e/kWh', 'location_based'),
  ('e4300000-0000-4000-8000-000000000309', 'e4300000-0000-4000-8000-000000000105',
   '2025-01-01', '2025-12-31', 145000, 'km', 'calculated', 'Travel agency report 2025',
   'business_travel', 'train_long_distance', 'kgCO2e/pkm', NULL),
  ('e4300000-0000-4000-8000-000000000310', 'e4300000-0000-4000-8000-000000000105',
   '2026-01-01', '2026-09-30', 98000, 'km', 'calculated', 'Travel agency report Q1-Q3',
   'business_travel', 'train_long_distance', 'kgCO2e/pkm', NULL),
  ('e4300000-0000-4000-8000-000000000311', 'e4300000-0000-4000-8000-000000000106',
   '2025-01-01', '2025-12-31', 820000, 'km', 'estimated', 'Commuting survey 2025',
   'commuting', 'car_average', 'kgCO2e/pkm', NULL),
  ('e4300000-0000-4000-8000-000000000312', 'e4300000-0000-4000-8000-000000000106',
   '2026-01-01', '2026-09-30', 610000, 'km', 'estimated', 'Commuting survey extrapolation',
   'commuting', 'car_average', 'kgCO2e/pkm', NULL)
) AS v(id, source_id, p_start, p_end, qty, unit, quality, evidence, activity, fuel,
       factor_unit, method)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
JOIN emission_source es ON es.id = v.source_id::uuid
LEFT JOIN LATERAL (
  SELECT ef.id
  FROM emission_factor ef
  WHERE ef.org_id IS NULL
    AND ef.activity_type = v.activity
    AND ef.fuel_type = v.fuel
    AND ef.unit = v.factor_unit
  ORDER BY CASE ef.country WHEN 'DE' THEN 0 WHEN 'EU' THEN 1 ELSE 2 END,
           ef.valid_year DESC
  LIMIT 1
) f ON true
ON CONFLICT (id) DO NOTHING;

INSERT INTO materiality_assessment (id, org_id, reporting_period_year, financial_threshold,
                                    impact_threshold, created_by, created_at, updated_at)
SELECT 'e4300000-0000-4000-8000-000000000201', o.id, 2026,
       '{"scoreThreshold":50}'::jsonb, '{"scoreThreshold":50}'::jsonb,
       'd4e5f6a7-b8c9-0123-def0-456789abcdef',
       timestamptz '2026-02-02 09:00:00+00', timestamptz '2026-02-02 09:00:00+00'
FROM organization o
WHERE o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;
