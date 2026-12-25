-- 0524_op511_programme_name_unique_active.sql
--
-- Migration: 0524_op511_programme_name_unique_active
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op511-programme-lifecycle
--
-- [OP-511] Programmes are deleted softly (deleted_at). The unique index on
-- (org_id, name) still counted the deleted ones, so the name of a deleted
-- programme could never be used again, and creating one answered 500 because
-- the route did not recognise the wrapped unique violation. The name must be
-- unique among the programmes that exist.

DROP INDEX IF EXISTS programme_journey_org_name_idx;

CREATE UNIQUE INDEX IF NOT EXISTS programme_journey_org_name_idx
  ON programme_journey (org_id, name)
  WHERE deleted_at IS NULL;
