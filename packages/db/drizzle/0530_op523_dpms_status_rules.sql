-- 0530_op523_dpms_status_rules.sql
--
-- Migration: 0530_op523_dpms_status_rules
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op523-auditor-dpms-rules
--
-- [OP-523] Data protection status rules.
--
-- 1. Data breach: a breach may be closed straight from the assessment when
--    it turns out not to be notifiable, but only with a written reason
--    (Art. 33(5) GDPR: the controller documents every breach, including the
--    reasoning). The reason is kept on the breach.
--
-- 2. DSR: a rejected request carries the reason and the time the data
--    subject was informed of it and of the right to complain to a
--    supervisory authority (Art. 12(4) GDPR).
--
-- 3. DPIA: the only way out of `in_progress` is the DPO's review. The status
--    `completed` was a detour that let an assessment end without that review;
--    nothing reaches it any more. Every DPIA still in `completed` is moved to
--    `pending_dpo_review`, where the DPO approves or rejects it. The enum
--    value stays (dropping a value from a Postgres enum means recreating the
--    type under every column, view and function that uses it).

ALTER TABLE data_breach ADD COLUMN IF NOT EXISTS closure_reason text;

ALTER TABLE dsr ADD COLUMN IF NOT EXISTS rejection_reason text;
ALTER TABLE dsr ADD COLUMN IF NOT EXISTS rejection_notified_at timestamptz;

UPDATE dpia
   SET status = 'pending_dpo_review',
       updated_at = now()
 WHERE status = 'completed';
