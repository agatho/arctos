-- ===========================================================================
-- [ARCTOS-FULL-2026-08-31 / WP2] Clean-up after the RLS system test
-- ===========================================================================
-- Removes everything that `tenant-isolation-seed.sql` created. Runs as
-- superuser with `session_replication_role = 'replica'`, so that the order
-- of the deletions does not matter (no FK check, no triggers).
--
-- Runs BEFORE the seed and in `afterAll`: before the seed, so that an
-- aborted previous run leaves no rows that make the next seed fail on
-- UNIQUE constraints.
-- ===========================================================================

SET session_replication_role = 'replica';
SET client_min_messages = warning;

-- [ARCTOS-FULL-2026-08-31 / WP11 · S11-11] Record of the trigger state,
-- so that `ENABLE ALWAYS` stays `ENABLE ALWAYS` after the clean-up.
CREATE TABLE IF NOT EXISTS _wp2_trigger_state (
  tbl          text  NOT NULL,
  tgname       text  NOT NULL,
  prev_enabled "char" NOT NULL,
  PRIMARY KEY (tbl, tgname)
);
TRUNCATE _wp2_trigger_state;

DO $cleanup$
DECLARE
  r record;
BEGIN
  -- 1. Everything the seed recorded by name (including org-less child rows).
  IF to_regclass('public._wp2_seed_ids') IS NOT NULL THEN
    FOR r IN SELECT tbl, id FROM _wp2_seed_ids WHERE id IS NOT NULL LOOP
      CONTINUE WHEN to_regclass('public.' || r.tbl) IS NULL;
      BEGIN
        -- [OP-088] `id::text`: `_wp2_seed_ids.id` is text, so that bigint
        -- keys are captured too.
        EXECUTE format('DELETE FROM public.%I WHERE id::text = %L', r.tbl, r.id);
      EXCEPTION WHEN OTHERS THEN
        NULL;  -- table gone in the meantime / column different: not fatal
      END;
    END LOOP;
  END IF;

  -- 2. Everything still attached to one of the two test orgs.
  --
  -- Two-stage: first the simple DELETE. If it fails, that is due to an
  -- append-only RULE or an `ENABLE ALWAYS` guard trigger — both exist
  -- on the log tables, and `session_replication_role = 'replica'` explicitly
  -- does NOT switch off `ENABLE ALWAYS` triggers and RULES. Without the second
  -- attempt the test rows stayed behind and the next seed failed on the
  -- UNIQUE index (measured on `audit_anchor`).
  FOR r IN
    SELECT cl.relname AS tbl
      FROM pg_class cl
      JOIN pg_namespace n ON n.oid = cl.relnamespace
     WHERE cl.relkind = 'r' AND n.nspname = 'public'
       AND EXISTS (SELECT 1 FROM information_schema.columns col
                    WHERE col.table_schema = 'public'
                      AND col.table_name = cl.relname
                      AND col.column_name = 'org_id')
  LOOP
    BEGIN
      EXECUTE format(
        'DELETE FROM public.%I WHERE org_id IN
           (''aa000000-0000-4000-8000-000000000001''::uuid,
            ''bb000000-0000-4000-8000-000000000002''::uuid)', r.tbl);
    EXCEPTION WHEN OTHERS THEN
      BEGIN
        -- [WP11 · S11-11] Record the state PER TRIGGER before it is switched
        -- off — otherwise it cannot be restored faithfully afterwards
        -- (see the long comment further down).
        INSERT INTO _wp2_trigger_state (tbl, tgname, prev_enabled)
        SELECT r.tbl, t.tgname, t.tgenabled
          FROM pg_trigger t
         WHERE t.tgrelid = ('public.' || quote_ident(r.tbl))::regclass
           AND NOT t.tgisinternal
        ON CONFLICT (tbl, tgname) DO NOTHING;

        EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER', r.tbl);
        DECLARE rl record;
        BEGIN
          FOR rl IN SELECT rw.rulename FROM pg_rewrite rw
                     WHERE rw.ev_class = ('public.' || quote_ident(r.tbl))::regclass
                       AND rw.rulename <> '_RETURN' LOOP
            EXECUTE format('ALTER TABLE public.%I DISABLE RULE %I', r.tbl, rl.rulename);
          END LOOP;
        END;
        EXECUTE format(
          'DELETE FROM public.%I WHERE org_id IN
             (''aa000000-0000-4000-8000-000000000001''::uuid,
              ''bb000000-0000-4000-8000-000000000002''::uuid)', r.tbl);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING '[wp2-cleanup] % konnte nicht bereinigt werden: %', r.tbl, SQLERRM;
      END;
      -- Restore the guards in every case.
      --
      -- [ARCTOS-FULL-2026-08-31 / WP11 · S11-11] `ENABLE TRIGGER USER` was
      -- wrong here and did silent damage: it sets tgenabled to
      -- 'O' (origin) — also for triggers that were 'A' (ENABLE ALWAYS)
      -- before. Exactly the guards that this block previously had to switch
      -- off because of `ENABLE ALWAYS` came back as origin-only and
      -- afterwards NO longer fired under `session_replication_role = 'replica'`.
      --
      -- Measured: after an RLS run
      -- `audit_anchor_append_only_trg`, `audit_anchor_no_truncate` and
      -- `wb_audit_log_append_only_trg` stood at 'O'; the WP4 acceptance tests
      -- "refuses to rewrite the Merkle root … replica role included" (S03-01)
      -- and S03-15 therefore failed — in a different suite, with an
      -- error message that pointed at the audit trail instead of at this
      -- clean-up script. A clean-up that permanently defuses a security
      -- control is worse than a clean-up that does not clean up.
      --
      -- Now the state is reset PER TRIGGER: 'A' stays 'A',
      -- 'O' stays 'O'. The state is read before switching off — see
      -- the table `_wp2_trigger_state` further up.
      BEGIN
        DECLARE tg record;
        BEGIN
          FOR tg IN
            SELECT t.tgname, s.prev_enabled
              FROM pg_trigger t
              JOIN _wp2_trigger_state s
                ON s.tbl = r.tbl AND s.tgname = t.tgname
             WHERE t.tgrelid = ('public.' || quote_ident(r.tbl))::regclass
               AND NOT t.tgisinternal
          LOOP
            EXECUTE format(
              'ALTER TABLE public.%I %s TRIGGER %I',
              r.tbl,
              CASE tg.prev_enabled
                WHEN 'A' THEN 'ENABLE ALWAYS'
                WHEN 'R' THEN 'ENABLE REPLICA'
                WHEN 'D' THEN 'DISABLE'
                ELSE 'ENABLE'
              END,
              tg.tgname);
          END LOOP;
        END;
        DECLARE rl record;
        BEGIN
          FOR rl IN SELECT rw.rulename FROM pg_rewrite rw
                     WHERE rw.ev_class = ('public.' || quote_ident(r.tbl))::regclass
                       AND rw.rulename <> '_RETURN' LOOP
            EXECUTE format('ALTER TABLE public.%I ENABLE RULE %I', r.tbl, rl.rulename);
          END LOOP;
        END;
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING '[wp2-cleanup] Guards auf % nicht wiederhergestellt: %', r.tbl, SQLERRM;
      END;
    END;
  END LOOP;
END
$cleanup$;

DELETE FROM user_organization_role
 WHERE id IN ('aa000000-0000-4000-8000-0000000000a2'::uuid,
              'bb000000-0000-4000-8000-0000000000b2'::uuid);
DELETE FROM "user"
 WHERE id IN ('aa000000-0000-4000-8000-0000000000a1'::uuid,
              'bb000000-0000-4000-8000-0000000000b1'::uuid);
DELETE FROM organization
 WHERE id IN ('aa000000-0000-4000-8000-000000000001'::uuid,
              'bb000000-0000-4000-8000-000000000002'::uuid);

DROP TABLE IF EXISTS _wp2_seed_ids;
DROP TABLE IF EXISTS _wp2_seed_errors;
-- [WP11 · S11-11] Do not leave the record behind — it is pure test state.
DROP TABLE IF EXISTS _wp2_trigger_state;
DROP FUNCTION IF EXISTS _wp2_seed_value(text, text, text, "char", "char", oid, int, text);
DROP FUNCTION IF EXISTS _wp2_check_literal(text, text);
-- [ARCTOS-FULL-2026-08-31 · OP-088] The three helpers with which the seed
-- reaches the five previously unchecked tables.
DROP FUNCTION IF EXISTS _wp2_check_minlen(text, text);
DROP FUNCTION IF EXISTS _wp2_in_check(text, text);
DROP FUNCTION IF EXISTS _wp2_unique_nulls_not_distinct(text, text);

SET session_replication_role = 'origin';
