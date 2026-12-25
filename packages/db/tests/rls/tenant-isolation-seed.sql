-- ===========================================================================
-- [ARCTOS-FULL-2026-08-31 / WP2] Two-tenant seed for the RLS system test
-- ===========================================================================
--
-- Creates one row per tenant in EVERY object that has to provide tenant
-- separation, and records the primary keys in `_wp2_seed_ids`. The
-- probe part (tenant-isolation-systemtest.test.ts) then asks, as role
-- `grc_app` in the context of org A, specifically for the rows of org B — by
-- ID, regardless of whether the object carries an `org_id`.
--
-- Why ID-based and not `WHERE org_id = B`: the gaps from stream S01
-- lay precisely in the objects WITHOUT `org_id` (18 child tables, the
-- core auth tables). An org_id-based test cannot see them by construction
-- — exactly the defect that `rls-audit.ts` had before (S01-15).
--
-- Runs as superuser (`session_replication_role = 'replica'` skips FK
-- checks and triggers, so that tables with cyclic dependencies or strict
-- triggers can also be filled). Values are generated type-driven.
--
-- Idempotent: `_wp2_seed_ids` is emptied, existing rows of the two
-- test orgs are removed by `tenant-isolation-cleanup.sql`.
-- ===========================================================================

SET session_replication_role = 'replica';
SET client_min_messages = warning;

-- [ARCTOS-FULL-2026-08-31 · OP-088] `id` is `text`, not `uuid`.
--
-- Five tables carry a `bigint` primary key (`retention_binding`,
-- `retention_run_log`, `dsr_subject_index`, `pii_redaction_rule`,
-- `audit_log_write_attempt`). The seed filled them but could not store
-- their key in a `uuid` column: `new_id` stayed NULL, and the probe part
-- requires `a.id IS NOT NULL` — they dropped out of the check without an
-- error message. `retention_binding` and `retention_run_log` carry `org_id`
-- and RLS, so they were tenant-scoped AND unchecked, without showing up
-- anywhere. Stored as text and compared with `id::text`, the probe part is
-- independent of the key's type.
DROP TABLE IF EXISTS _wp2_seed_ids;
CREATE TABLE _wp2_seed_ids (
  tbl text NOT NULL,
  org text NOT NULL,
  id  text,
  PRIMARY KEY (tbl, org)
);

CREATE TABLE IF NOT EXISTS _wp2_seed_errors (tbl text, org text, err text);
TRUNCATE _wp2_seed_errors;

-- ── 1. The two tenants ─────────────────────────────────────────────────────
INSERT INTO organization (id, name, type, country, is_eu) VALUES
  ('aa000000-0000-4000-8000-000000000001', 'WP2-RLS-ORG-A', 'subsidiary', 'DEU', true),
  ('bb000000-0000-4000-8000-000000000002', 'WP2-RLS-ORG-B', 'subsidiary', 'AUT', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO _wp2_seed_ids VALUES
  ('organization', 'A', 'aa000000-0000-4000-8000-000000000001'),
  ('organization', 'B', 'bb000000-0000-4000-8000-000000000002');

-- ── 2. One user per tenant + a real membership ─────────────────────────────
-- Explicit instead of generic, because the system test is meant to actually
-- check the policy on `user` (membership via user_organization_role,
-- S01-04) — with a random user_id the membership would not be real.
INSERT INTO "user" (id, email, name, password_hash, is_active) VALUES
  ('aa000000-0000-4000-8000-0000000000a1', 'wp2-rls-a@example.invalid', 'WP2 A', 'x', true),
  ('bb000000-0000-4000-8000-0000000000b1', 'wp2-rls-b@example.invalid', 'WP2 B', 'x', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO user_organization_role (id, org_id, user_id, role) VALUES
  ('aa000000-0000-4000-8000-0000000000a2',
   'aa000000-0000-4000-8000-000000000001',
   'aa000000-0000-4000-8000-0000000000a1', 'admin'),
  ('bb000000-0000-4000-8000-0000000000b2',
   'bb000000-0000-4000-8000-000000000002',
   'bb000000-0000-4000-8000-0000000000b1', 'admin')
ON CONFLICT (id) DO NOTHING;

INSERT INTO _wp2_seed_ids VALUES
  ('user', 'A', 'aa000000-0000-4000-8000-0000000000a1'),
  ('user', 'B', 'bb000000-0000-4000-8000-0000000000b1'),
  ('user_organization_role', 'A', 'aa000000-0000-4000-8000-0000000000a2'),
  ('user_organization_role', 'B', 'bb000000-0000-4000-8000-0000000000b2');

-- ── 3. Type-driven value generator ─────────────────────────────────────────
-- If the table carries a CHECK constraint of the form
-- `(col)::text = ANY (ARRAY[...])` for this column, returns the first allowed
-- value. Without this the seed fails on tables with value-list constraints
-- (audit_anchor.provider, automation_rule.trigger_type, …) — and an unfilled
-- table is an unchecked table.
CREATE OR REPLACE FUNCTION _wp2_check_literal(p_tbl text, p_col text)
RETURNS text LANGUAGE plpgsql STABLE AS $chk$
DECLARE
  def text;
  m   text[];
BEGIN
  FOR def IN
    SELECT pg_get_constraintdef(c.oid)
      FROM pg_constraint c
     WHERE c.conrelid = ('public.' || quote_ident(p_tbl))::regclass
       AND c.contype = 'c'
  LOOP
    CONTINUE WHEN position(p_col IN def) = 0;
    -- [ARCTOS-FULL-2026-08-31 · OP-088] `::text` is OPTIONAL. The cast appears
    -- only where the column is `varchar`; for a `text` column PostgreSQL
    -- writes `CHECK ((strategy = ANY (ARRAY['hard_delete'::text, …])))`
    -- without a cast on the left-hand side. The old pattern required it and
    -- therefore missed exactly these tables — measured on
    -- `retention_binding.strategy`, which was filled with `'W1001WP2RLS'` and
    -- failed on its own value list.
    CONTINUE WHEN def !~ ('\(\(?"?' || p_col || '"?\)?(::text)? = ANY');
    m := regexp_match(substr(def, position(p_col IN def)), $re$'([^']+)'$re$);
    IF m IS NOT NULL THEN RETURN m[1]; END IF;
  END LOOP;
  RETURN NULL;
END
$chk$;

-- [ARCTOS-FULL-2026-08-31 · OP-088] Minimum length from a CHECK constraint.
--
-- `asset_classification_override.reason` carries `CHECK (length(reason) >= 20)`;
-- the generator returned `'W1042WP2RLS'` (11 characters) and the row was
-- rejected. The table then appeared in the register as "not checked by row
-- probe" (OP-088) — for a column whose mandatory justification is the only
-- reason for the constraint. Instead of lengthening the string across the
-- board (which would break tables with maximum lengths), the requirement is
-- read.
CREATE OR REPLACE FUNCTION _wp2_check_minlen(p_tbl text, p_col text)
RETURNS int LANGUAGE plpgsql STABLE AS $chk$
DECLARE
  def text;
  m   text[];
  best int := 0;
BEGIN
  FOR def IN
    SELECT pg_get_constraintdef(c.oid)
      FROM pg_constraint c
     WHERE c.conrelid = ('public.' || quote_ident(p_tbl))::regclass
       AND c.contype = 'c'
  LOOP
    m := regexp_match(
           def,
           '(?:char_)?length\(\(?"?' || p_col || '"?\)?(?:::text)?\)\s*>=?\s*(\d+)');
    IF m IS NOT NULL AND m[1]::int > best THEN best := m[1]::int; END IF;
  END LOOP;
  RETURN best;
END
$chk$;

-- [ARCTOS-FULL-2026-08-31 · OP-088] Is the column mentioned at all by a CHECK
-- constraint of its own table?
--
-- The generator skips every NULLable column — sensible as long as a
-- constraint concerns only one column. `wb_case_evidence` shows the case in
-- which that is wrong: `CHECK (is_immutable IS NOT TRUE OR (storage_path IS NOT
-- NULL AND sha256_hash IS NOT NULL AND stored_at IS NOT NULL))`. `is_immutable`
-- has the default `true`, `stored_at` is NULLable — skipped, constraint
-- violated, table unchecked. A NULLable column that appears in a CHECK
-- therefore gets a value.
CREATE OR REPLACE FUNCTION _wp2_in_check(p_tbl text, p_col text)
RETURNS boolean LANGUAGE plpgsql STABLE AS $chk$
DECLARE
  def text;
BEGIN
  FOR def IN
    SELECT pg_get_constraintdef(c.oid)
      FROM pg_constraint c
     WHERE c.conrelid = ('public.' || quote_ident(p_tbl))::regclass
       AND c.contype = 'c'
  LOOP
    IF def ~ ('\m' || p_col || '\M') THEN RETURN true; END IF;
  END LOOP;
  RETURN false;
END
$chk$;

-- [ARCTOS-FULL-2026-08-31 · OP-088] Does the column belong to a UNIQUE index
-- with `NULLS NOT DISTINCT`?
--
-- `audit_anchor_seal.prev_seal_hash` is NULLable and carries
-- `UNIQUE (prev_seal_hash) NULLS NOT DISTINCT`. The generator skips it
-- for BOTH tenants, both rows get NULL — and under NULLS NOT
-- DISTINCT that is a collision. The row of org B failed, the one of
-- org A remained alone, and because the probe part requires both, the
-- table silently dropped out of the check. It is the seal table of the
-- audit anchor: of all places, tenant separation was unchecked there.
CREATE OR REPLACE FUNCTION _wp2_unique_nulls_not_distinct(p_tbl text, p_col text)
RETURNS boolean LANGUAGE plpgsql STABLE AS $chk$
DECLARE
  found boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
      FROM pg_index i
      JOIN pg_attribute a
        ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
     WHERE i.indrelid = ('public.' || quote_ident(p_tbl))::regclass
       AND i.indisunique
       AND i.indnullsnotdistinct
       AND a.attname = p_col
  ) INTO found;
  RETURN found;
END
$chk$;

-- `p_uniq` is a running, process-wide unique counter. It prevents the
-- two tenant rows of a table from colliding on a UNIQUE index
-- (token, slug, number columns) — without it the seed failed on
-- ~20 tables, and an unfilled object is an unchecked
-- object.
CREATE OR REPLACE FUNCTION _wp2_seed_value(
  p_tbl text, p_attname text, p_ftype text, p_typtype "char",
  p_typcategory "char", p_typoid oid, p_maxlen int, p_uniq text
) RETURNS text LANGUAGE plpgsql AS $fn$
DECLARE
  lit    text;
  minlen int;
  base   text;
  dim    int;
BEGIN
  IF p_ftype LIKE 'character varying%' OR p_ftype LIKE 'character%'
     OR p_ftype IN ('text', 'citext') THEN
    lit := _wp2_check_literal(p_tbl, p_attname);
    IF lit IS NOT NULL THEN RETURN quote_literal(lit); END IF;
  END IF;
  -- [ARCTOS-FULL-2026-08-31 · OP-088] pgvector. `control_embedding.embedding`
  -- is `vector(1536) NOT NULL`; the generator fell into the ELSE branch and
  -- returned `NULL`. The dimension is in the type name and is read from
  -- there — a fixed literal would be wrong at the next model change.
  -- No zero vector: the HNSW cosine distance is not defined for it.
  IF p_ftype LIKE 'vector%' THEN
    dim := COALESCE((regexp_match(p_ftype, '\((\d+)\)'))[1]::int, 3);
    RETURN quote_literal(
             '[' || array_to_string(array_fill(0.1::float8, ARRAY[dim]), ',') || ']')
           || '::' || p_ftype;
  END IF;
  IF p_typcategory = 'A' THEN
    RETURN quote_literal('{}') || '::' || p_ftype;
  ELSIF p_typtype = 'e' THEN
    RETURN (SELECT quote_literal(e.enumlabel) || '::' || p_ftype
              FROM pg_enum e WHERE e.enumtypid = p_typoid
             ORDER BY e.enumsortorder LIMIT 1);
  ELSIF p_ftype = 'uuid' THEN
    RETURN 'gen_random_uuid()';
  ELSIF p_ftype LIKE 'character varying%' OR p_ftype LIKE 'character%'
     OR p_ftype IN ('text', 'citext') THEN
    base := 'W' || p_uniq || 'WP2RLS';
    -- Only as long as required: a string lengthened across the board
    -- violated the maximum lengths of other tables (`left()` then cuts back
    -- below the required minimum length and the row fails anyway — just at
    -- a place that is harder to read).
    minlen := _wp2_check_minlen(p_tbl, p_attname);
    IF minlen > length(base) THEN
      base := rpad(base, minlen, 'X');
    END IF;
    IF p_maxlen > 0 THEN
      RETURN quote_literal(left(base, p_maxlen));
    END IF;
    RETURN quote_literal(base);
  ELSIF p_ftype IN ('integer', 'bigint', 'smallint', 'real', 'double precision')
     OR p_ftype LIKE 'numeric%' THEN
    RETURN '1';
  ELSIF p_ftype = 'boolean' THEN RETURN 'false';
  ELSIF p_ftype LIKE 'timestamp%' THEN RETURN 'now()';
  ELSIF p_ftype = 'date' THEN RETURN 'current_date';
  ELSIF p_ftype LIKE 'time%' THEN RETURN quote_literal('12:00:00') || '::' || p_ftype;
  ELSIF p_ftype IN ('json', 'jsonb') THEN RETURN quote_literal('{}') || '::' || p_ftype;
  ELSIF p_ftype = 'bytea' THEN RETURN quote_literal('\x00') || '::bytea';
  ELSIF p_ftype = 'inet' THEN RETURN quote_literal('127.0.0.1') || '::inet';
  ELSIF p_ftype = 'interval' THEN RETURN quote_literal('1 day') || '::interval';
  ELSE RETURN 'NULL';
  END IF;
END
$fn$;

-- ── 4. Generic seed ────────────────────────────────────────────────────────
-- Round 0  : all tables with org_id.
-- Round 1-4: tables WITHOUT org_id whose foreign key points to an already
--            seeded table — this produces child and grandchild rows with
--            correct lineage per tenant.
DO $seed$
DECLARE
  round_no int;
  t        record;
  c        record;
  o        record;
  fk_col    text;
  fk_parent text;
  cols     text;
  vals     text;
  v        text;
  stmt     text;
  -- [OP-088] text instead of uuid — see the comment on `_wp2_seed_ids`.
  new_id   text;
  progress boolean;
  fk_val   uuid;
  uniq_no  bigint := 1000;
BEGIN
  FOR round_no IN 0..4 LOOP
    progress := false;

    FOR t IN
      SELECT cl.relname AS tbl,
             EXISTS (SELECT 1 FROM information_schema.columns col
                      WHERE col.table_schema = 'public'
                        AND col.table_name = cl.relname
                        AND col.column_name = 'org_id') AS has_org
        FROM pg_class cl
        JOIN pg_namespace n ON n.oid = cl.relnamespace
       WHERE cl.relkind = 'r' AND n.nspname = 'public'
         AND cl.relname NOT LIKE '\_wp2%'
         AND cl.relname NOT LIKE '\_arctos%'
         AND cl.relname NOT IN ('organization', 'user', 'user_organization_role')
       ORDER BY cl.relname
    LOOP
      CONTINUE WHEN EXISTS (SELECT 1 FROM _wp2_seed_ids s WHERE s.tbl = t.tbl);
      CONTINUE WHEN (round_no = 0) <> t.has_org;

      -- For org-less tables we need a LINEAGE: a foreign key that assigns
      -- the row unambiguously to one tenant.
      -- Three permitted forms — and `user` is deliberately NONE of them,
      -- unless the table is recognisably user-scoped:
      --   (a) the target itself carries `org_id`,
      --   (b) the target is `user` AND the table has a policy on
      --       `app.current_user_id` (notification_preference),
      --   (c) the target is an already seeded child table (grandchild chain).
      -- Without the (b)/(c) restriction a mere actor reference
      -- (`created_by`, `verified_by` → user) would wrongly treat
      -- platform-global tables such as `framework_mapping` or
      -- `programme_template` as tenant data — the probe part then reported
      -- them as a leak, although they are deliberately global.
      IF NOT t.has_org THEN
        fk_col := NULL; fk_parent := NULL;
        SELECT a.attname, tgt.relname INTO fk_col, fk_parent
          FROM pg_constraint con
          JOIN pg_class src ON src.oid = con.conrelid
          JOIN pg_class tgt ON tgt.oid = con.confrelid
          JOIN pg_namespace n ON n.oid = src.relnamespace
          JOIN LATERAL unnest(con.conkey) k(attnum) ON true
          JOIN pg_attribute a ON a.attrelid = src.oid AND a.attnum = k.attnum
         WHERE con.contype = 'f' AND n.nspname = 'public'
           AND src.relname = t.tbl
           AND tgt.relname <> t.tbl
           AND EXISTS (SELECT 1 FROM _wp2_seed_ids s
                        WHERE s.tbl = tgt.relname AND s.id IS NOT NULL)
           AND (
             EXISTS (SELECT 1 FROM information_schema.columns col
                      WHERE col.table_schema = 'public'
                        AND col.table_name = tgt.relname
                        AND col.column_name = 'org_id')
             OR (tgt.relname = 'user' AND EXISTS (
                   SELECT 1 FROM pg_policies p
                    WHERE p.schemaname = 'public' AND p.tablename = t.tbl
                      AND COALESCE(p.qual, '') || COALESCE(p.with_check, '')
                          LIKE '%app.current_user_id%'))
             OR EXISTS (SELECT 1 FROM _wp2_seed_ids s2
                         WHERE s2.tbl = tgt.relname
                           AND s2.tbl NOT IN ('user', 'organization'))
           )
         ORDER BY
           (NOT EXISTS (SELECT 1 FROM information_schema.columns col
                         WHERE col.table_schema = 'public'
                           AND col.table_name = tgt.relname
                           AND col.column_name = 'org_id')),
           (tgt.relname = 'user'),
           a.attname
         LIMIT 1;
        CONTINUE WHEN fk_col IS NULL;
      END IF;

      FOR o IN SELECT unnest(ARRAY['A', 'B']) AS tag LOOP
        cols := ''; vals := '';

        IF NOT t.has_org THEN
          -- The lineage always runs via a uuid foreign key; a parent row
          -- with a bigint key is not eligible as a target and is discarded
          -- here instead of producing a cast error.
          BEGIN
            SELECT s.id::uuid INTO fk_val FROM _wp2_seed_ids s
             WHERE s.tbl = fk_parent AND s.org = o.tag;
          EXCEPTION WHEN OTHERS THEN
            fk_val := NULL;
          END;
          CONTINUE WHEN fk_val IS NULL;
        END IF;

        FOR c IN
          SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS ftype,
                 a.atttypid, a.attnotnull, a.atthasdef,
                 tp.typtype, tp.typcategory,
                 COALESCE(information_schema._pg_char_max_length(
                            a.atttypid, a.atttypmod), 0) AS maxlen
            FROM pg_attribute a
            JOIN pg_type tp ON tp.oid = a.atttypid
           WHERE a.attrelid = ('public.' || quote_ident(t.tbl))::regclass
             AND a.attnum > 0 AND NOT a.attisdropped
           ORDER BY a.attnum
        LOOP
          IF c.attname = 'org_id' AND t.has_org THEN
            v := quote_literal((SELECT s.id FROM _wp2_seed_ids s
                                 WHERE s.tbl = 'organization' AND s.org = o.tag)::text)
                 || '::uuid';
          ELSIF NOT t.has_org AND c.attname = fk_col THEN
            v := quote_literal(fk_val::text) || '::uuid';
          -- [ARCTOS-FULL-2026-08-31 · OP-088] Two exceptions to "NULLable
          -- or default → skip". Both are measured causes of a table silently
          -- dropping out of the row probe:
          --   * the column appears in a CHECK constraint of its table
          --     (`wb_case_evidence.stored_at`),
          --   * it belongs to a UNIQUE index with NULLS NOT DISTINCT, under
          --     which the two tenant rows would otherwise collide on NULL
          --     (`audit_anchor_seal.prev_seal_hash`).
          -- A column WITH a default stays untouched in both cases: the
          -- default is a statement of the schema, and overwriting it would
          -- test away exactly the constellation that applies in production.
          ELSIF NOT c.attnotnull AND NOT c.atthasdef
                AND (_wp2_in_check(t.tbl, c.attname)
                  OR _wp2_unique_nulls_not_distinct(t.tbl, c.attname)) THEN
            uniq_no := uniq_no + 1;
            v := _wp2_seed_value(t.tbl, c.attname, c.ftype, c.typtype,
                                 c.typcategory, c.atttypid, c.maxlen,
                                 uniq_no::text);
          ELSIF c.atthasdef OR NOT c.attnotnull THEN
            CONTINUE;
          ELSE
            uniq_no := uniq_no + 1;
            v := _wp2_seed_value(t.tbl, c.attname, c.ftype, c.typtype,
                                 c.typcategory, c.atttypid, c.maxlen,
                                 uniq_no::text);
          END IF;
          cols := cols || CASE WHEN cols = '' THEN '' ELSE ', ' END || quote_ident(c.attname);
          vals := vals || CASE WHEN vals = '' THEN '' ELSE ', ' END || v;
        END LOOP;

        BEGIN
          -- [ARCTOS-FULL-2026-08-31 · OP-088] The condition was
          -- `AND col.data_type = 'uuid'`. Tables with a `bigint` key therefore
          -- ended up in the ELSE branch, their key was lost, and the probe
          -- part silently skipped them. Now all that counts is THAT there is
          -- an `id` column; the type is converted to text.
          IF EXISTS (SELECT 1 FROM information_schema.columns col
                      WHERE col.table_schema = 'public' AND col.table_name = t.tbl
                        AND col.column_name = 'id')
          THEN
            stmt := format(
                      'INSERT INTO public.%I (%s) VALUES (%s) RETURNING id::text',
                      t.tbl, cols, vals);
            EXECUTE stmt INTO new_id;
          ELSE
            stmt := format('INSERT INTO public.%I (%s) VALUES (%s)', t.tbl, cols, vals);
            EXECUTE stmt;
            new_id := NULL;
          END IF;
          INSERT INTO _wp2_seed_ids VALUES (t.tbl, o.tag, new_id)
            ON CONFLICT (tbl, org) DO NOTHING;
          progress := true;
        EXCEPTION WHEN OTHERS THEN
          INSERT INTO _wp2_seed_errors VALUES (t.tbl, o.tag, SQLERRM);
        END;
      END LOOP;
    END LOOP;

    EXIT WHEN round_no > 0 AND NOT progress;
  END LOOP;
END
$seed$;

-- Tables in which only ONE of the two orgs could be filled are no good
-- as evidence — the probe part requires both.
DELETE FROM _wp2_seed_ids s
 WHERE NOT EXISTS (SELECT 1 FROM _wp2_seed_ids o
                    WHERE o.tbl = s.tbl AND o.org <> s.org);

SET session_replication_role = 'origin';
