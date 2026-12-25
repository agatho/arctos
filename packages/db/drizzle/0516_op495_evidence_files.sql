-- 0516_op495_evidence_files.sql
--
-- Migration: 0516_op495_evidence_files
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op495-ics-evidence-files
--
-- [OP-495] ICS evidence stored metadata only: `POST /api/v1/evidence` took a
-- free-text `file_path` and no byte was ever written, so nothing could be
-- downloaded. Evidence now comes in two kinds:
--
--   file      — an uploaded file, written through the FileStorage
--               abstraction under the org's key prefix ({orgId}/evidence/…).
--               `storage_key` names the object, `sha256` the hash of the
--               stored bytes, `scan_status` the malware-scan outcome.
--               `file_path` stays NULL.
--   reference — a pointer to evidence kept elsewhere (a URL, a ticket, a
--               path in another system). `file_path` holds that reference;
--               there is no object and no download.
--
-- Every row written before this migration has a free-text `file_path` and no
-- object behind it, so it becomes a `reference` (the column default) and is
-- shown as "reference only" instead of offering a download that cannot work.
--
-- The table keeps its RLS policies (0011) and audit trigger (0357); the new
-- columns are covered by both.

ALTER TABLE evidence
  ADD COLUMN IF NOT EXISTS kind varchar(20) NOT NULL DEFAULT 'reference',
  ADD COLUMN IF NOT EXISTS storage_key varchar(1000),
  ADD COLUMN IF NOT EXISTS sha256 varchar(64),
  ADD COLUMN IF NOT EXISTS scan_status varchar(20);

ALTER TABLE evidence ALTER COLUMN file_path DROP NOT NULL;

COMMENT ON COLUMN evidence.kind IS
  'OP-495: file (uploaded, stored under storage_key) or reference (file_path '
  'points to evidence kept elsewhere; nothing to download).';
COMMENT ON COLUMN evidence.storage_key IS
  'OP-495: FileStorage key of the uploaded file ({orgId}/evidence/...); NULL '
  'for references.';
COMMENT ON COLUMN evidence.sha256 IS
  'OP-495: SHA-256 of the stored bytes, re-checked on every download.';
COMMENT ON COLUMN evidence.scan_status IS
  'OP-495: malware scan outcome at upload (clean, skipped, error).';
COMMENT ON COLUMN evidence.file_path IS
  'Reference to evidence kept elsewhere (URL or location) for kind '
  'reference; NULL for uploaded files.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'evidence_kind_check'
  ) THEN
    ALTER TABLE evidence
      ADD CONSTRAINT evidence_kind_check
      CHECK (kind IN ('file', 'reference'));
  END IF;
  -- A file has an object and a hash; a reference has a target. (Only kind
  -- "file" is ever downloaded, so a reference is not additionally required
  -- to have no storage key.)
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'evidence_kind_payload_check'
  ) THEN
    ALTER TABLE evidence
      ADD CONSTRAINT evidence_kind_payload_check
      CHECK (
        (kind = 'file' AND storage_key IS NOT NULL AND sha256 IS NOT NULL)
        OR (kind = 'reference' AND file_path IS NOT NULL)
      );
  END IF;
END $$;
