-- =============================================================================
-- ARCTOS demo data seed 56 -- BCMS exercise injects (OP-317, OP-397)
--
-- scripts/audit-demo-coverage.mjs measured this as read by the product and
-- written by no seed:
--
--   bc_exercise_inject_log   triggered injects with team response and scores
--
-- The completed ransomware tabletop exercise of seed 05 is tied to the
-- ransomware scenario template of migration 0501 (only while it names no
-- scenario yet), and its four injects are recorded as the exercise ran on
-- its actual date: triggered at the template offsets, answered with a team
-- response, observer notes and the four scores of logInjectResponseSchema.
--
-- Depends on: seed_demo_05_bcms (exercise), migration 0501 (template).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', true);

UPDATE bc_exercise
   SET scenario_id = 'b0e5c1a0-0397-4000-8000-000000000001'
 WHERE id = 'd0000000-0000-0000-0000-000000000860'
   AND scenario_id IS NULL
   AND EXISTS (SELECT 1 FROM bc_exercise_scenario
                WHERE id = 'b0e5c1a0-0397-4000-8000-000000000001');

INSERT INTO bc_exercise_inject_log
  (id, exercise_id, inject_index, triggered_at, team_response, observer_notes, scores, responded_at)
SELECT v.id::uuid, e.id, v.idx,
       (coalesce(e.actual_date, e.planned_date)::timestamp + time '09:00')
         AT TIME ZONE 'Europe/Berlin' + make_interval(mins => v.offset_min),
       v.response, v.notes, v.scores::jsonb,
       (coalesce(e.actual_date, e.planned_date)::timestamp + time '09:00')
         AT TIME ZONE 'Europe/Berlin' + make_interval(mins => v.offset_min + v.answer_min)
FROM bc_exercise e
CROSS JOIN (VALUES
  ('d0000000-0000-0000-0000-000000000861', 0, 0, 12,
   'Krisenstab nach 12 Minuten einberufen; betroffene Fileserver vom Netz getrennt.',
   'Eskalationsweg funktionierte; die Telefonliste des Krisenstabs war nicht aktuell.',
   '{"timeliness": 4, "completeness": 3, "communication": 3, "decision": 4}'),
  ('d0000000-0000-0000-0000-000000000862', 1, 45, 20,
   'Notfallplan Auftragsabwicklung aktiviert; Aufträge werden manuell erfasst.',
   'Die manuelle Erfassung war geübt; der Rückstau nach Wiederanlauf wurde nicht besprochen.',
   '{"timeliness": 4, "completeness": 4, "communication": 4, "decision": 4}'),
  ('d0000000-0000-0000-0000-000000000863', 2, 90, 35,
   'Sprachregelung mit der Kommunikation abgestimmt und freigegeben.',
   'Freigabe dauerte zu lange; es fehlte eine vorbereitete Vorlage.',
   '{"timeliness": 2, "completeness": 3, "communication": 3, "decision": 3}'),
  ('d0000000-0000-0000-0000-000000000864', 3, 150, 25,
   'DSB eingebunden; Meldung an die Aufsichtsbehörde binnen 72 Stunden vorbereitet, NIS2-Frühwarnung geprüft.',
   'Meldepflichten sicher erkannt; Zuständigkeit für die NIS2-Meldung war zunächst unklar.',
   '{"timeliness": 4, "completeness": 4, "communication": 4, "decision": 3}')
) AS v(id, idx, offset_min, answer_min, response, notes, scores)
WHERE e.id = 'd0000000-0000-0000-0000-000000000860'
  AND e.scenario_id = 'b0e5c1a0-0397-4000-8000-000000000001'
ON CONFLICT (id) DO NOTHING;
