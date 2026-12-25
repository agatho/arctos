-- 0497_op350_oversight_log_decisions.sql
--
-- Migration: 0497_op350_oversight_log_decisions
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: feature/op350-oversight-log-fields
--
-- [OP-350] The human oversight log keeps the four facts its create route
-- accepts.
--
-- createAiOversightLogSchema (packages/shared/src/schemas/ai-act.ts) accepts
-- aiDecision, humanDecision, overrideReason and affectedCount, and
-- POST /ai-act/oversight-logs passes them to the insert. The table had no
-- column for any of them, Drizzle drops keys without a column silently, and
-- the request answered 201 with all four gone. For an Art. 14 oversight
-- record these are the evidence: what the system decided, what the human
-- decided instead, why, and how many people the decision reached.
--
-- All four are nullable. Only a decision_override carries both decisions;
-- a monitoring check or a bias review has neither, and the schema keeps all
-- four optional for every log type. Existing rows stay as they are: what
-- was dropped on insert cannot be recovered.
--
-- affected_count gets the same lower bound as the Zod schema (int >= 0), so
-- a direct write cannot store what the API refuses.
--
-- ADD COLUMN without a default is a catalogue change only; the brief
-- ACCESS EXCLUSIVE lock does not rewrite the table.

ALTER TABLE ai_human_oversight_log
  ADD COLUMN IF NOT EXISTS ai_decision text,
  ADD COLUMN IF NOT EXISTS human_decision text,
  ADD COLUMN IF NOT EXISTS override_reason text,
  ADD COLUMN IF NOT EXISTS affected_count integer;

DO $check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'ai_human_oversight_log'::regclass
      AND conname = 'ai_hol_affected_count_nonneg'
  ) THEN
    ALTER TABLE ai_human_oversight_log
      ADD CONSTRAINT ai_hol_affected_count_nonneg
      CHECK (affected_count IS NULL OR affected_count >= 0);
  END IF;
END
$check$;
