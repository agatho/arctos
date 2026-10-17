-- =============================================================================
-- ARCTOS demo data seed 19 -- ESG metrics, measurements, targets, double
-- materiality and annual reports (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured the ESG core as read by the
-- product and written by no seed:
--
--   esrs_metric                 read by 11 API routes, incl. the ESG dashboard
--   esg_measurement             read by  8
--   esg_materiality_assessment  read by  8, incl. finalize
--   esg_materiality_topic       read by  8
--   esg_target, esg_annual_report, esg_materiality_vote
--
-- The 65 ESRS datapoint definitions are reference data and exist; nothing
-- measured against them did.
--
-- Datapoints are referenced by their ESRS code, never by id:
-- seed_esrs_datapoints.sql gives them gen_random_uuid() ids, so an id here
-- would point at a different row -- or none -- on every database. A metric
-- whose datapoint is missing is simply not created.
--
-- What the data says, for a mid-sized manufacturer of about 850 people:
--   * twelve metrics across E1, E3, E5, S1 and G1, measured for 2024 and 2025,
--     with year-on-year change and an explanation where it is large;
--   * four targets, one of them SBTi-aligned, spread over on track, at risk
--     and off track;
--   * a completed double-materiality assessment for 2025 -- ten ESRS topics,
--     three stakeholder votes each, topic scores the mean of their votes and
--     materiality by the finalize route's own rule (either score >= 5.0) --
--     and an open 2026 assessment with the same topics still unscored, so a
--     tester can vote and finalize;
--   * the 2024 report published, the 2025 report in review.
--
-- Depends on: seed_demo_00 (tenant, personas) and seed_esrs_datapoints.sql.
-- Idempotent: fixed ids with ON CONFLICT; votes guarded by "no vote on this
-- assessment yet".
-- Deterministic ids: e1900000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- -----------------------------------------------------------------------------
-- Metrics, each bound to an ESRS datapoint by code
-- -----------------------------------------------------------------------------
-- Responsible: Andrea Fischer (QM) for environment, Thomas Schmidt
-- (compliance) for social and governance. collection_method is the API's
-- enum (manual, import, calculated) and a varchar(20) -- not a description.
INSERT INTO esrs_metric
  (id, org_id, datapoint_id, name, unit, frequency, collection_method,
   calculation_formula, responsible_user_id, is_active)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', d.id, v.name, v.unit,
       'annual'::esg_frequency, v.method, v.formula, v.owner::uuid, true
FROM (VALUES
  ('e1900000-0000-4000-8000-000000000101', 'E1-6.p44',   'Scope-1-Emissionen', 'tCO2e', 'calculated', 'Brennstoffverbrauch je Standort x Emissionsfaktor', 'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e1900000-0000-4000-8000-000000000102', 'E1-6.p45',   'Scope-2-Emissionen (standortbasiert)', 'tCO2e', 'calculated', 'Bezogene Energie x landesspezifischer Emissionsfaktor', 'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e1900000-0000-4000-8000-000000000103', 'E1-6.p51',   'Scope-3-Emissionen', 'tCO2e', 'calculated', 'Einkaufsvolumen je Warengruppe x Branchenfaktor', 'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e1900000-0000-4000-8000-000000000104', 'E1-6.p52',   'THG-Emissionen gesamt', 'tCO2e', 'calculated', 'Scope 1 + Scope 2 + Scope 3', 'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e1900000-0000-4000-8000-000000000105', 'E1-5.p41',   'Gesamtenergieverbrauch', 'MWh', 'import', NULL, 'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e1900000-0000-4000-8000-000000000106', 'E1-5.p40',   'Energie aus erneuerbaren Quellen', 'MWh', 'manual', NULL, 'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e1900000-0000-4000-8000-000000000107', 'E3-4.p28',   'Wasserverbrauch', 'm3', 'import', NULL, 'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e1900000-0000-4000-8000-000000000108', 'E5-5.p37',   'Abfallaufkommen', 'tonnes', 'manual', NULL, 'a7b8c9d0-e1f2-3456-0123-789abcdef012'),
  ('e1900000-0000-4000-8000-000000000109', 'S1-6.p50',   'Beschaeftigte (Kopfzahl)', 'headcount', 'import', NULL, 'd4e5f6a7-b8c9-0123-def0-456789abcdef'),
  ('e1900000-0000-4000-8000-000000000110', 'S1-14.p88b', 'Meldepflichtige Arbeitsunfaelle', 'count', 'manual', NULL, 'd4e5f6a7-b8c9-0123-def0-456789abcdef'),
  ('e1900000-0000-4000-8000-000000000111', 'S1-16.p97',  'Geschlechtsspezifisches Lohngefaelle', '%', 'calculated', '(Mittel maennlich - Mittel weiblich) / Mittel maennlich', 'd4e5f6a7-b8c9-0123-def0-456789abcdef'),
  ('e1900000-0000-4000-8000-000000000112', 'G1-6.p30',   'Durchschnittliche Zahlungsfrist', 'days', 'calculated', 'Mittel aus Rechnungs- und Zahlungsdatum', 'd4e5f6a7-b8c9-0123-def0-456789abcdef')
) AS v(id, code, name, unit, method, formula, owner)
JOIN esrs_datapoint_definition d ON d.datapoint_code = v.code
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Measurements: 2024 and 2025. 2025 carries the prior-year value and change.
-- Totals are consistent: THG gesamt = Scope 1 + 2 + 3 in both years.
-- -----------------------------------------------------------------------------
INSERT INTO esg_measurement
  (id, org_id, metric_id, period_start, period_end, value, unit, data_quality,
   source, verified_by, verified_at, previous_year_value, yoy_change_percent,
   yoy_explanation, recorded_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', m.id,
       make_date(v.yr, 1, 1), make_date(v.yr, 12, 31), v.val, m.unit,
       v.q::data_quality, v.src,
       CASE WHEN v.yr = 2024 THEN 'c9d0e1f2-a3b4-5678-2345-9abcdef01234'::uuid END,
       CASE WHEN v.yr = 2024 THEN '2025-03-20 10:00:00+00'::timestamptz END,
       v.prev,
       CASE WHEN v.prev IS NOT NULL AND v.prev <> 0
            THEN round(100.0 * (v.val - v.prev) / v.prev, 1) END,
       v.why,
       make_timestamptz(v.yr + 1, 2, 15, 9, 0, 0, 'UTC')
FROM (VALUES
  ('e1900000-0000-4000-8000-000000000201', 'e1900000-0000-4000-8000-000000000101', 2024,  4120.0, NULL,    'measured',   'Energiecontrolling', NULL),
  ('e1900000-0000-4000-8000-000000000301', 'e1900000-0000-4000-8000-000000000101', 2025,  3870.0, 4120.0,  'measured',   'Energiecontrolling', NULL),
  ('e1900000-0000-4000-8000-000000000202', 'e1900000-0000-4000-8000-000000000102', 2024,  2650.0, NULL,    'calculated', 'Stromrechnungen', NULL),
  ('e1900000-0000-4000-8000-000000000302', 'e1900000-0000-4000-8000-000000000102', 2025,  2210.0, 2650.0,  'calculated', 'Stromrechnungen', 'Zwei Standorte beziehen seit April Strom aus erneuerbaren Quellen.'),
  ('e1900000-0000-4000-8000-000000000203', 'e1900000-0000-4000-8000-000000000103', 2024, 38400.0, NULL,    'estimated',  'Einkaufsauswertung', NULL),
  ('e1900000-0000-4000-8000-000000000303', 'e1900000-0000-4000-8000-000000000103', 2025, 37100.0, 38400.0, 'estimated',  'Einkaufsauswertung', NULL),
  ('e1900000-0000-4000-8000-000000000204', 'e1900000-0000-4000-8000-000000000104', 2024, 45170.0, NULL,    'calculated', 'Summe Scope 1-3', NULL),
  ('e1900000-0000-4000-8000-000000000304', 'e1900000-0000-4000-8000-000000000104', 2025, 43180.0, 45170.0, 'calculated', 'Summe Scope 1-3', NULL),
  ('e1900000-0000-4000-8000-000000000205', 'e1900000-0000-4000-8000-000000000105', 2024, 18900.0, NULL,    'measured',   'Zaehlerstaende', NULL),
  ('e1900000-0000-4000-8000-000000000305', 'e1900000-0000-4000-8000-000000000105', 2025, 18350.0, 18900.0, 'measured',   'Zaehlerstaende', NULL),
  ('e1900000-0000-4000-8000-000000000206', 'e1900000-0000-4000-8000-000000000106', 2024,  5200.0, NULL,    'measured',   'Herkunftsnachweise', NULL),
  ('e1900000-0000-4000-8000-000000000306', 'e1900000-0000-4000-8000-000000000106', 2025,  7900.0, 5200.0,  'measured',   'Herkunftsnachweise', 'Umstellung zweier Standorte auf Strom aus erneuerbaren Quellen.'),
  ('e1900000-0000-4000-8000-000000000207', 'e1900000-0000-4000-8000-000000000107', 2024, 41200.0, NULL,    'measured',   'Zaehlerstaende', NULL),
  ('e1900000-0000-4000-8000-000000000307', 'e1900000-0000-4000-8000-000000000107', 2025, 39800.0, 41200.0, 'measured',   'Zaehlerstaende', NULL),
  ('e1900000-0000-4000-8000-000000000208', 'e1900000-0000-4000-8000-000000000108', 2024,   860.0, NULL,    'measured',   'Entsorgungsnachweise', NULL),
  ('e1900000-0000-4000-8000-000000000308', 'e1900000-0000-4000-8000-000000000108', 2025,   812.0, 860.0,   'measured',   'Entsorgungsnachweise', NULL),
  ('e1900000-0000-4000-8000-000000000209', 'e1900000-0000-4000-8000-000000000109', 2024,   812.0, NULL,    'measured',   'Personalsystem', NULL),
  ('e1900000-0000-4000-8000-000000000309', 'e1900000-0000-4000-8000-000000000109', 2025,   846.0, 812.0,   'measured',   'Personalsystem', NULL),
  ('e1900000-0000-4000-8000-000000000210', 'e1900000-0000-4000-8000-000000000110', 2024,    14.0, NULL,    'measured',   'Unfallmeldungen', NULL),
  ('e1900000-0000-4000-8000-000000000310', 'e1900000-0000-4000-8000-000000000110', 2025,     9.0, 14.0,    'measured',   'Unfallmeldungen', 'Neue Unterweisungen an den Pressen; drei der fuenf Unfallschwerpunkte entschaerft.'),
  ('e1900000-0000-4000-8000-000000000211', 'e1900000-0000-4000-8000-000000000111', 2024,    11.8, NULL,    'calculated', 'Lohndaten', NULL),
  ('e1900000-0000-4000-8000-000000000311', 'e1900000-0000-4000-8000-000000000111', 2025,    10.9, 11.8,    'calculated', 'Lohndaten', NULL),
  ('e1900000-0000-4000-8000-000000000212', 'e1900000-0000-4000-8000-000000000112', 2024,    34.0, NULL,    'calculated', 'Kreditorenbuchhaltung', NULL),
  ('e1900000-0000-4000-8000-000000000312', 'e1900000-0000-4000-8000-000000000112', 2025,    31.0, 34.0,    'calculated', 'Kreditorenbuchhaltung', NULL)
) AS v(id, metric, yr, val, prev, q, src, why)
JOIN esrs_metric m ON m.id = v.metric::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Targets
-- -----------------------------------------------------------------------------
INSERT INTO esg_target
  (id, org_id, metric_id, name, baseline_year, baseline_value, target_year,
   target_value, target_type, sbti_aligned, status)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', m.id, v.name, v.by, v.bv,
       v.ty, v.tv, v.tt::target_type, v.sbti, v.st::target_status
FROM (VALUES
  ('e1900000-0000-4000-8000-000000000401', 'e1900000-0000-4000-8000-000000000101', 'Scope-1-Emissionen um 42 % senken', 2024, 4120.0, 2030, 2390.0, 'absolute', true,  'on_track'),
  ('e1900000-0000-4000-8000-000000000402', 'e1900000-0000-4000-8000-000000000106', 'Erneuerbare Energie auf 14.000 MWh', 2024, 5200.0, 2030, 14000.0, 'absolute', false, 'on_track'),
  ('e1900000-0000-4000-8000-000000000403', 'e1900000-0000-4000-8000-000000000107', 'Wasserverbrauch um 20 % senken', 2024, 41200.0, 2028, 33000.0, 'relative', false, 'off_track'),
  ('e1900000-0000-4000-8000-000000000404', 'e1900000-0000-4000-8000-000000000111', 'Lohngefaelle unter 5 %', 2024, 11.8, 2028, 5.0, 'absolute', false, 'at_risk')
) AS v(id, metric, name, by, bv, ty, tv, tt, sbti, st)
JOIN esrs_metric m ON m.id = v.metric::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Double materiality: 2025 completed, 2026 open (ema_org_year_idx is unique)
-- -----------------------------------------------------------------------------
INSERT INTO esg_materiality_assessment
  (id, org_id, reporting_year, status, started_at, completed_at, created_by)
VALUES
  ('e1900000-0000-4000-8000-000000000501', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 2025,
   'completed', '2025-09-01 09:00:00+00', '2025-11-28 15:00:00+00', 'd4e5f6a7-b8c9-0123-def0-456789abcdef'),
  ('e1900000-0000-4000-8000-000000000502', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 2026,
   'in_progress', '2026-09-01 09:00:00+00', NULL, 'd4e5f6a7-b8c9-0123-def0-456789abcdef')
ON CONFLICT DO NOTHING;

-- The ten ESRS topics, in both assessments. Scores stay empty here: for 2025
-- they are computed from the votes below, for 2026 nobody has voted yet.
INSERT INTO esg_materiality_topic (id, assessment_id, esrs_standard, topic_name, justification)
SELECT (CASE a.yr WHEN 2025 THEN 'e1900000-0000-4000-8000-0000000006' ELSE 'e1900000-0000-4000-8000-0000000007' END || t.nn)::uuid,
       a.id, t.std, t.name,
       CASE WHEN a.yr = 2025 THEN t.why END
FROM (VALUES
  (2025, 'e1900000-0000-4000-8000-000000000501'::uuid),
  (2026, 'e1900000-0000-4000-8000-000000000502'::uuid)
) AS a(yr, id)
CROSS JOIN (VALUES
  ('01', 'E1', 'Klimawandel', 'Energieintensive Fertigung; Kunden verlangen Emissionsdaten je Produkt.'),
  ('02', 'E2', 'Umweltverschmutzung', 'Loesemittel in der Oberflaechenbehandlung; Auswirkung wesentlich, finanzielles Risiko gering.'),
  ('03', 'E3', 'Wasser- und Meeresressourcen', 'Kuehlwasser im geschlossenen Kreislauf; keine Standorte in Gebieten mit Wassermangel.'),
  ('04', 'E4', 'Biologische Vielfalt und Oekosysteme', 'Keine Standorte in oder nahe Schutzgebieten.'),
  ('05', 'E5', 'Ressourcennutzung und Kreislaufwirtschaft', 'Metallabfaelle und Verpackung; Rohstoffpreise schlagen direkt auf die Marge durch.'),
  ('06', 'S1', 'Eigene Belegschaft', 'Arbeitssicherheit in der Fertigung und Fachkraeftebindung.'),
  ('07', 'S2', 'Arbeitskraefte in der Wertschoepfungskette', 'Zulieferer fuer Gussteile in Laendern mit erhoehtem Risiko.'),
  ('08', 'S3', 'Betroffene Gemeinschaften', 'Geringe Auswirkung ueber die Standortnachbarschaft hinaus.'),
  ('09', 'S4', 'Verbraucher und Endnutzer', 'Geschaeftskunden; Produktsicherheit ueber Normen abgedeckt.'),
  ('10', 'G1', 'Unternehmensfuehrung', 'Lieferantenbeziehungen, Zahlungspraktiken und Korruptionspraevention.')
) AS t(nn, std, name, why)
ON CONFLICT (id) DO NOTHING;

-- Three votes per 2025 topic. Voter types from the vote route's own enum.
-- Personas vote by id, external stakeholders by name.
INSERT INTO esg_materiality_vote
  (topic_id, voter_id, voter_name, voter_type, impact_score, financial_score, comment, voted_at)
SELECT ('e1900000-0000-4000-8000-0000000006' || v.nn)::uuid,
       v.voter::uuid, v.vname, v.vtype, v.imp, v.fin, NULL,
       '2025-10-15 10:00:00+00'::timestamptz
FROM (VALUES
  ('01', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', NULL, 'internal', 8.0, 7.0),
  ('01', NULL, 'Kundenbeirat', 'customer', 8.5, 8.0),
  ('01', NULL, 'Hausbank', 'investor', 7.5, 7.0),
  ('02', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', NULL, 'internal', 5.5, 3.5),
  ('02', NULL, 'Umweltverband Region Nord', 'ngo', 6.0, 3.0),
  ('02', NULL, 'Hausbank', 'investor', 4.5, 4.5),
  ('03', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', NULL, 'internal', 3.0, 2.5),
  ('03', NULL, 'Umweltverband Region Nord', 'ngo', 4.0, 2.5),
  ('03', NULL, 'Hausbank', 'investor', 3.0, 3.0),
  ('04', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', NULL, 'internal', 2.5, 2.0),
  ('04', NULL, 'Umweltverband Region Nord', 'ngo', 3.5, 2.0),
  ('04', NULL, 'Hausbank', 'investor', 2.0, 2.0),
  ('05', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', NULL, 'internal', 6.0, 5.5),
  ('05', NULL, 'Kundenbeirat', 'customer', 6.5, 4.5),
  ('05', NULL, 'Hausbank', 'investor', 5.5, 5.0),
  ('06', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', NULL, 'internal', 8.0, 6.5),
  ('06', NULL, 'Betriebsrat', 'internal', 8.0, 6.0),
  ('06', NULL, 'Hausbank', 'investor', 7.0, 6.5),
  ('07', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', NULL, 'internal', 6.0, 4.0),
  ('07', NULL, 'Gussteile-Lieferant', 'supplier', 6.5, 4.5),
  ('07', NULL, 'Kundenbeirat', 'customer', 6.5, 4.5),
  ('08', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', NULL, 'internal', 3.0, 2.0),
  ('08', NULL, 'Umweltverband Region Nord', 'ngo', 3.5, 2.5),
  ('08', NULL, 'Hausbank', 'investor', 2.5, 2.5),
  ('09', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', NULL, 'internal', 4.0, 4.5),
  ('09', NULL, 'Kundenbeirat', 'customer', 4.5, 5.0),
  ('09', NULL, 'Hausbank', 'investor', 3.5, 4.5),
  ('10', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', NULL, 'internal', 7.0, 6.0),
  ('10', NULL, 'Gussteile-Lieferant', 'supplier', 6.5, 5.0),
  ('10', NULL, 'Hausbank', 'investor', 6.5, 6.0)
) AS v(nn, voter, vname, vtype, imp, fin)
WHERE NOT EXISTS (
  SELECT 1 FROM esg_materiality_vote x
  JOIN esg_materiality_topic t ON t.id = x.topic_id
  WHERE t.assessment_id = 'e1900000-0000-4000-8000-000000000501');

-- 2025 topic scores: the mean of the votes, materiality by the rule the
-- finalize route applies (either score >= 5.0). Consensus is left empty
-- rather than invented: nothing in the product defines its scale.
UPDATE esg_materiality_topic t
SET impact_score    = round(s.imp, 2),
    financial_score = round(s.fin, 2),
    is_material     = (s.imp >= 5.0 OR s.fin >= 5.0)
FROM (
  SELECT topic_id, avg(impact_score) AS imp, avg(financial_score) AS fin
  FROM esg_materiality_vote GROUP BY topic_id
) s
WHERE t.id = s.topic_id
  AND t.assessment_id = 'e1900000-0000-4000-8000-000000000501'
  AND t.impact_score IS NULL;

-- -----------------------------------------------------------------------------
-- Annual reports (ear_org_year_idx is unique per year)
-- -----------------------------------------------------------------------------
INSERT INTO esg_annual_report
  (id, org_id, reporting_year, status, completeness_percent, exported_at,
   approved_by, approved_at)
VALUES
  ('e1900000-0000-4000-8000-000000000901', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 2024,
   'published', 100, '2025-04-30 12:00:00+00', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2025-04-28 10:00:00+00'),
  ('e1900000-0000-4000-8000-000000000902', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', 2025,
   'in_review', 75, NULL, NULL, NULL)
ON CONFLICT DO NOTHING;
