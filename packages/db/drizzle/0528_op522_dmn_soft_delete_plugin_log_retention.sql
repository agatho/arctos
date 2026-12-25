-- 0528_op522_dmn_soft_delete_plugin_log_retention.sql
--
-- Migration: 0528_op522_dmn_soft_delete_plugin_log_retention
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op522-small-gaps
--
-- [OP-522] Two small gaps.
--
-- 1. DMN decisions could not be deleted (GET and PUT only). They are deleted
--    softly now: DELETE /api/v1/dmn/:id sets deleted_at and deleted_by, and
--    every read excludes deleted rows.
--
-- 2. Uninstalling a plugin failed as soon as the installation had execution
--    log rows: plugin_execution_log.installation_id referenced
--    plugin_installation without ON DELETE (0142), so the DELETE violated the
--    foreign key. The log is an audit trail and outlives the installation:
--    installation_id becomes nullable with ON DELETE SET NULL, and the rows
--    carry plugin_id (backfilled here) so they stay attributable to the
--    plugin and, through org_id, to the organisation. The rows are removed
--    only by the nightly retention cron (plugin-execution-log-retention),
--    after the organisation's retention period.

ALTER TABLE dmn_decision
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES "user"(id);

CREATE INDEX IF NOT EXISTS dmn_decision_org_live_idx
  ON dmn_decision (org_id)
  WHERE deleted_at IS NULL;

ALTER TABLE plugin_execution_log
  ADD COLUMN IF NOT EXISTS plugin_id uuid REFERENCES plugin(id);

UPDATE plugin_execution_log l
   SET plugin_id = i.plugin_id
  FROM plugin_installation i
 WHERE i.id = l.installation_id
   AND l.plugin_id IS NULL;

ALTER TABLE plugin_execution_log
  ALTER COLUMN installation_id DROP NOT NULL;

-- The constraint of 0142 is unnamed; drop whichever foreign key sits on
-- installation_id and recreate it with ON DELETE SET NULL.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_attribute att
        ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
     WHERE con.conrelid = 'public.plugin_execution_log'::regclass
       AND con.contype = 'f'
       AND att.attname = 'installation_id'
  LOOP
    EXECUTE format(
      'ALTER TABLE plugin_execution_log DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE plugin_execution_log
  ADD CONSTRAINT plugin_execution_log_installation_id_fkey
  FOREIGN KEY (installation_id) REFERENCES plugin_installation(id)
  ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS plugin_exec_plugin_idx
  ON plugin_execution_log (plugin_id);
CREATE INDEX IF NOT EXISTS plugin_exec_org_created_idx
  ON plugin_execution_log (org_id, created_at);
