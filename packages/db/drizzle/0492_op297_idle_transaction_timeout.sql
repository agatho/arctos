-- 0492_op297_idle_transaction_timeout.sql
--
-- Migration: 0492_op297_idle_transaction_timeout
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: chore/op294-actions-minutes
--
-- [OP-297] A single leaked transaction stopped every audited write in a
-- tenant for 26 hours, and nothing noticed.
--
-- WHAT HAPPENED (production, measured 2026-10-09 from pg_stat_activity):
-- backend 2634671 sat in state `idle in transaction` for 1 day 02:35:31 with
-- `update "risk_acceptance" set "status" = $1, "updated_at" = $2 ...` as its
-- last statement. That UPDATE fires `audit_trigger()`, which since 0343 takes
-- a TRANSACTION-scoped advisory lock per tenant:
--
--     PERFORM pg_advisory_xact_lock(hashtext('audit_chain:' || v_scope));
--
-- A transaction-scoped lock is held until COMMIT or ROLLBACK. The client never
-- sent either, so the lock stayed, and every audited write in that scope
-- queued behind it: eight backends on `Lock/advisory` waiting between 24 and
-- 26 hours, inserting `notification` and `security_posture_snapshot` rows that
-- never landed. The deploy was the LAST victim to join that queue, not the
-- cause -- migration 0481 had already waited 13.5 hours before anyone saw
-- `[3/6] Migrationen anwenden` appear to stall.
--
-- The lock in 0343 is correct and stays: it is what makes the hash chain
-- serialisable per tenant. The defect is that nothing bounded how long a
-- client could hold it while doing NOTHING.
--
-- WHY A TIMEOUT IS THE RIGHT GUARD. `idle in transaction` is never legitimate
-- for more than a moment in this application: a request either finishes its
-- transaction or has failed. PostgreSQL ends such a session itself when
-- `idle_in_transaction_session_timeout` is set, which releases the locks and
-- rolls the transaction back -- exactly the outcome a leaked transaction
-- deserves, and the outcome that terminating backend 2634671 by hand produced.
--
-- WHY ONLY THE APPLICATION ROLES. `grc` is deliberately NOT given a timeout.
-- Migrations run as `grc`, and `migrate-all.ts` applies self-managed files
-- statement by statement from Node, so that session is briefly idle inside a
-- transaction between statements by design. A long migration must not be
-- killed for pausing between its own statements. `grc_app` and `grc_worker`
-- never have that excuse, and backend 2634671 was an application write.
--
-- Settings attached with ALTER ROLE apply to sessions opened AFTER this
-- migration. Existing pooled connections keep the old value until they are
-- recycled, which a deploy does anyway when it restarts `web` and `worker`.

DO $$
DECLARE
  v_missing text[] := '{}';
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app') THEN
    EXECUTE 'ALTER ROLE grc_app SET idle_in_transaction_session_timeout = ''60s''';
  ELSE
    -- `::text` is load-bearing. An untyped literal makes PostgreSQL
    -- resolve `||` as array || array and try to read 'grc_app' as an array
    -- literal: "malformed array literal". Only reachable when the role is
    -- absent, which is exactly the migration rehearsal from an empty
    -- database -- so a live database with both roles never showed it.
    v_missing := v_missing || 'grc_app'::text;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker') THEN
    EXECUTE 'ALTER ROLE grc_worker SET idle_in_transaction_session_timeout = ''60s''';
  ELSE
    v_missing := v_missing || 'grc_worker'::text;
  END IF;

  IF cardinality(v_missing) > 0 THEN
    RAISE NOTICE '[OP-297] role(s) absent, timeout not attached: %',
      array_to_string(v_missing, ', ');
  END IF;
END $$;

-- Prove it took. A guard that silently failed to attach is worse than no
-- guard, because it reads as protection in the migration log while leaving
-- the hole open.
DO $$
DECLARE
  v_role   text;
  v_config text[];
BEGIN
  FOREACH v_role IN ARRAY ARRAY['grc_app', 'grc_worker'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      SELECT rolconfig INTO v_config FROM pg_roles WHERE rolname = v_role;
      IF v_config IS NULL
         OR NOT (v_config && ARRAY['idle_in_transaction_session_timeout=60s'])
      THEN
        RAISE EXCEPTION
          '[OP-297] idle_in_transaction_session_timeout did not attach to %. rolconfig = %',
          v_role, coalesce(array_to_string(v_config, ', '), '(null)');
      END IF;
    END IF;
  END LOOP;
END $$;
