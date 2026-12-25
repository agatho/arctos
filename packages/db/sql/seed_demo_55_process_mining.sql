-- =============================================================================
-- ARCTOS demo data seed 55 -- process mining event log (OP-317, OP-388)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   process_event_log   imported event logs
--   process_event       their events
--
-- Rows as POST /api/v1/bpm/mining writes them: one completed import for the
-- demo order fulfilment process ("Auftragsabwicklung Logistik") with 40
-- order cases from September 2026. Every case runs order received, picked,
-- packed, shipping papers, loaded; every seventh case is picked twice
-- (rework), and the waits vary by case, so the analysis shows two variants,
-- a spread of throughput times and the picking hand-over as the longest
-- wait. event_count, case_count, activity_count and the date range are
-- computed from the events, as the route computes them.
--
-- Depends on: seed_demo_data (processes), seed_demo_00 (personas).
-- Idempotent: fixed log id, event ids md5(log id || case || position),
-- ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', true);
SELECT set_config('app.current_user_email', 'demo.contracts@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Michael Hoffmann', true);

DROP TABLE IF EXISTS seed55_events;
CREATE TEMP TABLE seed55_events AS
WITH cases AS (
  SELECT c, timestamptz '2026-09-01 07:00:00+00' + (c - 1) * interval '17 hours' AS start_at
    FROM generate_series(1, 40) AS c
),
steps AS (
  -- position, activity, minutes after the previous event (varies by case)
  SELECT cs.c, cs.start_at, s.pos, s.activity,
         CASE s.pos
           WHEN 1 THEN 0
           WHEN 2 THEN 120 + (cs.c % 5) * 90          -- waiting for picking
           WHEN 3 THEN 60 + (cs.c % 3) * 30           -- rework pick
           WHEN 4 THEN 30 + (cs.c % 4) * 15
           WHEN 5 THEN 20 + (cs.c % 2) * 40
           ELSE 45 + (cs.c % 3) * 20
         END AS gap_minutes
    FROM cases cs
    CROSS JOIN (VALUES
      (1, 'Auftrag eingegangen'),
      (2, 'Kommissioniert'),
      (3, 'Kommissioniert'),
      (4, 'Verpackt'),
      (5, 'Versandpapiere erstellt'),
      (6, 'Verladen')
    ) AS s(pos, activity)
   WHERE s.pos <> 3 OR cs.c % 7 = 0
)
SELECT c, pos, activity,
       start_at + sum(gap_minutes) OVER (PARTITION BY c ORDER BY pos) * interval '1 minute' AS ts,
       CASE WHEN pos IN (2, 3) THEN 'Lager Team ' || (1 + c % 2) ELSE 'Versand' END AS resource
  FROM steps;

INSERT INTO process_event_log (id, org_id, process_id, import_name, format_source,
                               event_count, case_count, activity_count,
                               date_range_start, date_range_end, imported_by,
                               imported_at, status)
SELECT 'e5500000-0000-4000-8000-000000000101', p.org_id, p.id,
       'Auftraege September 2026 (ERP-Export)', 'csv',
       (SELECT count(*) FROM seed55_events),
       (SELECT count(DISTINCT c) FROM seed55_events),
       (SELECT count(DISTINCT activity) FROM seed55_events),
       (SELECT min(ts)::date FROM seed55_events),
       (SELECT max(ts)::date FROM seed55_events),
       'f6a7b8c9-d0e1-2345-f012-6789abcdef01', '2026-10-02 09:00:00+00', 'completed'
  FROM process p
 WHERE p.id = 'd0000000-0000-0000-0000-000000001403'
ON CONFLICT (id) DO NOTHING;

INSERT INTO process_event (id, event_log_id, org_id, case_id, activity, timestamp, resource)
SELECT md5('e5500000-0000-4000-8000-000000000101' || e.c || '-' || e.pos)::uuid,
       l.id, l.org_id, 'A-2026-' || lpad(e.c::text, 4, '0'), e.activity, e.ts, e.resource
  FROM seed55_events e
  JOIN process_event_log l ON l.id = 'e5500000-0000-4000-8000-000000000101'
ON CONFLICT (id) DO NOTHING;

DROP TABLE seed55_events;
