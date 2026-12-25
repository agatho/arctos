-- 0546_op367_import_job_raw_rows.sql
--
-- Migration: 0546_op367_import_job_raw_rows
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op367-placeholder-closeout
--
-- [OP-367] The bulk import keeps every parsed row of the upload.
--
-- POST /api/v1/import/upload parsed the whole file but stored only the first
-- five rows (raw_preview_rows, meant for the column-mapping preview).
-- Validation and execution then read those five rows as "the data", so an
-- upload of 1,000 risks imported five of them and reported success, while
-- total_rows said 1,000. raw_rows holds all parsed rows; the preview column
-- keeps its purpose. Jobs uploaded before this migration have no raw_rows;
-- the routes ask for a new upload when their preview is not the whole file.

ALTER TABLE import_job ADD COLUMN IF NOT EXISTS raw_rows jsonb;
