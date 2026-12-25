-- =============================================================================
-- ARCTOS demo data seed 44 -- BI report builder (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   bi_data_source        data source catalogue of the report builder
--   bi_query              saved queries, run by /bi-reports/queries/execute
--   bi_report             report list and designer
--   bi_report_widget      widgets of a report in the designer
--   bi_brand_config       report branding (one row per organisation)
--   bi_scheduled_report   report schedules, picked up by bi-report-scheduler
--   bi_report_execution   execution history
--   bi_shared_dashboard   share links of a report
--
-- Rows as their routes and the worker write them:
--
--   * Queries are plain SELECTs without semicolons, comments or a LIMIT --
--     the execute route rejects the first three and appends the LIMIT
--     itself. They carry no org filter: the route runs them as grc_app with
--     app.current_org_id set, so RLS scopes them to the tenant. Marked
--     `validated`, the status the execute route sets after a successful run.
--   * Widget positions follow biWidgetPositionSchema (12-column grid).
--   * The schedule carries a due date (OP-357: before the fix no route set
--     next_run_at and no schedule ever ran). Its last run on 2026-10-01 is
--     the one execution below, `queued` as the worker writes it -- nothing
--     renders a BI report into a file yet (OP-357), so it stays queued.
--   * The share link has no password: the route stores passwords as given.
--     Its token is drawn when the row is inserted, not written here.
--   * The brand configuration has no custom CSS (rendered nowhere, see
--     upsertBiBrandConfigSchema) and no logo.
--
-- Depends on: seed_demo_00 (tenant, personas).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e4400000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', true);
SELECT set_config('app.current_user_email', 'demo.risk@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Peter Zimmermann', true);

-- -- data sources ---------------------------------------------------------------

INSERT INTO bi_data_source (id, org_id, name, source_type, description, schema_definition,
                            available_columns, refresh_interval_minutes, created_at, updated_at)
SELECT v.id::uuid, o.id, v.name, v.stype::bi_data_source_type, v.descr, v.schema_def::jsonb,
       v.cols::jsonb, v.refresh, timestamptz '2026-09-01 08:00:00+00',
       timestamptz '2026-09-01 08:00:00+00'
FROM (VALUES
  ('e4400000-0000-4000-8000-000000000101', 'Risikoregister', 'erm',
   'Alle nicht geloeschten Risiken mit Kategorie, Status und Bewertung.',
   '{"table":"risk"}',
   '[{"key":"risk_category","label":"Kategorie","type":"string"},
     {"key":"status","label":"Status","type":"string"},
     {"key":"risk_score_inherent","label":"Bruttorisiko","type":"number"},
     {"key":"risk_score_residual","label":"Nettorisiko","type":"number"},
     {"key":"treatment_strategy","label":"Behandlung","type":"string"}]', 60),
  ('e4400000-0000-4000-8000-000000000102', 'Kontrollen', 'ics',
   'Interne Kontrollen mit Typ und Status.',
   '{"table":"control"}',
   '[{"key":"control_type","label":"Kontrolltyp","type":"string"},
     {"key":"status","label":"Status","type":"string"}]', 60),
  ('e4400000-0000-4000-8000-000000000103', 'Feststellungen', 'audit',
   'Feststellungen aus Pruefungen und Kontrolltests nach Schweregrad.',
   '{"table":"finding"}',
   '[{"key":"severity","label":"Schweregrad","type":"string"},
     {"key":"status","label":"Status","type":"string"}]', 240)
) AS v(id, name, stype, descr, schema_def, cols, refresh)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -- saved queries ------------------------------------------------------------

INSERT INTO bi_query (id, org_id, name, description, data_source_id, sql_text, status,
                      result_schema_json, last_validated_at, created_by, created_at, updated_at)
SELECT v.id::uuid, o.id, v.name, v.descr, v.ds::uuid, v.sql_text, 'validated',
       v.result_schema::jsonb, timestamptz '2026-09-01 08:30:00+00',
       'e1f2a3b4-c5d6-7890-4567-bcdef0123456',
       timestamptz '2026-09-01 08:15:00+00', timestamptz '2026-09-01 08:30:00+00'
FROM (VALUES
  ('e4400000-0000-4000-8000-000000000201', 'Risiken je Kategorie',
   'Anzahl und mittleres Nettorisiko je Risikokategorie.',
   'e4400000-0000-4000-8000-000000000101',
   'SELECT risk_category, count(*)::int AS risks, round(avg(risk_score_residual), 1) AS avg_residual FROM risk WHERE deleted_at IS NULL GROUP BY risk_category ORDER BY risks DESC',
   '[{"name":"risk_category","type":"text"},{"name":"risks","type":"integer"},{"name":"avg_residual","type":"numeric"}]'),
  ('e4400000-0000-4000-8000-000000000202', 'Kontrollen je Status',
   'Verteilung der Kontrollen auf ihre Status.',
   'e4400000-0000-4000-8000-000000000102',
   'SELECT status, count(*)::int AS controls FROM control WHERE deleted_at IS NULL GROUP BY status ORDER BY status',
   '[{"name":"status","type":"text"},{"name":"controls","type":"integer"}]'),
  ('e4400000-0000-4000-8000-000000000203', 'Feststellungen je Schweregrad und Status',
   'Offene und erledigte Feststellungen nach Schweregrad.',
   'e4400000-0000-4000-8000-000000000103',
   'SELECT severity, status, count(*)::int AS findings FROM finding WHERE deleted_at IS NULL GROUP BY severity, status ORDER BY severity, status',
   '[{"name":"severity","type":"text"},{"name":"status","type":"text"},{"name":"findings","type":"integer"}]')
) AS v(id, name, descr, ds, sql_text, result_schema)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -- reports ------------------------------------------------------------------

INSERT INTO bi_report (id, org_id, name, description, status, module_scope, is_template,
                       template_category, created_by, updated_by, created_at, updated_at)
SELECT v.id::uuid, o.id, v.name, v.descr, v.status::bi_report_status, v.scope, v.tpl,
       v.tpl_cat, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456',
       'e1f2a3b4-c5d6-7890-4567-bcdef0123456', v.created::timestamptz, v.updated::timestamptz
FROM (VALUES
  ('e4400000-0000-4000-8000-000000000301', 'Quartalsbericht Risiko und Kontrollen',
   'Risikolage nach Kategorie und Stand der Kontrollen fuer die Geschaeftsfuehrung.',
   'published', 'all', false, NULL,
   '2026-09-02 09:00:00+00', '2026-09-15 14:00:00+00'),
  ('e4400000-0000-4000-8000-000000000302', 'Vorlage Feststellungsuebersicht',
   'Vorlage fuer Pruefungsberichte: Feststellungen nach Schweregrad und Status.',
   'draft', 'audit', true, 'audit',
   '2026-09-03 10:00:00+00', '2026-09-03 10:00:00+00')
) AS v(id, name, descr, status, scope, tpl, tpl_cat, created, updated)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

INSERT INTO bi_report_widget (id, org_id, report_id, widget_type, title, data_source_type,
                              query_id, config_json, position_json, sort_order, created_at,
                              updated_at)
SELECT v.id::uuid, o.id, v.report::uuid, v.wtype::bi_widget_type, v.title,
       v.dstype::bi_data_source_type, v.query::uuid, v.config::jsonb, v.pos::jsonb, v.ord,
       timestamptz '2026-09-02 09:30:00+00', timestamptz '2026-09-02 09:30:00+00'
FROM (VALUES
  ('e4400000-0000-4000-8000-000000000401', 'e4400000-0000-4000-8000-000000000301',
   'text_block', 'Einordnung', 'erm', NULL,
   '{"text":"Stand zum Quartalsende. Nettorisiko nach Behandlung, Kontrollen ohne geloeschte Eintraege."}',
   '{"x":0,"y":0,"w":12,"h":1}', 0),
  ('e4400000-0000-4000-8000-000000000402', 'e4400000-0000-4000-8000-000000000301',
   'bar_chart', 'Risiken je Kategorie', 'erm', 'e4400000-0000-4000-8000-000000000201',
   '{"xField":"risk_category","yField":"risks"}',
   '{"x":0,"y":1,"w":8,"h":4}', 1),
  ('e4400000-0000-4000-8000-000000000403', 'e4400000-0000-4000-8000-000000000301',
   'table', 'Mittleres Nettorisiko', 'erm', 'e4400000-0000-4000-8000-000000000201',
   '{"columns":["risk_category","avg_residual"]}',
   '{"x":8,"y":1,"w":4,"h":4}', 2),
  ('e4400000-0000-4000-8000-000000000404', 'e4400000-0000-4000-8000-000000000301',
   'donut_chart', 'Kontrollen je Status', 'ics', 'e4400000-0000-4000-8000-000000000202',
   '{"labelField":"status","valueField":"controls"}',
   '{"x":0,"y":5,"w":6,"h":4}', 3),
  ('e4400000-0000-4000-8000-000000000405', 'e4400000-0000-4000-8000-000000000302',
   'table', 'Feststellungen', 'audit', 'e4400000-0000-4000-8000-000000000203',
   '{"columns":["severity","status","findings"]}',
   '{"x":0,"y":0,"w":12,"h":6}', 0)
) AS v(id, report, wtype, title, dstype, query, config, pos, ord)
JOIN organization o ON o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -- branding -----------------------------------------------------------------

INSERT INTO bi_brand_config (id, org_id, primary_color, secondary_color, font_family,
                             header_text, footer_text, confidentiality_label,
                             show_page_numbers, created_at, updated_at)
SELECT 'e4400000-0000-4000-8000-000000000501', o.id, '#1f4e79', '#6b8e23', 'Inter',
       'Governance, Risiko und Compliance', 'Erstellt mit ARCTOS',
       'Vertraulich - nur fuer den internen Gebrauch', true,
       timestamptz '2026-09-01 08:00:00+00', timestamptz '2026-09-01 08:00:00+00'
FROM organization o
WHERE o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT DO NOTHING;

-- -- schedule and its one run -------------------------------------------------

INSERT INTO bi_scheduled_report (id, org_id, report_id, name, frequency, output_format,
                                 recipient_emails, is_active, last_run_at, next_run_at,
                                 created_by, created_at, updated_at)
SELECT 'e4400000-0000-4000-8000-000000000601', o.id, 'e4400000-0000-4000-8000-000000000301',
       'Quartalsbericht an Geschaeftsfuehrung und CISO', 'quarterly', 'pdf',
       '["demo.risk@arctos.dev","demo.ciso@arctos.dev"]'::jsonb, true,
       timestamptz '2026-10-01 06:00:00+00', timestamptz '2027-01-01 06:00:00+00',
       'e1f2a3b4-c5d6-7890-4567-bcdef0123456',
       timestamptz '2026-09-15 14:30:00+00', timestamptz '2026-10-01 06:00:00+00'
FROM organization o
WHERE o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

INSERT INTO bi_report_execution (id, org_id, report_id, scheduled_report_id, status,
                                 output_format, created_at)
SELECT 'e4400000-0000-4000-8000-000000000701', o.id, 'e4400000-0000-4000-8000-000000000301',
       'e4400000-0000-4000-8000-000000000601', 'queued', 'pdf',
       timestamptz '2026-10-01 06:00:00+00'
FROM organization o
WHERE o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;

-- -- share link ---------------------------------------------------------------

INSERT INTO bi_shared_dashboard (id, org_id, report_id, share_token, access_level, expires_at,
                                 is_active, created_by, created_at)
SELECT 'e4400000-0000-4000-8000-000000000801', o.id, 'e4400000-0000-4000-8000-000000000301',
       encode(gen_random_bytes(48), 'hex'), 'view', timestamptz '2026-12-31 23:59:59+00', true,
       'e1f2a3b4-c5d6-7890-4567-bcdef0123456', timestamptz '2026-09-16 08:00:00+00'
FROM organization o
WHERE o.id = 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7'
ON CONFLICT (id) DO NOTHING;
