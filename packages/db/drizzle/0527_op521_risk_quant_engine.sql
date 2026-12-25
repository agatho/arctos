-- 0527_op521_risk_quant_engine.sql
--
-- Migration: 0527_op521_risk_quant_engine
-- Breaking: yes-breaking
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op521-risk-quant-engine
--
-- [OP-521] The risk quantification module stored inputs and computed little
-- from them:
--
-- 1. POST /var-calculations accepted `riskIds` and dropped them; the worker
--    always simulated every FAIR risk of the organisation. The selection is
--    now stored in `risk_var_calculation.risk_ids` (NULL: every FAIR risk).
--
-- 2. Sensitivity analyses were stored and never computed. The worker
--    (sensitivity-analysis-runner) now computes them, so they get the same
--    queue state as VaR calculations: `status` and `error`. Existing rows
--    start as pending; the runner computes them or, for parameters it does
--    not know, marks them failed with the reason.
--
-- 3. `rq_methodology` offered `qualitative` and `hybrid`, which nothing can
--    compute: a VaR is an amount, and the platform has no mapping from
--    1-5 scores to frequencies and amounts. Every calculation so far was a
--    Monte Carlo simulation whatever its label said, so the finished ones
--    are relabelled `monte_carlo`, queued ones with a removed label become
--    `monte_carlo` (what they would have got), and the type keeps only the
--    two methods the engine implements. Breaking for API clients that sent
--    the removed values; they now get a validation error.

ALTER TABLE risk_var_calculation ADD COLUMN IF NOT EXISTS risk_ids uuid[];

ALTER TABLE risk_sensitivity_analysis
  ADD COLUMN IF NOT EXISTS status rq_calculation_status NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS error text;

CREATE INDEX IF NOT EXISTS rsa_status_idx
  ON risk_sensitivity_analysis (org_id, status);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
     WHERE t.typname = 'rq_methodology' AND e.enumlabel = 'qualitative'
  ) THEN
    UPDATE risk_var_calculation
       SET methodology = 'monte_carlo'
     WHERE methodology::text IN ('qualitative', 'hybrid')
        OR status IN ('completed', 'failed', 'running');
    UPDATE risk_quantification_config
       SET methodology = 'monte_carlo'
     WHERE methodology::text IN ('qualitative', 'hybrid');

    ALTER TABLE risk_quantification_config ALTER COLUMN methodology DROP DEFAULT;
    ALTER TYPE rq_methodology RENAME TO rq_methodology_op521_old;
    CREATE TYPE rq_methodology AS ENUM ('monte_carlo', 'fair');
    ALTER TABLE risk_quantification_config
      ALTER COLUMN methodology TYPE rq_methodology
      USING methodology::text::rq_methodology;
    ALTER TABLE risk_var_calculation
      ALTER COLUMN methodology TYPE rq_methodology
      USING methodology::text::rq_methodology;
    DROP TYPE rq_methodology_op521_old;
  END IF;
END $$;

ALTER TABLE risk_quantification_config
  ALTER COLUMN methodology SET DEFAULT 'monte_carlo';
