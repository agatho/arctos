-- 0506_op470_admin_workflow_run_state.sql
--
-- Migration: 0506_op470_admin_workflow_run_state
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: feature/op470-admin-workflows
--
-- [OP-470] The admin pages for data quality and live data links read a run
-- state that the tables never stored.
--
-- Data quality: the rule table already exists as `data_validation_rule`
-- (0081, RLS since 0093/0105/0286, audit trigger since 0105). A second
-- `data_quality_rule` table would have duplicated it, so the rule table gets
-- the columns that record the outcome of the most recent evaluation instead:
-- when it ran, whether it ran, how many records it checked, how many broke
-- the rule, and a bounded sample of the offending record ids. The sample sits
-- on the rule row on purpose: writing one `data_validation_result` row per
-- violating record would put every evaluation into the audit hash chain once
-- per record (audit_data_validation_result, 0105), for data that is derived
-- and replaced on the next run.
--
-- The vocabulary of `rule_type` and `severity` is aligned with the one the
-- page and the API use (range | pattern | required | unique, and
-- low | medium | high | critical). No route ever wrote this table, so the
-- UPDATEs only normalise rows that a seed or a hand-written INSERT may have
-- left behind.
--
-- Data links: `data_link` gains the result of the most recent integrity check
-- (both records still exist, the fields are readable, mirrored values agree)
-- and an `updated_at`/`updated_by` pair, because a link can be switched off
-- and on again.

ALTER TABLE data_validation_rule
  ADD COLUMN IF NOT EXISTS last_run_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_run_status varchar(20),
  ADD COLUMN IF NOT EXISTS last_run_error text,
  ADD COLUMN IF NOT EXISTS last_checked_count integer,
  ADD COLUMN IF NOT EXISTS last_violation_count integer,
  ADD COLUMN IF NOT EXISTS last_violation_sample jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by uuid;

UPDATE data_validation_rule SET rule_type = 'pattern' WHERE rule_type = 'regex';
UPDATE data_validation_rule SET rule_type = 'unique' WHERE rule_type = 'uniqueness';
UPDATE data_validation_rule SET severity = 'low' WHERE severity = 'info';
UPDATE data_validation_rule SET severity = 'medium' WHERE severity = 'warning';
UPDATE data_validation_rule SET severity = 'high' WHERE severity = 'error';

ALTER TABLE data_validation_rule ALTER COLUMN severity SET DEFAULT 'medium';

COMMENT ON COLUMN data_validation_rule.last_run_status IS
  'OP-470: ok | error. error means the rule could not be evaluated '
  '(last_run_error says why), not that records violate it.';
COMMENT ON COLUMN data_validation_rule.last_violation_sample IS
  'OP-470: up to 50 ids of records that violated the rule in the most recent '
  'evaluation.';

CREATE INDEX IF NOT EXISTS idx_data_validation_rule_org_active
  ON data_validation_rule (org_id, is_active);

ALTER TABLE data_link
  ADD COLUMN IF NOT EXISTS last_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_check_status varchar(20),
  ADD COLUMN IF NOT EXISTS last_check_message text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by uuid;

UPDATE data_link SET link_type = 'aggregate' WHERE link_type IN ('aggregation', 'calculation');
UPDATE data_link SET link_type = 'mirror' WHERE link_type = 'copy';

COMMENT ON COLUMN data_link.last_check_status IS
  'OP-470: ok | error, the result of the most recent integrity check.';
