-- 0499_op356_materiality_threshold_key.sql
--
-- Migration: 0499_op356_materiality_threshold_key
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: fix/op356-materiality-paths
--
-- [OP-356] The materiality trigger reads the threshold the API writes.
--
-- compute_materiality_score() (0057) took each threshold from
-- threshold->>'score_threshold'. POST /esg/materiality stores
-- {"scoreThreshold": 50}, so the trigger never found the value and always
-- used its fallback 50: a changed threshold had no effect on is_material.
--
-- The function now reads the key the application writes, scoreThreshold,
-- and still accepts score_threshold for any row written in that shape by
-- hand. The fallback stays 50. Existing materiality_iro rows are left as
-- they are; the next update of a row recomputes it (no route writes the
-- table yet, see OP-356).

CREATE OR REPLACE FUNCTION compute_materiality_score() RETURNS TRIGGER AS $$
DECLARE
  assessment_rec RECORD;
  fin_threshold INTEGER;
  imp_threshold INTEGER;
BEGIN
  SELECT financial_threshold, impact_threshold INTO assessment_rec
  FROM materiality_assessment WHERE id = NEW.assessment_id;

  fin_threshold := COALESCE(
    (assessment_rec.financial_threshold->>'scoreThreshold')::int,
    (assessment_rec.financial_threshold->>'score_threshold')::int,
    50);
  imp_threshold := COALESCE(
    (assessment_rec.impact_threshold->>'scoreThreshold')::int,
    (assessment_rec.impact_threshold->>'score_threshold')::int,
    50);

  NEW.is_material := (COALESCE(NEW.financial_materiality_score, 0) >= fin_threshold)
                   OR (COALESCE(NEW.impact_materiality_score, 0) >= imp_threshold);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
