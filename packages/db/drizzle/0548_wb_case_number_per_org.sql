-- 0548_wb_case_number_per_org.sql
--
-- Migration: 0548_wb_case_number_per_org
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/wb-case-number-per-org
--
-- wb_case.case_number was unique across ALL organisations (migration 0022,
-- wb_case_case_number_unique), while the intake numbers the cases of each
-- organisation on their own: WB-<year>-001, -002, ...
-- (apps/web/src/lib/whistleblowing-intake.ts). The first report of a second
-- organisation in a year therefore asked for a number the first organisation
-- already held, the insert failed, and the report was lost -- on the channel
-- HinSchG section 12 obliges the organisation to keep open.
--
-- No row has to change: numbers that were unique everywhere are unique per
-- organisation too, so the new index builds on any existing data.
--
-- Locking: the table holds one row per report, a few hundred at most. Both
-- statements take their lock for milliseconds; the index is built before the
-- old constraint goes, so uniqueness is enforced without a gap.

CREATE UNIQUE INDEX IF NOT EXISTS wc_org_case_number_uq
  ON wb_case (org_id, case_number);

ALTER TABLE wb_case
  DROP CONSTRAINT IF EXISTS wb_case_case_number_unique;
