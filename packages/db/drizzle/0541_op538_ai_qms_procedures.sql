-- 0541_op538_ai_qms_procedures.sql
--
-- Migration: 0541_op538_ai_qms_procedures
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op536-esg-materiality-emission-factors
--
-- [OP-538] Two quality management procedures of a high-risk AI provider.
--
-- The QMS form (/ai-act/qms) and POST /api/v1/ai-act/qms record ten
-- procedures, among them the conformity assessment procedure (Art. 43,
-- Art. 17(1)(b)) and post-market monitoring (Art. 72, Art. 17(1)(h)).
-- ai_provider_qms (0085) has columns for neither, so the INSERT failed with
-- 42703 and no QMS record could be created. Both become boolean columns
-- like the other procedures; existing rows get false.
--
-- The table keeps its RLS policies and its audit trigger (0085, 0105).

ALTER TABLE ai_provider_qms
  ADD COLUMN IF NOT EXISTS conformity_procedure BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE ai_provider_qms
  ADD COLUMN IF NOT EXISTS post_market_procedure BOOLEAN NOT NULL DEFAULT false;
