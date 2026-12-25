-- 0540_op536_dedupe_global_emission_factors.sql
--
-- Migration: 0540_op536_dedupe_global_emission_factors
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op536-esg-materiality-emission-factors
--
-- [OP-536] One row per global emission factor.
--
-- seed_emission_factors_eu.sql inserted every factor with a fresh
-- gen_random_uuid() and `ON CONFLICT DO NOTHING`, which never fires; each run
-- of seed-all.ts, seed-demo.ts or the demo branch of the container
-- entrypoint added the whole library again. The file is idempotent now
-- (OP-536), but databases where it ran more than once hold duplicate global
-- factors, and activity data may point at any of the copies.
--
-- Per duplicate group the lowest id is kept as the canonical row, every
-- reference to the other copies is moved to it, then the copies are deleted.
-- emission_factor has no created_at column, so "oldest" cannot be measured;
-- the lowest id is deterministic, which keeps a second run a no-op.
--
--   * Group: org_id IS NULL and the same factor_source, activity_type,
--     fuel_type, unit, valid_year and country -- and the same co2e, co2, ch4
--     and n2o values and is_custom flag. Rows that share the key but carry a
--     different value are not copies; they stay, so no computed CO2e can
--     change through a repoint.
--   * Factors of an organisation (org_id set) are never touched.
--   * References: emission_activity_data.emission_factor_id (no foreign key
--     constraint, see 0057), plus every single-column foreign key that
--     references emission_factor(id), discovered from the catalog so a later
--     one is covered too.
--   * The compute_co2e trigger is disabled for the repoint only, so
--     computed_co2e_tonnes stays exactly as stored (the canonical factor has
--     the same value anyway). The audit trigger stays on: each repoint and
--     each deleted copy is recorded, in the organisation of the activity row.
--
-- Migrations run as grc, the superuser, which bypasses RLS; the context is
-- set per organisation for the repoint, as in 0496 and 0537.

DO $op536dedupe$
DECLARE
  o          RECORD;
  fk         RECORD;
  v_trigger  boolean;
  v_repoint  int := 0;
  v_rows     int;
  v_deleted  int;
BEGIN
  IF to_regclass('public.emission_factor') IS NULL THEN
    RETURN;
  END IF;

  DROP TABLE IF EXISTS op536_factor_map;
  CREATE TEMP TABLE op536_factor_map ON COMMIT DROP AS
  SELECT ef.id AS dup_id, g.keep_id
    FROM emission_factor ef
    JOIN (
      SELECT min(id::text)::uuid AS keep_id, factor_source, activity_type,
             fuel_type, unit, valid_year, country, co2e_factor, co2_factor,
             ch4_factor, n2o_factor, is_custom
        FROM emission_factor
       WHERE org_id IS NULL
       GROUP BY factor_source, activity_type, fuel_type, unit, valid_year,
                country, co2e_factor, co2_factor, ch4_factor, n2o_factor,
                is_custom
      HAVING count(*) > 1
    ) g
      ON ef.org_id IS NULL
     AND ef.factor_source = g.factor_source
     AND ef.activity_type = g.activity_type
     AND ef.fuel_type IS NOT DISTINCT FROM g.fuel_type
     AND ef.unit = g.unit
     AND ef.valid_year = g.valid_year
     AND ef.country IS NOT DISTINCT FROM g.country
     AND ef.co2e_factor = g.co2e_factor
     AND ef.co2_factor IS NOT DISTINCT FROM g.co2_factor
     AND ef.ch4_factor IS NOT DISTINCT FROM g.ch4_factor
     AND ef.n2o_factor IS NOT DISTINCT FROM g.n2o_factor
     AND ef.is_custom = g.is_custom
     AND ef.id <> g.keep_id;

  IF NOT EXISTS (SELECT 1 FROM op536_factor_map) THEN
    RAISE NOTICE 'OP-536: no duplicate global emission factors';
    RETURN;
  END IF;

  -- 1. emission_activity_data, per organisation, CO2e left as stored.
  IF to_regclass('public.emission_activity_data') IS NOT NULL THEN
    v_trigger := EXISTS (
      SELECT 1 FROM pg_trigger
       WHERE tgrelid = 'public.emission_activity_data'::regclass
         AND tgname = 'emission_activity_co2e_trigger');
    IF v_trigger THEN
      ALTER TABLE emission_activity_data DISABLE TRIGGER emission_activity_co2e_trigger;
    END IF;
    FOR o IN
      SELECT DISTINCT ead.org_id
        FROM emission_activity_data ead
        JOIN op536_factor_map m ON m.dup_id = ead.emission_factor_id
    LOOP
      PERFORM set_config('app.current_org_id', o.org_id::text, true);
      UPDATE emission_activity_data ead
         SET emission_factor_id = m.keep_id
        FROM op536_factor_map m
       WHERE ead.emission_factor_id = m.dup_id
         AND ead.org_id = o.org_id;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_repoint := v_repoint + v_rows;
    END LOOP;
    PERFORM set_config('app.current_org_id', '', true);
    IF v_trigger THEN
      ALTER TABLE emission_activity_data ENABLE TRIGGER emission_activity_co2e_trigger;
    END IF;
  END IF;

  -- 2. Any declared single-column foreign key to emission_factor(id).
  FOR fk IN
    SELECT c.conrelid::regclass AS tbl, a.attname AS col
      FROM pg_constraint c
      JOIN pg_attribute a
        ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f'
       AND c.confrelid = 'public.emission_factor'::regclass
       AND array_length(c.conkey, 1) = 1
  LOOP
    EXECUTE format(
      'UPDATE %s t SET %I = m.keep_id FROM op536_factor_map m WHERE t.%I = m.dup_id',
      fk.tbl, fk.col, fk.col);
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_repoint := v_repoint + v_rows;
  END LOOP;

  -- 3. The copies.
  DELETE FROM emission_factor ef
   USING op536_factor_map m
   WHERE ef.id = m.dup_id
     AND ef.org_id IS NULL;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RAISE NOTICE 'OP-536: % duplicate global emission factor(s) removed, % reference(s) repointed',
    v_deleted, v_repoint;
END
$op536dedupe$;
