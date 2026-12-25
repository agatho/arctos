-- 0503_op405_simulation_engine_fks.sql
--
-- Migration: 0503_op405_simulation_engine_fks
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feat/simulation
--
-- [OP-405] simulation_run.scenario_id and simulation_parameter.scenario_id
-- referenced simulation_scenario (the BPM process simulation), while the
-- Drizzle schema and every route treat them as scenarios of the simulation
-- engine (scenario_engine_scenario). A run or parameter for an engine
-- scenario therefore failed on the foreign key, and one for a process
-- scenario was accepted by the database but belonged to no engine scenario.
--
-- The constraints now point at scenario_engine_scenario. They are added
-- NOT VALID first (no rewrite, no long lock) and validated where the rows
-- allow it; rows that reference a process scenario cannot belong to an
-- engine scenario and are left to the operator (they keep the NOT VALID
-- constraint and a notice).

ALTER TABLE simulation_run
  DROP CONSTRAINT IF EXISTS simulation_run_scenario_id_fkey;
ALTER TABLE simulation_parameter
  DROP CONSTRAINT IF EXISTS simulation_parameter_scenario_id_fkey;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'simulation_run_engine_scenario_fkey') THEN
    ALTER TABLE simulation_run ADD CONSTRAINT simulation_run_engine_scenario_fkey
      FOREIGN KEY (scenario_id) REFERENCES scenario_engine_scenario(id) ON DELETE CASCADE NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'simulation_parameter_engine_scenario_fkey') THEN
    ALTER TABLE simulation_parameter ADD CONSTRAINT simulation_parameter_engine_scenario_fkey
      FOREIGN KEY (scenario_id) REFERENCES scenario_engine_scenario(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;

DO $$ BEGIN
  BEGIN
    ALTER TABLE simulation_run VALIDATE CONSTRAINT simulation_run_engine_scenario_fkey;
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'OP-405: simulation_run has rows of process scenarios; constraint left NOT VALID';
  END;
  BEGIN
    ALTER TABLE simulation_parameter VALIDATE CONSTRAINT simulation_parameter_engine_scenario_fkey;
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'OP-405: simulation_parameter has rows of process scenarios; constraint left NOT VALID';
  END;
END $$;
