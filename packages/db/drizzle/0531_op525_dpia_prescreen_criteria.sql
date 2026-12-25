-- 0531_op525_dpia_prescreen_criteria.sql
--
-- Migration: 0531_op525_dpia_prescreen_criteria
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op525-reference-catalogs
--
-- [OP-525] The first step of the DPIA wizard checks the screening criteria
-- of Art. 35(3) GDPR and the EDPB guidelines (catalog arctos_dpia_criteria)
-- and concludes from two or more matches that a DPIA is required. The
-- selection lived only in the browser and was lost on every reload, so the
-- reasoning for carrying out (or not carrying out) the DPIA was never
-- recorded. It is now stored on the DPIA as the list of matched criterion
-- codes. Existing DPIAs start with an empty list.

ALTER TABLE dpia
  ADD COLUMN IF NOT EXISTS prescreen_criteria text[] NOT NULL DEFAULT '{}'::text[];
