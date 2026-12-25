-- =============================================================================
-- ARCTOS demo data seed 42 -- enterprise risk, second part: emerging risks,
-- risk events, interconnections, treatment links, framework mappings and
-- appetite thresholds (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   emerging_risk             emerging risk radar, weekly review job
--   risk_event                loss and near-miss events
--   risk_interconnection      risk interconnections
--   risk_treatment_link       a treatment that also mitigates other risks
--   risk_framework_mapping    risk detail, framework requirements
--   risk_appetite_threshold   appetite dashboard, breaches, daily check
--
-- Every row as its create route writes it, on the risks and treatments of
-- seed_demo_data and seed_demo_11:
--
--   * POST /erm/emerging-risks: status stays `monitoring` -- no route
--     changes it, and none promotes an emerging risk.
--   * POST /erm/risk-events, POST /erm/interconnections (no self-link),
--     POST /risk-treatment-links (both ends in the organisation),
--     POST /risks/[id]/framework-mappings (the requirement is a catalogue
--     entry, resolved by catalogue and code).
--   * POST /erm/risk-appetite (admin): one threshold per category. They are
--     set where the register already sits: the compliance threshold lies
--     below three residual scores, so the daily appetite check flags those
--     risks and opens a task for their owner -- what the dashboard is for.
--
-- Depends on: seed_demo_00, seed_demo_data and 11 (risks, treatments), the
-- ISO 27001 Annex A, GDPR and NIS2 catalogues. Rows whose parent is missing
-- are skipped.
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e4200000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', true);
SELECT set_config('app.current_user_email', 'demo.risk@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Peter Zimmermann', true);

-- -----------------------------------------------------------------------------
-- Emerging risks.
-- -----------------------------------------------------------------------------
INSERT INTO emerging_risk (id, org_id, title, description, category, time_horizon, potential_impact,
                           probability_trend, monitoring_triggers, responsible_id, next_review_date,
                           created_by)
SELECT v.id::uuid, o.id, v.title, v.descr, v.cat, v.horizon, v.impact, v.trend, v.triggers,
       v.resp::uuid, v.review::date, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456'
FROM (VALUES
  ('e4200000-0000-4000-8000-000000000101', 'KI-gestuetzte Angriffe auf Authentifizierung',
   'Stimmklone und taeuschend echte Nachrichten unterlaufen Rueckrufverfahren und Freigaben.',
   'cyber', '3y', 'significant', 'increasing',
   'Vorfaelle mit Stimm- oder Videofaelschung im eigenen Umfeld; Warnungen der Cybersicherheitsbehoerden.',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', '2026-11-02'),
  ('e4200000-0000-4000-8000-000000000102', 'Quantenrechner brechen heutige Verschluesselung',
   'Heute abgefangene Daten koennten spaeter entschluesselt werden.',
   'technology', '10y', 'critical', 'increasing',
   'Fortschritte bei fehlerkorrigierten Quantenrechnern; Fristen fuer Post-Quanten-Verfahren.',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', '2027-03-31'),
  ('e4200000-0000-4000-8000-000000000103', 'Wassermangel am Produktionsstandort',
   'Laengere Trockenperioden koennten Kuehlung und Reinigung einschraenken.',
   'esg', '5y', 'moderate', 'stable',
   'Pegelstaende, behoerdliche Nutzungsbeschraenkungen.',
   'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', '2026-12-15')
) AS v(id, title, descr, cat, horizon, impact, trend, triggers, resp, review)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Risk events.
-- -----------------------------------------------------------------------------
INSERT INTO risk_event (id, org_id, risk_id, title, description, event_date, event_type,
                        actual_impact_eur, actual_impact_qualitative, affected_entities,
                        root_cause, response_actions, duration_days, category, created_by)
SELECT v.id::uuid, r.org_id, r.id, v.title, v.descr, v.at::date, v.etype, v.eur, v.qual,
       v.affected::jsonb, v.cause, v.response, v.days, v.cat, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456'
FROM (VALUES
  ('e4200000-0000-4000-8000-000000000201', 'd0000000-0000-0000-0000-000000001012',
   'Phishing-Mail mit gefaelschter Rechnung erreicht die Buchhaltung',
   'Eine Mitarbeiterin meldete die Mail, bevor der Anhang geoeffnet wurde.',
   '2026-05-12', 'near_miss', NULL, 'low', '[]',
   'Absenderdomain mit vertauschten Buchstaben; Filter erkannte sie nicht.',
   'Domain gesperrt, Warnhinweis an alle Beschaeftigten, Filterregel ergaenzt.', 0, 'cyber'),
  ('e4200000-0000-4000-8000-000000000202', 'd0000000-0000-0000-0000-000000000102',
   'Ausfall des Cloud-Speichers beim Infrastrukturanbieter',
   'Speicherausfall von 78 Minuten; Auftragsannahme stand still.',
   '2026-08-14', 'materialized', 18500.00, 'moderate',
   '[{"type":"process","id":"d0000000-0000-0000-0000-000000001403","name":"Auftragsabwicklung Logistik"}]',
   'Fehlerhaftes Firmware-Update im Speichercluster des Anbieters.',
   'Eskalation an den Anbieter, manuelle Auftragserfassung, SLA-Gutschrift beantragt.', 1, 'operational')
) AS v(id, risk, title, descr, at, etype, eur, qual, affected, cause, response, days, cat)
JOIN risk r ON r.id = v.risk::uuid
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Interconnections (never a risk with itself).
-- -----------------------------------------------------------------------------
INSERT INTO risk_interconnection (id, org_id, source_risk_id, target_risk_id, correlation_type,
                                  strength, direction, description)
SELECT v.id::uuid, s.org_id, s.id, t.id, v.ctype, v.strength, v.dir, v.descr
FROM (VALUES
  ('e4200000-0000-4000-8000-000000000301', 'd0000000-0000-0000-0000-000000001012', 'd0000000-0000-0000-0000-000000000101',
   'triggers', 'strong', 'unidirectional', 'Phishing ist der haeufigste Einstieg fuer Ransomware.'),
  ('e4200000-0000-4000-8000-000000000302', 'd0000000-0000-0000-0000-000000000105', 'd0000000-0000-0000-0000-000000001007',
   'shares_cause', 'moderate', 'bidirectional', 'Beide entstehen aus der Bindung an einen einzigen Cloud-Anbieter.'),
  ('e4200000-0000-4000-8000-000000000303', 'd0000000-0000-0000-0000-000000001015', 'd0000000-0000-0000-0000-000000000102',
   'amplifies', 'moderate', 'unidirectional', 'Ein kompromittierter Dienstleister verlaengert jede Lieferkettenunterbrechung.')
) AS v(id, src, tgt, ctype, strength, dir, descr)
JOIN risk s ON s.id = v.src::uuid
JOIN risk t ON t.id = v.tgt::uuid AND t.org_id = s.org_id
WHERE v.src <> v.tgt
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Treatments that also mitigate other risks.
-- -----------------------------------------------------------------------------
INSERT INTO risk_treatment_link (id, risk_id, treatment_id, org_id, linked_at, linked_by)
SELECT v.id::uuid, r.id, t.id, r.org_id, v.at::timestamptz, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456'
FROM (VALUES
  ('e4200000-0000-4000-8000-000000000401', 'd0000000-0000-0000-0000-000000001012', 'd0000000-0000-0000-0000-000000000301', '2026-03-10 10:00:00+00'),
  ('e4200000-0000-4000-8000-000000000402', 'd0000000-0000-0000-0000-000000001015', 'd0000000-0000-0000-0000-000000000301', '2026-03-10 10:05:00+00'),
  ('e4200000-0000-4000-8000-000000000403', 'd0000000-0000-0000-0000-000000001005', 'd0000000-0000-0000-0000-000000000303', '2026-04-02 14:20:00+00')
) AS v(id, risk, treatment, at)
JOIN risk r ON r.id = v.risk::uuid
JOIN risk_treatment t ON t.id = v.treatment::uuid AND t.org_id = r.org_id
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Framework requirements per risk (catalogue entries by catalogue and code).
-- -----------------------------------------------------------------------------
INSERT INTO risk_framework_mapping (id, org_id, risk_id, requirement_id, created_by)
SELECT v.id::uuid, r.org_id, r.id, e.id, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456'
FROM (VALUES
  ('e4200000-0000-4000-8000-000000000501', 'd0000000-0000-0000-0000-000000000101', 'c0000000-0000-0000-0000-270010000006', 'A.8.7'),
  ('e4200000-0000-4000-8000-000000000502', 'd0000000-0000-0000-0000-000000000101', 'c0000000-0000-0000-0000-270010000006', 'A.8.13'),
  ('e4200000-0000-4000-8000-000000000503', 'd0000000-0000-0000-0000-000000000103', 'c0000000-0000-0000-0000-9d9200000001', 'Art.32'),
  ('e4200000-0000-4000-8000-000000000504', 'd0000000-0000-0000-0000-000000001003', 'c0000000-0000-0000-0000-415200000002', 'Art.23.1'),
  ('e4200000-0000-4000-8000-000000000505', 'd0000000-0000-0000-0000-000000000105', 'c0000000-0000-0000-0000-270010000006', 'A.5.30')
) AS v(id, risk, catalog, code)
JOIN risk r ON r.id = v.risk::uuid
JOIN catalog_entry e ON e.catalog_id = v.catalog::uuid AND e.code = v.code
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- Appetite thresholds, one per category (residual score 1..25).
-- -----------------------------------------------------------------------------
INSERT INTO risk_appetite_threshold (id, org_id, risk_category, max_residual_score,
                                     max_residual_ale, escalation_role, created_by)
SELECT v.id::uuid, o.id, v.cat, v.score, v.ale, v.role, 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768'
FROM (VALUES
  ('e4200000-0000-4000-8000-000000000601', 'cyber',        8,  250000.00, 'risk_manager'),
  ('e4200000-0000-4000-8000-000000000602', 'operational',  9,  150000.00, 'risk_manager'),
  ('e4200000-0000-4000-8000-000000000603', 'compliance',   6,  NULL,      'admin'),
  ('e4200000-0000-4000-8000-000000000604', 'strategic',   12,  NULL,      'admin'),
  ('e4200000-0000-4000-8000-000000000605', 'financial',   10,  100000.00, 'admin'),
  ('e4200000-0000-4000-8000-000000000606', 'reputational', 8,  NULL,      'admin'),
  ('e4200000-0000-4000-8000-000000000607', 'esg',          9,  NULL,      'risk_manager')
) AS v(id, cat, score, ale, role)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;
