-- 0511_op475_dd_session_acceptance.sql
--
-- Migration: 0511_op475_dd_session_acceptance
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: feature/op475-tprm-dd-api
--
-- [OP-475] The due-diligence results page offers "Accept assessment", but a
-- submitted session had nowhere to record that review decision: the
-- `dd_session_status` enum ends at 'submitted', and the portal treats every
-- status other than 'submitted', 'revoked' and 'expired' as an open session.
-- Adding an enum value would therefore have reopened the questionnaire for
-- the supplier. The decision is recorded in its own columns instead, and the
-- status stays 'submitted'.
--
-- Second gap in the same feature: supplier evidence was never stored (the
-- upload route persisted metadata only). Files are now written through the
-- FileStorage abstraction, and `dd_evidence.sha256` records the hash of the
-- bytes that were stored, so the reviewer's download can prove it is the
-- file the supplier sent.

ALTER TABLE dd_session
  ADD COLUMN IF NOT EXISTS accepted_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS accepted_by uuid REFERENCES "user"(id),
  ADD COLUMN IF NOT EXISTS acceptance_comment text;

COMMENT ON COLUMN dd_session.accepted_at IS
  'OP-475: when the reviewer accepted the submitted questionnaire; NULL while '
  'the review is open.';
COMMENT ON COLUMN dd_session.accepted_by IS
  'OP-475: the user who accepted the submitted questionnaire.';
COMMENT ON COLUMN dd_session.acceptance_comment IS
  'OP-475: optional note recorded with the acceptance.';

-- Only a submitted questionnaire can be accepted.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'dd_session_accepted_requires_submission'
  ) THEN
    ALTER TABLE dd_session
      ADD CONSTRAINT dd_session_accepted_requires_submission
      CHECK (accepted_at IS NULL OR submitted_at IS NOT NULL);
  END IF;
END $$;

ALTER TABLE dd_evidence
  ADD COLUMN IF NOT EXISTS sha256 varchar(64);

COMMENT ON COLUMN dd_evidence.sha256 IS
  'OP-475: SHA-256 of the stored file; NULL for rows written before the '
  'upload stored files (metadata only, no object behind them).';
