-- =============================================================================
-- ARCTOS demo data seed 22 -- custom dashboards (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   custom_dashboard         read by 11 API routes
--   custom_dashboard_widget  read by  6
--
-- The widget catalogue (widget_definition, 20 widgets) is shipped by
-- migration 0030; nothing had ever been placed on a dashboard. Three
-- dashboards, one per visibility the API knows (personal, team, org):
--
--   Management-Uebersicht  org-wide default
--   ISMS-Cockpit           team view for the security lead
--   Meine Aufgaben         a personal favourite of the risk manager
--
-- The first version used only five widgets: the other fifteen named a data
-- source for which no route existed (OP-346). Those routes exist now, so the
-- dashboards use the catalogue as it was meant to be used. Widgets that read
-- derived tables (CES, posture, assurance) fill after the nightly worker
-- job's first run on a freshly seeded instance.
--
-- Widget definitions are referenced by key: migration 0030 gives them random
-- ids. Each widget takes its definition's own default_config, so its data
-- source is one the catalogue already vouches for. Positions stay inside each
-- definition's min/max size on the 12-column grid and do not overlap.
--
-- layout_json repeats the positions keyed by widget id (layoutItemSchema:
-- i, x, y, w, h). It is derived from the widget rows below rather than typed
-- twice, so the two cannot disagree.
--
-- Depends on: seed_demo_00 (tenant, personas), migration 0030 (widgets).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING; layout only filled while
-- empty.
-- Deterministic ids: e2200000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

INSERT INTO custom_dashboard
  (id, org_id, user_id, name, description, visibility, layout_json, is_default,
   is_favorite, created_by)
VALUES
  ('e2200000-0000-4000-8000-000000000001', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'Management-Uebersicht',
   'Gesamtbild fuer Geschaeftsfuehrung und Managementbewertung.',
   'org', '[]'::jsonb, true, false, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('e2200000-0000-4000-8000-000000000002', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 'ISMS-Cockpit',
   'Sicherheitslage, Vorfaelle und Kontrollwirksamkeit fuer das ISMS-Team.',
   'team', '[]'::jsonb, false, false, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'),
  ('e2200000-0000-4000-8000-000000000003', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7',
   'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 'Meine Aufgaben',
   'Ueberfaellige Aufgaben, Risikoappetit und auslaufende Vertraege.',
   'personal', '[]'::jsonb, false, true, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456')
ON CONFLICT (id) DO NOTHING;

INSERT INTO custom_dashboard_widget
  (id, dashboard_id, widget_definition_id, position_json, config_json, sort_order)
SELECT v.id::uuid, v.dash::uuid, wd.id,
       jsonb_build_object('x', v.x, 'y', v.y, 'w', v.w, 'h', v.h),
       wd.default_config, v.ord
FROM (VALUES
  -- Management-Uebersicht
  ('e2200000-0000-4000-8000-000000000101', 'e2200000-0000-4000-8000-000000000001', 'kpi_risk_count',              0, 0, 3, 2, 1),
  ('e2200000-0000-4000-8000-000000000102', 'e2200000-0000-4000-8000-000000000001', 'kpi_open_findings',           3, 0, 3, 2, 2),
  ('e2200000-0000-4000-8000-000000000103', 'e2200000-0000-4000-8000-000000000001', 'kpi_avg_ces',                 6, 0, 3, 2, 3),
  ('e2200000-0000-4000-8000-000000000104', 'e2200000-0000-4000-8000-000000000001', 'special_posture_gauge',       9, 0, 3, 3, 4),
  ('e2200000-0000-4000-8000-000000000105', 'e2200000-0000-4000-8000-000000000001', 'special_risk_heatmap',        0, 2, 6, 4, 5),
  ('e2200000-0000-4000-8000-000000000106', 'e2200000-0000-4000-8000-000000000001', 'table_top_risks',             6, 3, 6, 4, 6),
  ('e2200000-0000-4000-8000-000000000107', 'e2200000-0000-4000-8000-000000000001', 'chart_kri_trend',             0, 6, 6, 3, 7),
  ('e2200000-0000-4000-8000-000000000108', 'e2200000-0000-4000-8000-000000000001', 'special_compliance_calendar', 6, 7, 6, 3, 8),
  -- ISMS-Cockpit
  ('e2200000-0000-4000-8000-000000000201', 'e2200000-0000-4000-8000-000000000002', 'special_posture_gauge',       0, 0, 4, 3, 1),
  ('e2200000-0000-4000-8000-000000000202', 'e2200000-0000-4000-8000-000000000002', 'chart_incident_monthly',      4, 0, 8, 3, 2),
  ('e2200000-0000-4000-8000-000000000203', 'e2200000-0000-4000-8000-000000000002', 'chart_ces_trend',             0, 3, 6, 3, 3),
  ('e2200000-0000-4000-8000-000000000204', 'e2200000-0000-4000-8000-000000000002', 'chart_finding_aging',         6, 3, 6, 3, 4),
  ('e2200000-0000-4000-8000-000000000205', 'e2200000-0000-4000-8000-000000000002', 'table_recent_findings',       0, 6, 12, 4, 5),
  -- Meine Aufgaben
  ('e2200000-0000-4000-8000-000000000301', 'e2200000-0000-4000-8000-000000000003', 'table_overdue_tasks',         0, 0, 8, 4, 1),
  ('e2200000-0000-4000-8000-000000000302', 'e2200000-0000-4000-8000-000000000003', 'kpi_risk_count',              8, 0, 4, 2, 2),
  ('e2200000-0000-4000-8000-000000000303', 'e2200000-0000-4000-8000-000000000003', 'special_appetite_bars',       8, 2, 4, 3, 3),
  ('e2200000-0000-4000-8000-000000000304', 'e2200000-0000-4000-8000-000000000003', 'table_expiring_contracts',    0, 4, 8, 4, 4)
) AS v(id, dash, key, x, y, w, h, ord)
JOIN widget_definition wd ON wd.key = v.key
ON CONFLICT (id) DO NOTHING;

-- layout_json from the widget rows, in sort order
UPDATE custom_dashboard d
SET layout_json = l.items
FROM (
  SELECT w.dashboard_id,
         jsonb_agg(jsonb_build_object(
           'i', w.id,
           'x', (w.position_json->>'x')::int, 'y', (w.position_json->>'y')::int,
           'w', (w.position_json->>'w')::int, 'h', (w.position_json->>'h')::int)
           ORDER BY w.sort_order) AS items
  FROM custom_dashboard_widget w
  WHERE w.dashboard_id IN ('e2200000-0000-4000-8000-000000000001',
                           'e2200000-0000-4000-8000-000000000002',
                           'e2200000-0000-4000-8000-000000000003')
  GROUP BY w.dashboard_id
) l
WHERE d.id = l.dashboard_id
  AND d.layout_json = '[]'::jsonb;
