-- =============================================================================
-- ARCTOS demo data seed 65 -- risk quantification, simulation and control
-- testing surfaces (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed. Each one was checked to have a page a tester reaches:
--
--   fair_parameters           FAIR inputs of a risk          (erm/risks/[id]/fair)
--   risk_prediction_model     KRI trend models               (predictive-risk/models)
--   scenario_engine_scenario  simulation scenarios           (simulations)
--   simulation_parameter      parameters of a scenario       (simulations/scenarios/[id])
--   simulation_comparison     scenario comparisons           (simulations/comparisons)
--   risk_executive_summary    board reports                  (risk-quantification/executive-summaries)
--   control_test_script       control test scripts           (control-testing/scripts)
--   control_test_checklist    control test checklists        (control-testing/checklists)
--   org_entity_relationship   coupling between organisations (erm/risks/propagation)
--
-- Only inputs are seeded, never results the product computes itself:
--
--   * No fair_simulation_result, simulation_run or risk_prediction row. The
--     tester produces them with "Simulation starten" / "Trainieren"; the FAIR
--     parameters satisfy upsertFairParametersSchema and the two Monte Carlo
--     scenarios carry the "frequency" and "impact" parameters that
--     monteCarloInput() (packages/shared/src/monte-carlo.ts) requires, in a
--     distribution both the parameter schema and the model accept.
--   * The amounts in the board reports are the expected loss already recorded
--     on the risk (risk.financial_impact_expected), not a simulated figure.
--
-- Nothing here is picked up by a worker:
--
--   * Prediction models are 'untrained' and inactive; predictive-risk-trainer
--     and risk-prediction-weekly only read 'active' / 'degraded' models.
--   * Scenarios are 'draft' with no run; simulation-runner reads running runs.
--   * control-test-scheduler takes every ACTIVE script of type automated or
--     hybrid whose frequency is not null -- 'on_demand' included, which it
--     treats as weekly. The scripts are therefore manual, and the one hybrid
--     script is inactive.
--
-- Organisation relationships all start at the demo tenant: the propagation
-- page lists the rows whose source or target is the current organisation,
-- and the API only creates rows whose source is the caller's organisation.
--
-- Depends on: seed_demo_00_platform (orgs, personas), seed_demo_data and
--             seed_demo_01 (risks, controls), seed_demo_57 (payment control).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', true);

-- The FAIR page of a risk shows "not enabled" while the organisation's
-- methodology is unset or 'qualitative' (it reads organization.settings, and
-- no screen writes that key). Without this the parameters below are seeded
-- and invisible. Only set when the key is absent, so a tenant's own choice is
-- never overwritten.
UPDATE organization
   SET settings = coalesce(settings, '{}'::jsonb) || '{"riskMethodology": "hybrid"}'::jsonb
 WHERE id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
   AND NOT (coalesce(settings, '{}'::jsonb) ? 'riskMethodology');

-- ── FAIR parameters ─────────────────────────────────────────────────────────
-- One row per risk (unique on risk_id). Frequency in loss events per year,
-- magnitude in EUR per event; the most likely magnitude is the expected loss
-- already recorded on the risk. Loss components are percentages summing to 100.
INSERT INTO fair_parameters
  (id, risk_id, org_id, lef_min, lef_most_likely, lef_max, lm_min, lm_most_likely, lm_max,
   loss_components, created_by, updated_by)
SELECT v.id::uuid, r.id, r.org_id, v.lef_min, v.lef_ml, v.lef_max, v.lm_min, v.lm_ml, v.lm_max,
       v.components::jsonb,
       'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456'
FROM (VALUES
  -- Risk: ransomware attack on critical systems
  ('65000000-0000-4000-8000-000000000001', 'd0000000-0000-0000-0000-000000000101',
   0.1, 0.4, 1.5, 400000, 2000000, 6500000,
   '{"productivity": 40, "response": 25, "replacement": 10, "fines": 5, "judgments": 5, "reputation": 15}'),
  -- Risk: GDPR violation through a data breach
  ('65000000-0000-4000-8000-000000000002', 'd0000000-0000-0000-0000-000000000103',
   0.05, 0.3, 1.0, 150000, 2500000, 8000000,
   '{"productivity": 5, "response": 20, "replacement": 0, "fines": 45, "judgments": 15, "reputation": 15}'),
  -- Risk: outage of the primary cloud provider
  ('65000000-0000-4000-8000-000000000003', 'd0000000-0000-0000-0000-000000000105',
   0.2, 0.8, 2.0, 120000, 750000, 2400000,
   '{"productivity": 55, "response": 20, "replacement": 5, "fines": 5, "judgments": 5, "reputation": 10}'),
  -- Risk: supply chain disruption at critical IT service providers
  ('65000000-0000-4000-8000-000000000004', 'd0000000-0000-0000-0000-000000000102',
   0.2, 0.6, 2.0, 80000, 600000, 1800000,
   '{"productivity": 50, "response": 20, "replacement": 15, "fines": 0, "judgments": 5, "reputation": 10}'),
  -- Risk: loss of key personnel
  ('65000000-0000-4000-8000-000000000005', 'd0000000-0000-0000-0000-000000000104',
   0.1, 0.5, 1.5, 40000, 200000, 550000,
   '{"productivity": 45, "response": 10, "replacement": 40, "fines": 0, "judgments": 0, "reputation": 5}')
) AS v(id, risk_id, lef_min, lef_ml, lef_max, lm_min, lm_ml, lm_max, components)
JOIN risk r ON r.id = v.risk_id::uuid
           AND r.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
           AND r.deleted_at IS NULL
ON CONFLICT DO NOTHING;

-- ── Prediction models (untrained) ───────────────────────────────────────────
-- linear_trend on kri_value is the one combination the build trains
-- (isKriTrendModel, packages/db/src/kri-forecast.ts). Shapes follow
-- createPredictionModelSchema.
--
-- The training windows are long on purpose. Training needs at least four
-- measurements per KRI inside the window, and seed_demo_06 dates its six
-- monthly measurements absolutely (2025-10 to 2026-03): a 365-day window, the
-- value the page's own "create" button posts, already holds too few of them.
INSERT INTO risk_prediction_model
  (id, org_id, name, description, model_type, algorithm, target_metric, input_features,
   hyperparameters, training_config, training_samples, status, is_active, created_by)
VALUES
  ('65000000-0000-4000-8000-000000000011', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'KRI-Trendprognose (24 Monate)',
   'Linearer Trend je Risikoindikator über die Messwerte der letzten 24 Monate. Grundlage für die Frühwarnung vor Schwellwertüberschreitungen.',
   'trend_forecast', 'linear_trend', 'kri_value',
   '[{"feature": "value", "source": "kri_measurement"}]', '{}',
   '{"windowDays": 730, "minSamples": 10, "retrainFrequencyDays": 7}',
   0, 'untrained', false, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456'),
  ('65000000-0000-4000-8000-000000000012', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'KRI-Trendprognose (18 Monate, strengere Datenbasis)',
   'Vergleichsmodell mit kürzerem Trainingsfenster: reagiert schneller auf Trendwechsel, verlangt dafür insgesamt mehr Messwerte.',
   'trend_forecast', 'linear_trend', 'kri_value',
   '[{"feature": "value", "source": "kri_measurement"}]', '{}',
   '{"windowDays": 540, "minSamples": 20, "retrainFrequencyDays": 14}',
   0, 'untrained', false, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456')
ON CONFLICT (id) DO NOTHING;

-- ── Simulation scenarios (draft) ────────────────────────────────────────────
-- Only monte_carlo scenarios have a model (POST /simulations/runs refuses the
-- other types with 422), so two of the four can be run by a tester.
INSERT INTO scenario_engine_scenario
  (id, org_id, simulation_type, name, description, tag, status, input_parameters_json,
   assumptions_json, source_entity_type, source_entity_id, created_by, created_at, updated_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.sim_type::simulation_type,
       v.name, v.description, v.tag::simulation_scenario_tag, 'draft', '{}'::jsonb,
       v.assumptions::jsonb, CASE WHEN r.id IS NULL THEN NULL ELSE 'risk' END, r.id,
       v.author::uuid, now() - make_interval(days => v.days_ago),
       now() - make_interval(days => v.days_ago)
FROM (VALUES
  ('65000000-0000-4000-8000-000000000021', 'monte_carlo',
   'Ransomware-Angriff – Jahresschaden (wahrscheinlichster Fall)',
   'Jährlicher Schaden durch Verschlüsselungsangriffe bei heutigem Kontrollstand: getestete Offline-Backups, Patch-Management und eingeübte Vorfallreaktion.',
   'most_likely',
   '["Offline-Backups sind vorhanden und werden quartalsweise zurückgespielt.", "Wiederanlauf der Kernsysteme innerhalb von fünf Arbeitstagen.", "Es wird kein Lösegeld gezahlt.", "Die Cyber-Versicherung bleibt unberücksichtigt (Bruttoschaden)."]',
   'd0000000-0000-0000-0000-000000000101', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 12),
  ('65000000-0000-4000-8000-000000000022', 'monte_carlo',
   'Ransomware-Angriff – Jahresschaden ohne nutzbare Backups (schlimmster Fall)',
   'Gleiche Bedrohung, aber die Sicherungen sind mitverschlüsselt: Neuaufbau der Systeme statt Wiederherstellung und deutlich längerer Stillstand.',
   'worst_case',
   '["Backups sind kompromittiert; die Systeme werden neu aufgebaut.", "Stillstand der Auftragsabwicklung von drei bis vier Wochen.", "Meldepflichtige Datenpanne mit Bußgeldrisiko nach DSGVO.", "Die Cyber-Versicherung bleibt unberücksichtigt (Bruttoschaden)."]',
   'd0000000-0000-0000-0000-000000000101', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 11),
  ('65000000-0000-4000-8000-000000000023', 'business_impact',
   'Ausfall des primären Cloud-Providers – Auswirkung auf Kernprozesse',
   'Regionaler Ausfall des Cloud-Providers während der Geschäftszeit: Welche Prozesse stehen, wie lange, und was kostet die Stunde Stillstand?',
   'as_is',
   '["Der Ausfall betrifft eine Region; die zweite Region ist erreichbar.", "Die Umschaltung erfolgt manuell nach dem Notfallhandbuch.", "Umsatzausfall wird nur für die Auftragsabwicklung angesetzt."]',
   'd0000000-0000-0000-0000-000000000105', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 8),
  ('65000000-0000-4000-8000-000000000024', 'supplier_cascade',
   'Insolvenz eines kritischen IT-Dienstleisters – Kaskade über abhängige Services',
   'Zielbild mit zweitem Dienstleister: Wie weit pflanzt sich der Ausfall eines Managed-Service-Anbieters über die abhängigen Services fort?',
   'to_be_a',
   '["Ein zweiter Dienstleister ist vertraglich gebunden, aber nicht eingearbeitet.", "Die Übergabe der Betriebsdokumentation ist im Vertrag geregelt.", "Abhängige Services fallen mit einem Tag Verzögerung aus."]',
   'd0000000-0000-0000-0000-000000000102', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 5)
) AS v(id, sim_type, name, description, tag, assumptions, risk_id, author, days_ago)
LEFT JOIN risk r ON r.id = v.risk_id::uuid
                AND r.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
                AND r.deleted_at IS NULL
ON CONFLICT (id) DO NOTHING;

-- ── Simulation parameters ───────────────────────────────────────────────────
-- default_value is the most likely value. "frequency" (events per year) and
-- "impact" (loss per event) are the two keys the Monte Carlo model reads; it
-- accepts triangular, uniform and normal, and needs 0 <= min <= default <= max.
INSERT INTO simulation_parameter
  (id, org_id, scenario_id, parameter_key, display_name, parameter_type, min_value,
   max_value, default_value, distribution, unit)
SELECT v.id::uuid, s.org_id, s.id, v.key, v.display_name, v.ptype, v.min_value, v.max_value,
       v.default_value, v.distribution, v.unit
FROM (VALUES
  -- Ransomware, most likely
  ('65000000-0000-4000-8000-000000000031', '65000000-0000-4000-8000-000000000021',
   'frequency', 'Häufigkeit erfolgreicher Angriffe', 'number',
   0.1, 1.5, 0.4, 'triangular', 'Ereignisse/Jahr'),
  ('65000000-0000-4000-8000-000000000032', '65000000-0000-4000-8000-000000000021',
   'impact', 'Schaden je Ereignis', 'currency',
   400000, 6500000, 2000000, 'triangular', 'EUR'),
  -- Ransomware, worst case
  ('65000000-0000-4000-8000-000000000033', '65000000-0000-4000-8000-000000000022',
   'frequency', 'Häufigkeit erfolgreicher Angriffe', 'number',
   0.2, 2.0, 0.6, 'triangular', 'Ereignisse/Jahr'),
  ('65000000-0000-4000-8000-000000000034', '65000000-0000-4000-8000-000000000022',
   'impact', 'Schaden je Ereignis', 'currency',
   1500000, 12000000, 4500000, 'triangular', 'EUR'),
  -- Cloud outage, business impact
  ('65000000-0000-4000-8000-000000000035', '65000000-0000-4000-8000-000000000023',
   'downtime_hours', 'Dauer des Ausfalls', 'duration',
   2, 48, 8, 'triangular', 'Stunden'),
  ('65000000-0000-4000-8000-000000000036', '65000000-0000-4000-8000-000000000023',
   'revenue_loss_per_hour', 'Umsatzausfall je Stunde', 'currency',
   15000, 60000, 25000, 'triangular', 'EUR/Stunde'),
  ('65000000-0000-4000-8000-000000000037', '65000000-0000-4000-8000-000000000023',
   'affected_processes', 'Betroffene Kernprozesse', 'number',
   3, 9, 5, 'uniform', 'Prozesse'),
  -- Supplier insolvency, cascade
  ('65000000-0000-4000-8000-000000000038', '65000000-0000-4000-8000-000000000024',
   'insolvency_probability', 'Eintrittswahrscheinlichkeit pro Jahr', 'percentage',
   2, 15, 5, 'triangular', '%'),
  ('65000000-0000-4000-8000-000000000039', '65000000-0000-4000-8000-000000000024',
   'transition_days', 'Dauer bis zur Übernahme durch den Zweitdienstleister', 'duration',
   5, 45, 14, 'triangular', 'Tage'),
  ('65000000-0000-4000-8000-00000000003a', '65000000-0000-4000-8000-000000000024',
   'dependent_services', 'Abhängige Services', 'number',
   2, 7, 4, 'uniform', 'Services'),
  ('65000000-0000-4000-8000-00000000003b', '65000000-0000-4000-8000-000000000024',
   'transition_cost', 'Kosten der Übernahme', 'currency',
   50000, 400000, 180000, 'normal', 'EUR')
) AS v(id, scenario_id, key, display_name, ptype, min_value, max_value, default_value,
       distribution, unit)
JOIN scenario_engine_scenario s ON s.id = v.scenario_id::uuid
ON CONFLICT (id) DO NOTHING;

-- ── Scenario comparisons ────────────────────────────────────────────────────
-- result_summary_json stays empty: nothing has been run yet.
INSERT INTO simulation_comparison
  (id, org_id, name, description, scenario_ids, comparison_metrics, created_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.name, v.description,
       v.scenario_ids::jsonb, v.metrics::jsonb, v.author::uuid
FROM (VALUES
  ('65000000-0000-4000-8000-000000000041',
   'Ransomware: wahrscheinlichster gegen schlimmsten Fall',
   'Was sind getestete Offline-Backups wert? Gegenüberstellung des Jahresschadens mit und ohne nutzbare Sicherungen.',
   '["65000000-0000-4000-8000-000000000021", "65000000-0000-4000-8000-000000000022"]',
   '["annualLoss.mean", "annualLoss.p95", "valueAtRisk"]',
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456'),
  ('65000000-0000-4000-8000-000000000042',
   'Lieferantenabhängigkeit: Cloud-Ausfall gegen Dienstleister-Insolvenz',
   'Zwei Ausprägungen derselben Abhängigkeit für die Notfallplanung und die Exit-Strategie.',
   '["65000000-0000-4000-8000-000000000023", "65000000-0000-4000-8000-000000000024"]',
   '["downtime_hours", "transition_days"]',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0')
) AS v(id, name, description, scenario_ids, metrics, author)
WHERE (SELECT count(*) FROM scenario_engine_scenario s
        WHERE s.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
          AND v.scenario_ids::jsonb ? s.id::text) = 2
ON CONFLICT (id) DO NOTHING;

-- ── Executive summaries (board reports) ─────────────────────────────────────
-- One final report for the last completed quarter and one draft for the
-- running quarter, labelled relative to the day of seeding. top_risks,
-- key_metrics and recommendations follow createRiskExecutiveSummarySchema;
-- the exposure of a top risk is the expected loss recorded on the risk, and
-- the key metrics are counted from the register at seeding time (the detail
-- dialog prints the keys as they are, hence German keys).
WITH top AS (
  SELECT t.summary_id,
         jsonb_agg(jsonb_build_object(
                     'riskId', r.id,
                     'title', r.title,
                     'exposure', r.financial_impact_expected::float8,
                     'trend', t.trend)
                   ORDER BY t.ord) AS top_risks,
         sum(r.financial_impact_expected)::float8 AS exposure_sum
  FROM (VALUES
    ('65000000-0000-4000-8000-000000000051', 1, 'd0000000-0000-0000-0000-000000000103', 'stable'),
    ('65000000-0000-4000-8000-000000000051', 2, 'd0000000-0000-0000-0000-000000000101', 'up'),
    ('65000000-0000-4000-8000-000000000051', 3, 'd0000000-0000-0000-0000-000000000105', 'stable'),
    ('65000000-0000-4000-8000-000000000051', 4, 'd0000000-0000-0000-0000-000000000102', 'down'),
    ('65000000-0000-4000-8000-000000000052', 1, 'd0000000-0000-0000-0000-000000000103', 'stable'),
    ('65000000-0000-4000-8000-000000000052', 2, 'd0000000-0000-0000-0000-000000000101', 'down'),
    ('65000000-0000-4000-8000-000000000052', 3, 'd0000000-0000-0000-0000-000000000105', 'up'),
    ('65000000-0000-4000-8000-000000000052', 4, 'd0000000-0000-0000-0000-000000000102', 'stable'),
    ('65000000-0000-4000-8000-000000000052', 5, 'd0000000-0000-0000-0000-000000000104', 'up')
  ) AS t(summary_id, ord, risk_id, trend)
  JOIN risk r ON r.id = t.risk_id::uuid
             AND r.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
             AND r.deleted_at IS NULL
             AND r.financial_impact_expected IS NOT NULL
  GROUP BY t.summary_id
)
INSERT INTO risk_executive_summary
  (id, org_id, title, period_label, status, executive_summary, top_risks, key_metrics,
   recommendations, created_by, created_at, updated_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
       v.title || ' ' || v.period, v.period, v.status::rq_summary_status, v.summary,
       coalesce(top.top_risks, '[]'::jsonb),
       jsonb_build_object(
         'Risiken im Register',
           (SELECT count(*) FROM risk r
             WHERE r.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7' AND r.deleted_at IS NULL),
         'Davon mit FAIR-Parametern',
           (SELECT count(*) FROM fair_parameters f
             WHERE f.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'),
         'Top-Risiken im Bericht', jsonb_array_length(coalesce(top.top_risks, '[]'::jsonb)),
         'Erwarteter Schaden der Top-Risiken (EUR)', coalesce(top.exposure_sum, 0),
         'Berichtswährung', 'EUR'),
       v.recommendations::jsonb, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', v.created_at, v.created_at
FROM (VALUES
  ('65000000-0000-4000-8000-000000000051',
   'Risikobericht an den Aufsichtsrat',
   to_char(date_trunc('quarter', CURRENT_DATE) - interval '1 day', '"Q"Q YYYY'),
   'final',
   'Die Risikolage ist gegenüber dem Vorquartal im Kern unverändert. Das größte Einzelrisiko bleibt der DSGVO-Verstoß durch eine Datenpanne, gefolgt vom Ransomware-Angriff auf kritische Systeme; beide liegen über der Risikotoleranz und werden aktiv behandelt.' || E'\n\n' ||
   'Die Lieferkettenunterbrechung kritischer IT-Dienstleister hat sich nach Abschluss des Zweitvertrags entspannt. Für die fünf größten Risiken liegen FAIR-Parameter vor; die Monte-Carlo-Auswertung ist für den nächsten Bericht vorgesehen.',
   '[{"title": "Wiederherstellungstest der Offline-Backups quartalsweise durchführen", "description": "Der Schaden eines Ransomware-Angriffs hängt vor allem an der Wiederherstellbarkeit. Der Test ist bisher jährlich; ein Quartalsrhythmus mit dokumentierter Wiederanlaufzeit wird empfohlen.", "priority": "high"},
     {"title": "Rezertifizierung der privilegierten Berechtigungen abschließen", "description": "Offene Rezertifizierungen erhöhen die Eintrittswahrscheinlichkeit einer Datenpanne. Abschluss bis zum Ende des laufenden Quartals.", "priority": "high"},
     {"title": "Exit-Strategie für den primären Cloud-Provider verabschieden", "description": "Der Entwurf liegt vor; es fehlt die Freigabe des Budgets für den Wiederanlauftest in der zweiten Region.", "priority": "medium"}]',
   LEAST(now() - interval '1 hour', date_trunc('quarter', now()) + interval '10 days')),
  ('65000000-0000-4000-8000-000000000052',
   'Risikobericht an den Aufsichtsrat',
   to_char(CURRENT_DATE, '"Q"Q YYYY'),
   'draft',
   'ENTWURF – Stand der laufenden Berichtsperiode. Der Ransomware-Trend ist nach Einführung des automatisierten Patch-Managements rückläufig. Neu aufgenommen ist der Verlust von Schlüsselpersonal, nachdem zwei Schlüsselpositionen in der IT-Architektur unbesetzt sind.' || E'\n\n' ||
   'Offen: Ergebnisse der Monte-Carlo-Simulation für die fünf quantifizierten Risiken und die Abstimmung der Empfehlungen mit dem CISO.',
   '[{"title": "Nachfolgeplanung für Schlüsselpositionen aufsetzen", "description": "Für CISO, Datenschutzbeauftragten und IT-Architektur je eine Vertretung benennen und die Übergabedokumentation prüfen.", "priority": "medium"},
     {"title": "Value at Risk in das Berichtswesen aufnehmen", "description": "Nach der ersten Simulation den VaR (95 %) je Top-Risiko ausweisen und gegen die Risikotoleranz stellen.", "priority": "low"}]',
   now() - interval '20 minutes')
) AS v(id, title, period, status, summary, recommendations, created_at)
LEFT JOIN top ON top.summary_id = v.id
ON CONFLICT (id) DO NOTHING;

-- ── Control test scripts ────────────────────────────────────────────────────
-- Written by hand (ai_generated false). See the header for why none of them
-- is an active automated or hybrid script. steps follow createTestScriptSchema.
INSERT INTO control_test_script
  (id, org_id, control_id, name, description, test_type, script_content, steps,
   connector_type, connector_config, frequency, expected_duration_minutes, severity_mapping,
   is_active, version, ai_generated, created_by)
SELECT v.id::uuid, c.org_id, c.id, v.name, v.description, v.test_type, v.content, v.steps::jsonb,
       v.connector_type, '{}'::jsonb, v.frequency, v.minutes, v.severity::jsonb,
       v.is_active, 1, false, v.author::uuid
FROM (VALUES
  ('65000000-0000-4000-8000-000000000061', 'd0000000-0000-0000-0000-000000000203',
   'Wiederherstellungstest Offline-Backup (Stichprobe)',
   'Prüft, ob eine zufällig gewählte Sicherung eines kritischen Systems vollständig und innerhalb der vereinbarten Wiederanlaufzeit zurückgespielt werden kann.',
   'manual',
   'Ziel: Nachweis der Wiederherstellbarkeit nach ISO 27001 A.8.13.' || E'\n' ||
   'Stichprobe: ein kritisches System je Quartal, Auswahl durch den Prüfer.' || E'\n' ||
   'Nachweise: Wiederherstellungsprotokoll, Zeitstempel von Beginn und Ende, Ergebnis der Integritätsprüfung.',
   '[{"order": 1, "instruction": "Ein kritisches System aus der Asset-Liste auswählen und die jüngste Offline-Sicherung bestimmen.", "expectedResult": "Die Sicherung ist höchstens 24 Stunden alt.", "isAutomated": false},
     {"order": 2, "instruction": "Die Sicherung in der isolierten Testumgebung zurückspielen und Beginn und Ende protokollieren.", "expectedResult": "Die Wiederherstellung endet innerhalb der vereinbarten Wiederanlaufzeit (RTO).", "isAutomated": false},
     {"order": 3, "instruction": "Prüfsummen der wiederhergestellten Daten mit dem Sicherungskatalog vergleichen.", "expectedResult": "Alle Prüfsummen stimmen überein.", "isAutomated": false},
     {"order": 4, "instruction": "Fachlichen Funktionstest durch den Systemverantwortlichen bestätigen lassen.", "expectedResult": "Die Anwendung startet und zeigt den Datenstand der Sicherung.", "isAutomated": false}]',
   NULL, 'quarterly', 120, '{"fail": "high", "inconclusive": "medium"}', true,
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('65000000-0000-4000-8000-000000000062', 'd0000000-0000-0000-0000-000000000202',
   'Rezertifizierung privilegierter Berechtigungen (Stichprobe)',
   'Stichprobenprüfung, ob privilegierte Konten im letzten Quartal vom Vorgesetzten bestätigt und ausgeschiedene Mitarbeiter fristgerecht gesperrt wurden.',
   'manual',
   'Ziel: Nachweis der regelmäßigen Überprüfung von Zugriffsrechten nach ISO 27001 A.5.18.' || E'\n' ||
   'Stichprobe: 25 privilegierte Konten und alle Austritte des Quartals.' || E'\n' ||
   'Nachweise: Rezertifizierungsliste mit Freigaben, Austrittsliste der Personalabteilung, Sperrprotokoll.',
   '[{"order": 1, "instruction": "Liste der privilegierten Konten aus dem Verzeichnisdienst ziehen und 25 Konten zufällig auswählen.", "expectedResult": "Die Liste ist vollständig und trägt das Abrufdatum.", "isAutomated": false},
     {"order": 2, "instruction": "Für jedes Konto die Bestätigung des Vorgesetzten im letzten Rezertifizierungslauf prüfen.", "expectedResult": "Für jedes Konto liegt eine datierte Bestätigung vor.", "isAutomated": false},
     {"order": 3, "instruction": "Austrittsliste des Quartals mit dem Sperrprotokoll abgleichen.", "expectedResult": "Jedes Konto wurde spätestens am letzten Arbeitstag gesperrt.", "isAutomated": false}]',
   NULL, 'on_demand', 90, '{"fail": "high", "inconclusive": "low"}', true,
   'd4e5f6a7-b8c9-0123-def0-456789abcdef'),
  ('65000000-0000-4000-8000-000000000063', 'd0000000-0000-0000-0000-000000040701',
   'Vier-Augen-Freigabe von Zahlungen – Abgleich Zahlungslauf',
   'Entwurf eines teilautomatisierten Tests: Der Abgleich von Erfasser und Freigeber je Zahlung soll aus dem Zahlungslauf gelesen werden; die Klärung der Ausnahmen bleibt manuell. Noch nicht aktiv, weil die Anbindung an das Buchhaltungssystem fehlt.',
   'hybrid',
   'Ziel: Nachweis der Funktionstrennung bei Zahlungsfreigaben (IKS, Zahlungsverkehr).' || E'\n' ||
   'Grundgesamtheit: alle Zahlungen eines Zahlungslaufs oberhalb der Freigabegrenze.' || E'\n' ||
   'Nachweise: Zahlungslaufprotokoll, Liste der Ausnahmen mit Begründung.',
   '[{"order": 1, "instruction": "Zahlungslaufprotokoll des Prüfzeitraums aus dem Buchhaltungssystem lesen.", "expectedResult": "Das Protokoll enthält je Zahlung Erfasser, Freigeber und Betrag.", "isAutomated": true},
     {"order": 2, "instruction": "Zahlungen markieren, bei denen Erfasser und Freigeber dieselbe Person sind oder die Freigabe fehlt.", "expectedResult": "Es gibt keine markierte Zahlung oberhalb der Freigabegrenze.", "isAutomated": true},
     {"order": 3, "instruction": "Markierte Zahlungen mit der Leitung Finanzbuchhaltung klären und die Begründung dokumentieren.", "expectedResult": "Jede Ausnahme ist begründet und nachträglich freigegeben.", "isAutomated": false}]',
   'database', 'on_demand', 45, '{"fail": "critical", "inconclusive": "medium"}', false,
   'a7b8c9d0-e1f2-3456-0123-789abcdef012')
) AS v(id, control_id, name, description, test_type, content, steps, connector_type, frequency,
       minutes, severity, is_active, author)
JOIN control c ON c.id = v.control_id::uuid
              AND c.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
              AND c.deleted_at IS NULL
ON CONFLICT (id) DO NOTHING;

-- ── Control test checklists ─────────────────────────────────────────────────
-- Items follow updateChecklistSchema. completed_items is counted the way
-- PATCH /control-testing/checklists/[id] counts it: items with a response
-- other than "na". total_items is the length of the list.
INSERT INTO control_test_checklist
  (id, org_id, control_id, name, description, items, total_items, completed_items, status,
   ai_generated, assignee_id, completed_at, due_date, created_by, created_at, updated_at)
SELECT v.id::uuid, c.org_id, c.id, v.name, v.description, v.items::jsonb,
       jsonb_array_length(v.items::jsonb),
       (SELECT count(*)::int FROM jsonb_array_elements(v.items::jsonb) i
         WHERE i ? 'response' AND i ->> 'response' <> 'na'),
       v.status, false, v.assignee::uuid,
       CASE WHEN v.status = 'completed' THEN now() - make_interval(days => v.done_days_ago) END,
       now() + make_interval(days => v.due_in_days), v.author::uuid,
       now() - make_interval(days => v.created_days_ago),
       now() - make_interval(days => v.done_days_ago)
FROM (VALUES
  ('65000000-0000-4000-8000-000000000071', 'd0000000-0000-0000-0000-000000000203',
   'Datensicherung: Wirksamkeitsprüfung zum Quartalsende',
   'Prüfliste zur Wirksamkeit der Datensicherung und Wiederherstellung für die kritischen Systeme.',
   '[{"order": 1, "question": "Sind alle kritischen Systeme im Sicherungsplan erfasst?", "guidance": "Asset-Liste der kritischen Systeme mit dem Sicherungsplan abgleichen.", "evidenceRequired": true, "response": "yes", "notes": "Abgleich ohne Abweichung; 14 von 14 Systemen erfasst."},
     {"order": 2, "question": "Wurden die täglichen Sicherungsläufe im Prüfzeitraum ohne Fehler abgeschlossen?", "guidance": "Sicherungsprotokolle der letzten 30 Tage stichprobenartig prüfen.", "evidenceRequired": true, "response": "partial", "notes": "Zwei Läufe des Dateiservers brachen ab und wurden am Folgetag nachgeholt."},
     {"order": 3, "question": "Wird mindestens eine Sicherungskopie offline oder unveränderbar aufbewahrt?", "guidance": "Konfiguration des Sicherungsziels und die Aufbewahrungsfrist prüfen.", "evidenceRequired": true, "response": "yes", "notes": "Unveränderbarer Speicher mit 30 Tagen Aufbewahrung."},
     {"order": 4, "question": "Wurde im Quartal ein Wiederherstellungstest durchgeführt und dokumentiert?", "guidance": "Wiederherstellungsprotokoll mit Zeitstempeln anfordern.", "evidenceRequired": true, "response": "yes", "notes": "Test des ERP-Systems, Wiederanlauf in 3 Stunden 40 Minuten."},
     {"order": 5, "question": "Sind die Zugriffe auf das Sicherungssystem auf benannte Administratoren beschränkt?", "guidance": "Berechtigungsliste des Sicherungssystems prüfen.", "evidenceRequired": false, "response": "yes", "notes": "Vier benannte Administratoren, alle mit Mehrfaktor-Anmeldung."}]',
   'completed', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   21, 6, -4),
  ('65000000-0000-4000-8000-000000000072', 'd0000000-0000-0000-0000-000000000202',
   'Zugriffskontrolle: Rezertifizierung der Berechtigungen',
   'Prüfliste zur quartalsweisen Überprüfung der Zugriffsrechte. In Bearbeitung: die Nachweise der Fachbereiche stehen noch aus.',
   '[{"order": 1, "question": "Liegt eine aktuelle Liste aller privilegierten Konten vor?", "guidance": "Export aus dem Verzeichnisdienst mit Abrufdatum anfordern.", "evidenceRequired": true, "response": "yes", "notes": "Export liegt vor, 87 privilegierte Konten."},
     {"order": 2, "question": "Wurden alle privilegierten Konten im Quartal vom Vorgesetzten bestätigt?", "guidance": "Rezertifizierungsliste mit den Freigaben abgleichen.", "evidenceRequired": true, "response": "partial", "notes": "Bestätigungen für 71 von 87 Konten; zwei Fachbereiche haben noch nicht geantwortet."},
     {"order": 3, "question": "Wurden die Konten ausgeschiedener Mitarbeiter fristgerecht gesperrt?", "guidance": "Austrittsliste der Personalabteilung mit dem Sperrprotokoll abgleichen.", "evidenceRequired": true, "response": "yes", "notes": "Sechs Austritte, alle am letzten Arbeitstag gesperrt."},
     {"order": 4, "question": "Sind Funktionskonten einem verantwortlichen Mitarbeiter zugeordnet?", "guidance": "Liste der Funktions- und Dienstkonten prüfen.", "evidenceRequired": false},
     {"order": 5, "question": "Werden Notfallzugänge protokolliert und nach Nutzung zurückgesetzt?", "guidance": "Protokoll der Notfallzugänge des Quartals einsehen.", "evidenceRequired": true},
     {"order": 6, "question": "Wurden die Abweichungen der letzten Rezertifizierung behoben?", "guidance": "Maßnahmenliste der Vorperiode prüfen.", "evidenceRequired": false}]',
   'in_progress', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   9, 2, 10)
) AS v(id, control_id, name, description, items, status, assignee, author,
       created_days_ago, done_days_ago, due_in_days)
JOIN control c ON c.id = v.control_id::uuid
              AND c.org_id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
              AND c.deleted_at IS NULL
ON CONFLICT (id) DO NOTHING;

-- ── Relationships between organisations ─────────────────────────────────────
-- Source is always the demo tenant (see header); the targets are the
-- organisations seed_demo_00_platform creates under fixed ids. Types follow
-- orgRelationshipTypeValues, strength is the coupling in percent.
INSERT INTO org_entity_relationship
  (id, source_org_id, target_org_id, relationship_type, strength, description)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', o.id, v.rel_type, v.strength,
       v.description
FROM (VALUES
  ('65000000-0000-4000-8000-000000000081', 'b2c3d4e5-f6a7-8901-bcde-f12345678901',
   'shared_it', 85,
   'Gemeinsames Rechenzentrum, zentraler Verzeichnisdienst und konzernweites ERP-System.'),
  ('65000000-0000-4000-8000-000000000082', '87746c01-50a6-4abc-bb81-6613f6ffaf99',
   'financial_dependency', 65,
   'Cash-Pooling und konzerninterne Darlehen über die Holding.'),
  ('65000000-0000-4000-8000-000000000083', 'c3d4e5f6-a7b8-9012-cdef-123456789012',
   'shared_vendor', 55,
   'Derselbe Cloud-Provider und derselbe Managed-Service-Dienstleister für den IT-Betrieb.'),
  ('65000000-0000-4000-8000-000000000084', 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
   'shared_process', 40,
   'Zentrale Auftragsabwicklung und gemeinsamer Einkauf über das Shared Service Center.'),
  ('65000000-0000-4000-8000-000000000085', '7cf7aa82-af08-48f5-80d0-eb46b6e37319',
   'data_flow', 30,
   'Täglicher Austausch von Sendungs- und Kundendaten über die Logistik-Schnittstelle.')
) AS v(id, target_org_id, rel_type, strength, description)
JOIN organization o ON o.id = v.target_org_id::uuid AND o.deleted_at IS NULL
ON CONFLICT (id) DO NOTHING;
