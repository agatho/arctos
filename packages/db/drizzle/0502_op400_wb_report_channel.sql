-- 0502_op400_wb_report_channel.sql
--
-- Migration: 0502_op400_wb_report_channel
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feat/wb-ombudsperson
--
-- [OP-400] The intake channel of a whistleblowing report. The reporting
-- office records reports received by telephone, post or in person
-- (HinSchG section 16) through the same encrypted intake as the web form;
-- the channel tells them apart. Existing rows came in through the web form.

ALTER TABLE wb_report
  ADD COLUMN IF NOT EXISTS channel varchar(20) NOT NULL DEFAULT 'web_form';

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'wb_report_channel_check'
  ) THEN
    ALTER TABLE wb_report ADD CONSTRAINT wb_report_channel_check
      CHECK (channel IN ('web_form', 'telephone', 'postal', 'walk_in', 'ombudsperson'));
  END IF;
END $$;
