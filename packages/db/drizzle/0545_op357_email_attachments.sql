-- 0545_op357_email_attachments.sql
--
-- Migration: 0545_op357_email_attachments
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op357-bi-run-executor
--
-- [OP-357] Attachments in the mail outbox.
--
-- Scheduled BI reports go to their recipients by mail, and a recipient need
-- not have an account; the rendered file has to travel with the mail. The
-- outbox row keeps only references -- storage keys inside the row's
-- organisation, file name, content type, size -- never the bytes: rows are
-- kept for the ledger, and a report of several megabytes per recipient
-- would bloat it. The dispatcher (packages/mail/src/dispatch.ts) loads the
-- bytes right before the send; @grc/mail caps the total size per mail.
--
-- ADD COLUMN with a constant default is a catalogue-only change in
-- PostgreSQL 11+, no table rewrite.

ALTER TABLE email_delivery
  ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $op357$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'email_delivery_attachments_ck'
  ) THEN
    ALTER TABLE email_delivery
      ADD CONSTRAINT email_delivery_attachments_ck
      CHECK (jsonb_typeof(attachments) = 'array');
  END IF;
END
$op357$;

COMMENT ON COLUMN email_delivery.attachments IS
  'OP-357: files sent with the mail, as [{storageKey, filename, contentType, size}]; the bytes stay in the file storage.';
