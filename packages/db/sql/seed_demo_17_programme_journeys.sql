-- =============================================================================
-- ARCTOS demo data seed 17 -- phases, steps and subtasks for the demo
-- programme journeys (OP-317)
--
-- seed_demo_13_programmes.sql creates two journeys and nothing beneath them.
-- One of them reports 42.5 % progress -- of zero steps. The journey detail,
-- the step board, the audit pack, the budget roll-up and the approval routes
-- all read the child tables, and scripts/audit-demo-coverage.mjs measured
-- them as written by no seed:
--
--   programme_journey_step     read by 21 API routes
--   programme_journey_subtask  read by  9 API routes
--   programme_journey_phase    read by  8 API routes
--   programme_journey_event    read by the journey history
--
-- This file builds them the way the product does. It mirrors
-- apps/web/src/lib/programme/instantiate.ts: phases, steps and subtasks are
-- copied from the journey's own template (programme_template_*), phases are
-- laid end to end from the journey's start date using each template phase's
-- default duration, steps are laid end to end inside their phase, and a
-- subtask is due with its step. Copying from the template instead of
-- inventing rows means the demo shows exactly the structure a real journey
-- gets -- and stays right when the template changes.
--
-- What instantiate.ts does not do, because a fresh journey has no history:
-- progress. The states below are set to match the progress figure that
-- seed_demo_13 already shows for each journey:
--
--   ISO 27001 (42.5 %)  setup completed; plan active with 9 of 11 steps
--                       completed, one in progress, one in review
--                       -> 10 of 24 steps completed, 41.7 %
--   GDPR      (15 %)    setup completed; plan active with 1 of 2 steps
--                       completed, one in progress
--                       -> 2 of 14 steps completed, 14.3 %
--
-- Depends on: seed_demo_13_programmes.sql (the journeys) and the programme
-- templates (packages/db/src/seeds/run-programme-templates.ts, reference
-- data). Without either, every statement below selects nothing and the file
-- is a no-op rather than an error.
--
-- Idempotent: each insert is guarded by "nothing of this kind exists for this
-- journey yet", so a second run adds nothing and a journey somebody has
-- already worked on in the UI is never touched.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- The progress plan per journey. Owner: the CISO persona for the ISMS
-- journey, the DPO persona for the GDPR journey.
--
-- A plain temporary table, dropped explicitly at both ends. Not ON COMMIT
-- DROP: the deploy entrypoint applies seeds with psql in autocommit, where
-- that table would be gone before the next statement could read it, while
-- seed-demo.ts sends the whole file as one implicit transaction and reuses
-- its connection for the next file.
DROP TABLE IF EXISTS seed17_plan;
CREATE TEMP TABLE seed17_plan (
  journey_id        uuid PRIMARY KEY,
  completed_phases  int  NOT NULL,
  done_in_active    int  NOT NULL,
  with_review       boolean NOT NULL,
  owner_id          uuid NOT NULL
);

INSERT INTO seed17_plan VALUES
  ('7a000000-0000-0000-0000-000000000001', 1, 9, true,  '8c148f0a-f558-4a9f-8886-a3d7096da6cf'),
  ('7a000000-0000-0000-0000-000000000002', 1, 1, false, 'd0e1f2a3-b4c5-6789-3456-abcdef012345');

-- -----------------------------------------------------------------------------
-- Phases: end to end from the journey start, as instantiate.ts lays them out
-- -----------------------------------------------------------------------------
INSERT INTO programme_journey_phase
  (org_id, journey_id, template_phase_id, code, sequence, name, name_de, pdca_phase,
   status, progress_percent, planned_start_date, planned_end_date,
   actual_start_date, actual_end_date)
SELECT
  x.org_id, x.journey_id, x.template_phase_id, x.code, x.sequence, x.name, x.name_de, x.pdca_phase,
  CASE
    WHEN x.rank <= x.completed_phases     THEN 'completed'
    WHEN x.rank =  x.completed_phases + 1 THEN 'in_progress'
    ELSE 'pending'
  END,
  CASE
    WHEN x.rank <= x.completed_phases THEN 100
    ELSE 0     -- the active phase is recomputed from its steps below
  END,
  x.planned_start, x.planned_end,
  CASE WHEN x.rank <= x.completed_phases + 1 THEN x.planned_start END,
  CASE WHEN x.rank <= x.completed_phases     THEN x.planned_end END
FROM (
  SELECT
    j.org_id, j.id AS journey_id, tp.id AS template_phase_id, tp.code,
    tp.sequence, tp.name, tp.name_de, tp.pdca_phase, plan.completed_phases,
    row_number() OVER w AS rank,
    (j.started_at + ((sum(coalesce(tp.default_duration_days, 30)) OVER w)
                     - coalesce(tp.default_duration_days, 30)) * interval '1 day')::date AS planned_start,
    (j.started_at + (sum(coalesce(tp.default_duration_days, 30)) OVER w) * interval '1 day')::date AS planned_end
  FROM programme_journey j
  JOIN seed17_plan plan ON plan.journey_id = j.id
  JOIN programme_template_phase tp ON tp.template_id = j.template_id
  WHERE NOT EXISTS (SELECT 1 FROM programme_journey_phase e WHERE e.journey_id = j.id)
  WINDOW w AS (PARTITION BY j.id ORDER BY tp.sequence)
) x;

-- -----------------------------------------------------------------------------
-- Steps: end to end inside their phase; status from the progress plan
-- -----------------------------------------------------------------------------
INSERT INTO programme_journey_step
  (org_id, journey_id, phase_id, template_step_id, code, sequence, name,
   name_de, description, description_de, iso_clause, status, owner_id, due_date, started_at,
   completed_at, target_module_link, required_evidence_count, is_milestone,
   is_mandatory, updated_by)
SELECT
  y.org_id, y.journey_id, y.phase_id, y.template_step_id, y.code, y.sequence,
  y.name, y.name_de, y.description, y.description_de, y.iso_clause,
  y.status::programme_step_status,
  y.owner_id, y.due_date,
  CASE WHEN y.status IN ('completed', 'in_progress', 'review')
       THEN (y.due_date - coalesce(y.duration, 14))::timestamptz END,
  CASE WHEN y.status = 'completed' THEN y.due_date::timestamptz END,
  y.target_module_link, y.required_evidence_count, y.is_milestone,
  y.is_mandatory, y.owner_id
FROM (
  SELECT
    jp.org_id, jp.journey_id, jp.id AS phase_id, ts.id AS template_step_id,
    ts.code, ts.sequence, ts.name, ts.name_de, ts.description,
    ts.description_de, ts.iso_clause,
    plan.owner_id, ts.default_duration_days AS duration,
    coalesce(ts.target_module_link, '{}'::jsonb) AS target_module_link,
    coalesce(ts.required_evidence_count, 0) AS required_evidence_count,
    coalesce(ts.is_milestone, false) AS is_milestone,
    coalesce(ts.is_mandatory, true) AS is_mandatory,
    (jp.planned_start_date
       + (sum(coalesce(ts.default_duration_days, 14)) OVER w) * interval '1 day')::date AS due_date,
    CASE
      WHEN jp.status = 'completed' THEN 'completed'
      WHEN jp.status = 'in_progress' THEN
        CASE
          WHEN row_number() OVER w <= plan.done_in_active     THEN 'completed'
          WHEN row_number() OVER w =  plan.done_in_active + 1 THEN 'in_progress'
          WHEN row_number() OVER w =  plan.done_in_active + 2
               AND plan.with_review                           THEN 'review'
          ELSE 'pending'
        END
      ELSE 'pending'
    END AS status
  FROM programme_journey_phase jp
  JOIN seed17_plan plan ON plan.journey_id = jp.journey_id
  JOIN programme_template_step ts ON ts.phase_id = jp.template_phase_id
  WHERE NOT EXISTS (SELECT 1 FROM programme_journey_step e WHERE e.journey_id = jp.journey_id)
  WINDOW w AS (PARTITION BY jp.id ORDER BY ts.sequence)
) y;

-- The phase in progress gets its figure from the steps just written. The
-- allowed phase states are a database CHECK (pending, in_progress, completed,
-- blocked, skipped) that the Drizzle schema does not show.
UPDATE programme_journey_phase jp
SET progress_percent = round(100.0 * s.done / s.total, 2)
FROM (
  SELECT phase_id,
         count(*) FILTER (WHERE status = 'completed') AS done,
         count(*) AS total
  FROM programme_journey_step
  WHERE journey_id IN (SELECT journey_id FROM seed17_plan)
  GROUP BY phase_id
) s
WHERE jp.id = s.phase_id
  AND jp.status = 'in_progress'
  AND jp.progress_percent = 0;

-- -----------------------------------------------------------------------------
-- Subtasks: due with their step; a step in progress has its first one done
-- -----------------------------------------------------------------------------
INSERT INTO programme_journey_subtask
  (org_id, journey_step_id, template_subtask_id, sequence, title, title_de,
   description, description_de, status, owner_id, due_date, completed_at, is_mandatory, deliverable_type,
   updated_by)
SELECT
  z.org_id, z.step_id, z.template_subtask_id, z.sequence, z.title, z.title_de,
  z.description, z.description_de,
  z.status::programme_subtask_status, z.owner_id, z.due_date,
  CASE WHEN z.status = 'completed' THEN z.due_date::timestamptz END,
  z.is_mandatory, z.deliverable_type, z.owner_id
FROM (
  SELECT
    st.org_id, st.id AS step_id, tst.id AS template_subtask_id, tst.sequence,
    tst.title, tst.title_de, tst.description, tst.description_de,
    st.owner_id, st.due_date,
    coalesce(tst.is_mandatory, true) AS is_mandatory, tst.deliverable_type,
    CASE
      WHEN st.status IN ('completed', 'review') THEN 'completed'
      WHEN st.status = 'in_progress' THEN
        CASE WHEN row_number() OVER (PARTITION BY st.id ORDER BY tst.sequence) = 1
             THEN 'completed' ELSE 'in_progress' END
      ELSE 'pending'
    END AS status
  FROM programme_journey_step st
  JOIN programme_template_subtask tst ON tst.template_step_id = st.template_step_id
  WHERE st.journey_id IN (SELECT journey_id FROM seed17_plan)
    AND NOT EXISTS (
      SELECT 1 FROM programme_journey_subtask e
      JOIN programme_journey_step es ON es.id = e.journey_step_id
      WHERE es.journey_id = st.journey_id)
) z;

-- -----------------------------------------------------------------------------
-- History: the creation event instantiate.ts writes, plus one per completed
-- step, so the journey timeline is not a single line
-- -----------------------------------------------------------------------------
INSERT INTO programme_journey_event (org_id, journey_id, event_type, actor_id, payload, occurred_at)
SELECT j.org_id, j.id, 'journey.created', j.created_by,
       jsonb_build_object(
         'templateCode', j.template_code,
         'templateVersion', j.template_version,
         'phaseCount',   (SELECT count(*) FROM programme_journey_phase p WHERE p.journey_id = j.id),
         'stepCount',    (SELECT count(*) FROM programme_journey_step s WHERE s.journey_id = j.id),
         'subtaskCount', (SELECT count(*) FROM programme_journey_subtask t
                            JOIN programme_journey_step s ON s.id = t.journey_step_id
                           WHERE s.journey_id = j.id)),
       j.started_at::timestamptz
FROM programme_journey j
JOIN seed17_plan plan ON plan.journey_id = j.id
WHERE NOT EXISTS (
  SELECT 1 FROM programme_journey_event e
  WHERE e.journey_id = j.id AND e.event_type = 'journey.created');

INSERT INTO programme_journey_event (org_id, journey_id, step_id, event_type, actor_id, payload, occurred_at)
SELECT s.org_id, s.journey_id, s.id, 'step.completed', s.owner_id,
       jsonb_build_object('stepCode', s.code, 'stepName', s.name),
       s.completed_at
FROM programme_journey_step s
WHERE s.journey_id IN (SELECT journey_id FROM seed17_plan)
  AND s.status = 'completed'
  AND NOT EXISTS (
    SELECT 1 FROM programme_journey_event e
    WHERE e.step_id = s.id AND e.event_type = 'step.completed');

DROP TABLE IF EXISTS seed17_plan;
