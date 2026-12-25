-- =============================================================================
-- ARCTOS demo data seed 53 -- value stream maps (OP-317, OP-386)
--
-- scripts/audit-demo-coverage.mjs measured this as read by the product and
-- written by no seed:
--
--   value_stream_map   value stream maps of a process
--
-- Rows as POST /api/v1/bpm/vsm writes them:
--
--   * Current and future state of the demo order fulfilment process
--     ("Auftragsabwicklung Logistik", seed_demo_data), five steps each, with
--     processing and waiting time in minutes and a lean waste type on the
--     waiting time.
--   * Lead time, value-add time and value-add ratio, and the waste analysis,
--     are computed here from the steps with the formulas of computeVsmMetrics
--     and computeWasteAnalysis (@grc/shared): lead = sum(cycle + wait),
--     value-add = sum(cycle), ratio = value-add / lead in percent (two
--     decimals); each tagged step's waiting time is split over its tags.
--
-- Depends on: seed_demo_data (processes), seed_demo_00 (personas).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- Deterministic ids: e5300000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', true);
SELECT set_config('app.current_user_email', 'demo.contracts@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Michael Hoffmann', true);

INSERT INTO value_stream_map (id, org_id, process_id, map_type, title, diagram_data,
                              total_lead_time_minutes, total_value_add_minutes,
                              value_add_ratio, waste_analysis, created_by, created_at)
SELECT v.id::uuid, p.org_id, p.id, v.map_type, v.title, v.diagram::jsonb,
       m.lead, m.va, round(CASE WHEN m.lead > 0 THEN m.va / m.lead * 100 ELSE 0 END, 2),
       COALESCE(w.analysis, '[]'::jsonb),
       'f6a7b8c9-d0e1-2345-f012-6789abcdef01', v.created::timestamptz
FROM (VALUES
  ('e5300000-0000-4000-8000-000000000101', 'current_state',
   'Auftragsabwicklung Ist-Zustand 2026',
   '{"steps": [
      {"id": "s1", "name": "Auftragseingang pruefen", "cycleTimeMinutes": 15, "waitTimeMinutes": 240, "wasteTags": ["waiting"]},
      {"id": "s2", "name": "Kommissionierung", "cycleTimeMinutes": 45, "waitTimeMinutes": 480, "wasteTags": ["inventory"]},
      {"id": "s3", "name": "Verpackung", "cycleTimeMinutes": 20, "waitTimeMinutes": 60, "wasteTags": ["motion"]},
      {"id": "s4", "name": "Versandpapiere erstellen", "cycleTimeMinutes": 10, "waitTimeMinutes": 120, "wasteTags": ["extra_processing", "waiting"]},
      {"id": "s5", "name": "Verladung", "cycleTimeMinutes": 30, "waitTimeMinutes": 0}
    ]}',
   '2026-09-08 10:00:00+00'),
  ('e5300000-0000-4000-8000-000000000102', 'future_state',
   'Auftragsabwicklung Soll-Zustand nach Lagerumbau',
   '{"steps": [
      {"id": "s1", "name": "Auftragseingang automatisch pruefen", "cycleTimeMinutes": 5, "waitTimeMinutes": 30, "wasteTags": ["waiting"]},
      {"id": "s2", "name": "Kommissionierung nach Wegeoptimierung", "cycleTimeMinutes": 35, "waitTimeMinutes": 120, "wasteTags": ["inventory"]},
      {"id": "s3", "name": "Verpackung am Kommissionierplatz", "cycleTimeMinutes": 15, "waitTimeMinutes": 30, "wasteTags": ["motion"]},
      {"id": "s4", "name": "Versandpapiere aus dem ERP", "cycleTimeMinutes": 2, "waitTimeMinutes": 0},
      {"id": "s5", "name": "Verladung", "cycleTimeMinutes": 30, "waitTimeMinutes": 0}
    ]}',
   '2026-09-22 10:00:00+00')
) AS v(id, map_type, title, diagram, created)
JOIN process p ON p.id = 'd0000000-0000-0000-0000-000000001403'
CROSS JOIN LATERAL (
  SELECT sum((s->>'cycleTimeMinutes')::numeric + (s->>'waitTimeMinutes')::numeric) AS lead,
         sum((s->>'cycleTimeMinutes')::numeric) AS va
    FROM jsonb_array_elements(v.diagram::jsonb -> 'steps') s
) m
LEFT JOIN LATERAL (
  SELECT jsonb_agg(jsonb_build_object(
           'wasteType', t.tag,
           'timeMinutes', round(t.minutes, 2),
           'percentage', round(t.minutes / NULLIF(t.total, 0) * 100, 2))
         ORDER BY t.first_seen) AS analysis
    FROM (
     SELECT g.*, sum(g.minutes) OVER () AS total
       FROM (
      SELECT tag.value AS tag,
             sum((s.value->>'waitTimeMinutes')::numeric
                 / jsonb_array_length(s.value->'wasteTags')) AS minutes,
             min(s.ordinality * 100 + tag.ordinality) AS first_seen
        FROM jsonb_array_elements(v.diagram::jsonb -> 'steps') WITH ORDINALITY s
        CROSS JOIN LATERAL jsonb_array_elements_text(s.value->'wasteTags') WITH ORDINALITY tag
       WHERE jsonb_typeof(s.value->'wasteTags') = 'array'
       GROUP BY tag.value
       ) g
    ) t
) w ON true
ON CONFLICT (id) DO NOTHING;
