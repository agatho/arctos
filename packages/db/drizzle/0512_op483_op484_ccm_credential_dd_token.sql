-- 0512_op483_op484_ccm_credential_dd_token.sql
--
-- Migration: 0512_op483_op484_ccm_credential_dd_token
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op483-op484-supplier-dd-ccm
--
-- [OP-483] A CCM connector's credential is now sealed on write
-- (sealSecret, AES-GCM envelope). The envelope of a 4000-character API
-- token does not fit the varchar(200) the column was created with.
--
-- [OP-484] The supplier portal resolves a link by the token's SHA-256 hash
-- only (OP-348, migration 0411); the plaintext stayed on dd_session and on
-- the legacy vendor_due_diligence record, whose GET handed it to every
-- member of the organisation. New invitations store the hash in both
-- dd_session columns and no token on the legacy record; this removes the
-- plaintext of the existing ones. Legacy records without a session keep
-- theirs: the old token-based submission (/api/v1/vendors/dd/submit) still
-- matches it.

ALTER TABLE ccm_connector
  ALTER COLUMN credential_ref TYPE text;

COMMENT ON COLUMN ccm_connector.credential_ref IS
  'OP-483: the credential sent in the configured header, sealed with '
  'sealSecret (SECRET_ENCRYPTION_KEY); never returned by the API.';

UPDATE dd_session
   SET access_token = access_token_hash
 WHERE access_token_hash IS NOT NULL
   AND access_token <> access_token_hash;

UPDATE vendor_due_diligence d
   SET access_token = NULL
  FROM dd_session s
 WHERE s.due_diligence_id = d.id
   AND d.access_token IS NOT NULL;
