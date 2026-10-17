-- =============================================================================
-- ARCTOS demo data seed 23 -- budget lines and actual costs (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   grc_cost_entry   read by 8 API routes: budget vs actual, forecast,
--                    executive report, usage
--   grc_budget_line  read by the plan, vs-actual and forecast views
--
-- seed_demo_data.sql already creates the five 2026 budgets (a total budget
-- with four children) and assigns controls and risk treatments to them. What
-- was missing is the plan inside each budget and anything actually spent.
--
--   * budget lines per budget, by GRC area and cost category, adding up to
--     the budget's own amount (the total budget's lines cover the part not
--     delegated to a child), split evenly over the four quarters;
--   * actual cost entries for January to September 2026, each booked against
--     the control or treatment that the budget already funds, with hours and
--     rate for personnel and an invoice reference for external costs.
--
-- Entity types are the two the product books against ('control',
-- 'risk_treatment'); 'budget_forecast' rows belong to the forecast job and are
-- not seeded.
--
-- Note: api/v1/budget/[year]/vs-actual reads these through two defects
-- recorded as OP-347 (it takes an arbitrary one of the year's budgets, and
-- attaches category actuals to every area that plans that category). The
-- data here is what a real organisation would have; it is not bent to hide
-- that.
--
-- Depends on: seed_demo_data.sql (budgets), seed_demo_00 (personas), the
-- controls and treatments of seed_demo_data and seed_demo_11.
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e2300000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- -----------------------------------------------------------------------------
-- Budget lines. Quarters are a quarter of the planned amount each, so they add
-- up exactly.
-- -----------------------------------------------------------------------------
INSERT INTO grc_budget_line
  (id, org_id, budget_id, grc_area, cost_category, planned_amount,
   q1_amount, q2_amount, q3_amount, q4_amount, notes)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.budget::uuid,
       v.area::grc_area, v.cat::cost_category, v.amt,
       v.amt / 4, v.amt / 4, v.amt / 4, v.amt / 4, v.note
FROM (VALUES
  -- GRC Gesamtbudget 2026 (2,000,000; 1,150,000 delegated to the children)
  ('e2300000-0000-4000-8000-000000000101', 'd0000000-0000-0000-0000-000000000001', 'general', 'personnel', 450000.00, 'GRC-Stab und Programmsteuerung'),
  ('e2300000-0000-4000-8000-000000000102', 'd0000000-0000-0000-0000-000000000001', 'general', 'external',  250000.00, 'Pruefungen und Beratung ausserhalb der Fachbudgets'),
  ('e2300000-0000-4000-8000-000000000103', 'd0000000-0000-0000-0000-000000000001', 'general', 'tools',     100000.00, 'GRC-Plattform und Berichtswesen'),
  ('e2300000-0000-4000-8000-000000000104', 'd0000000-0000-0000-0000-000000000001', 'general', 'training',   50000.00, 'Uebergreifende Schulungen'),
  -- ISMS Budget 2026 (500,000)
  ('e2300000-0000-4000-8000-000000000201', 'd0000000-0000-0000-0000-000000000002', 'isms', 'personnel',     220000.00, 'ISMS-Team'),
  ('e2300000-0000-4000-8000-000000000202', 'd0000000-0000-0000-0000-000000000002', 'isms', 'external',      120000.00, 'Forensik-Bereitschaft, Penetrationstests'),
  ('e2300000-0000-4000-8000-000000000203', 'd0000000-0000-0000-0000-000000000002', 'isms', 'tools',          90000.00, 'Sicherung, Verschluesselung'),
  ('e2300000-0000-4000-8000-000000000204', 'd0000000-0000-0000-0000-000000000002', 'isms', 'training',       30000.00, 'Awareness-Programm'),
  ('e2300000-0000-4000-8000-000000000205', 'd0000000-0000-0000-0000-000000000002', 'isms', 'certification',  40000.00, 'Zertifizierungsaudit ISO 27001'),
  -- Datenschutz Budget 2026 (200,000)
  ('e2300000-0000-4000-8000-000000000301', 'd0000000-0000-0000-0000-000000000003', 'dpms', 'personnel',     110000.00, 'Datenschutzorganisation'),
  ('e2300000-0000-4000-8000-000000000302', 'd0000000-0000-0000-0000-000000000003', 'dpms', 'external',       50000.00, 'Beratung DSFA-Prozess'),
  ('e2300000-0000-4000-8000-000000000303', 'd0000000-0000-0000-0000-000000000003', 'dpms', 'tools',          20000.00, 'Einwilligungs- und Loeschverwaltung'),
  ('e2300000-0000-4000-8000-000000000304', 'd0000000-0000-0000-0000-000000000003', 'dpms', 'training',       20000.00, 'Datenschutzschulungen'),
  -- ERM Budget 2026 (150,000)
  ('e2300000-0000-4000-8000-000000000401', 'd0000000-0000-0000-0000-000000000004', 'erm', 'personnel',       90000.00, 'Risikomanagement'),
  ('e2300000-0000-4000-8000-000000000402', 'd0000000-0000-0000-0000-000000000004', 'erm', 'tools',           35000.00, 'Quantifizierung und Szenarioanalyse'),
  ('e2300000-0000-4000-8000-000000000403', 'd0000000-0000-0000-0000-000000000004', 'erm', 'external',        25000.00, 'Lieferantenqualifizierung, Versicherung'),
  -- IT Security Operations (300,000)
  ('e2300000-0000-4000-8000-000000000501', 'd0000000-0000-0000-0000-000000000005', 'isms', 'tools',         150000.00, 'EDR, Zugriffsverwaltung, Schwachstellenscanner'),
  ('e2300000-0000-4000-8000-000000000502', 'd0000000-0000-0000-0000-000000000005', 'isms', 'personnel',     100000.00, 'Betriebsteam'),
  ('e2300000-0000-4000-8000-000000000503', 'd0000000-0000-0000-0000-000000000005', 'isms', 'measures',       50000.00, 'Haertung und Segmentierung')
) AS v(id, budget, area, cat, amt, note)
WHERE EXISTS (SELECT 1 FROM grc_budget b WHERE b.id = v.budget::uuid)
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Actual costs, January to September 2026, each against the control or
-- treatment its budget funds. Personnel = hours x rate.
-- -----------------------------------------------------------------------------
INSERT INTO grc_cost_entry
  (id, org_id, entity_type, entity_id, cost_category, cost_type, amount,
   currency, period_start, period_end, department, hours, hourly_rate,
   description, budget_id, invoice_ref, created_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.etype, v.eid::uuid,
       v.cat::cost_category, 'actual'::cost_type,
       coalesce(v.amt, v.hrs * v.rate), 'EUR', v.ps::date, v.pe::date, v.dept,
       v.hrs, v.rate, v.descr, v.budget::uuid, v.inv,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  -- ISMS Budget 2026
  ('e2300000-0000-4000-8000-000000000601', 'control', 'd0000000-0000-0000-0000-000000000201', 'personnel',     NULL::numeric, 64::numeric, 95::numeric, '2026-01-01', '2026-03-31', 'ISMS',        'Ueberarbeitung der Informationssicherheitsrichtlinie',  'd0000000-0000-0000-0000-000000000002', NULL),
  ('e2300000-0000-4000-8000-000000000602', 'control', 'd0000000-0000-0000-0000-000000000203', 'tools',         18400,         NULL,         NULL,         '2026-01-01', '2026-06-30', 'IT-Betrieb',  'Lizenz Sicherungssoftware, erstes Halbjahr',            'd0000000-0000-0000-0000-000000000002', 'RE-2026-0142'),
  ('e2300000-0000-4000-8000-000000000603', 'control', 'd0000000-0000-0000-0000-000000000205', 'external',      12500,         NULL,         NULL,         '2026-04-01', '2026-04-30', 'ISMS',        'Forensik-Bereitschaft, Rahmenvertrag Q2',               'd0000000-0000-0000-0000-000000000002', 'RE-2026-0377'),
  ('e2300000-0000-4000-8000-000000000604', 'control', 'd0000000-0000-0000-0000-000000000206', 'tools',          9800,         NULL,         NULL,         '2026-02-01', '2026-02-28', 'IT-Betrieb',  'Schluesselverwaltung fuer Festplattenverschluesselung', 'd0000000-0000-0000-0000-000000000002', 'RE-2026-0098'),
  ('e2300000-0000-4000-8000-000000000605', 'control', 'd0000000-0000-0000-0000-000000000207', 'training',      14200,         NULL,         NULL,         '2026-03-01', '2026-03-31', 'ISMS',        'Awareness-Kampagne Fruehjahr',                          'd0000000-0000-0000-0000-000000000002', 'RE-2026-0215'),
  ('e2300000-0000-4000-8000-000000000606', 'control', 'd0000000-0000-0000-0000-000000000207', 'training',       8600,         NULL,         NULL,         '2026-09-01', '2026-09-30', 'ISMS',        'Phishing-Simulation Herbst',                            'd0000000-0000-0000-0000-000000000002', 'RE-2026-0611'),
  ('e2300000-0000-4000-8000-000000000607', 'control', 'd0000000-0000-0000-0000-000000000201', 'certification', 21000,         NULL,         NULL,         '2026-05-01', '2026-05-31', 'ISMS',        'Stage-1-Audit ISO 27001',                               'd0000000-0000-0000-0000-000000000002', 'RE-2026-0402'),
  ('e2300000-0000-4000-8000-000000000608', 'control', 'd0000000-0000-0000-0000-000000000205', 'personnel',     NULL,          96,           95,           '2026-06-01', '2026-06-30', 'ISMS',        'Uebung Vorfallbehandlung',                              'd0000000-0000-0000-0000-000000000002', NULL),
  -- IT Security Operations
  ('e2300000-0000-4000-8000-000000000609', 'control', 'd0000000-0000-0000-0000-000000000202', 'tools',         22500,         NULL,         NULL,         '2026-01-01', '2026-03-31', 'IT-Betrieb',  'Zugriffsverwaltung, Lizenz Q1',                         'd0000000-0000-0000-0000-000000000005', 'RE-2026-0031'),
  ('e2300000-0000-4000-8000-000000000610', 'control', 'd0000000-0000-0000-0000-000000000204', 'tools',         31000,         NULL,         NULL,         '2026-01-01', '2026-06-30', 'IT-Betrieb',  'Schwachstellenscanner, erstes Halbjahr',                'd0000000-0000-0000-0000-000000000005', 'RE-2026-0044'),
  ('e2300000-0000-4000-8000-000000000611', 'risk_treatment', 'd0000000-0000-0000-0000-000000000301', 'tools',   48000,        NULL,         NULL,         '2026-03-01', '2026-03-31', 'IT-Betrieb',  'EDR-Lizenzen fuer alle Endgeraete',                     'd0000000-0000-0000-0000-000000000005', 'RE-2026-0188'),
  ('e2300000-0000-4000-8000-000000000612', 'risk_treatment', 'd0000000-0000-0000-0000-000000000301', 'external', 9500,        NULL,         NULL,         '2026-04-01', '2026-04-30', 'IT-Betrieb',  'EDR-Einfuehrung durch Dienstleister',                   'd0000000-0000-0000-0000-000000000005', 'RE-2026-0301'),
  ('e2300000-0000-4000-8000-000000000613', 'risk_treatment', 'd0000000-0000-0000-0000-000000000301', 'personnel', NULL,       120,          85,           '2026-04-01', '2026-04-30', 'IT-Betrieb',  'EDR-Rollout, eigenes Personal',                         'd0000000-0000-0000-0000-000000000005', NULL),
  -- Datenschutz Budget 2026
  ('e2300000-0000-4000-8000-000000000614', 'risk_treatment', 'd0000000-0000-0000-0000-000000000303', 'external', 18000,       NULL,         NULL,         '2026-02-01', '2026-03-31', 'Datenschutz', 'Beratung zum Aufbau des DSFA-Prozesses',                'd0000000-0000-0000-0000-000000000003', 'RE-2026-0120'),
  ('e2300000-0000-4000-8000-000000000615', 'risk_treatment', 'd0000000-0000-0000-0000-000000000303', 'personnel', NULL,       80,           90,           '2026-05-01', '2026-05-31', 'Datenschutz', 'DSFA-Vorlagen und Schwellwertpruefung',                 'd0000000-0000-0000-0000-000000000003', NULL),
  ('e2300000-0000-4000-8000-000000000616', 'risk_treatment', 'd0000000-0000-0000-0000-000000000303', 'training',  4800,       NULL,         NULL,         '2026-06-01', '2026-06-30', 'Datenschutz', 'Schulung der Fachbereiche zur DSFA',                    'd0000000-0000-0000-0000-000000000003', 'RE-2026-0455'),
  -- ERM Budget 2026
  ('e2300000-0000-4000-8000-000000000617', 'control', 'd0000000-0000-0000-0000-000000000208', 'personnel',     NULL,          40,           90,           '2026-07-01', '2026-07-31', 'Risikomanagement', 'Lieferantenbewertung Schluessellieferanten',      'd0000000-0000-0000-0000-000000000004', NULL),
  ('e2300000-0000-4000-8000-000000000618', 'risk_treatment', 'd0000000-0000-0000-0000-000000000302', 'external', 16500,       NULL,         NULL,         '2026-05-01', '2026-08-31', 'Risikomanagement', 'Qualifizierung eines Zweitlieferanten',           'd0000000-0000-0000-0000-000000000004', 'RE-2026-0398'),
  ('e2300000-0000-4000-8000-000000000619', 'risk_treatment', 'd0000000-0000-0000-0000-000000000304', 'external',  7800,       NULL,         NULL,         '2026-01-01', '2026-12-31', 'Risikomanagement', 'Jahrespraemie Keyperson-Versicherung',            'd0000000-0000-0000-0000-000000000004', 'RE-2026-0009')
) AS v(id, etype, eid, cat, amt, hrs, rate, ps, pe, dept, descr, budget, inv)
WHERE EXISTS (SELECT 1 FROM grc_budget b WHERE b.id = v.budget::uuid)
ON CONFLICT (id) DO NOTHING;
