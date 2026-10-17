#!/bin/bash
# ============================================================================
# ARCTOS - release the locks that stall a migration run, and say what held them
#
# [OP-298] Run this when `[3/6] Migrationen anwenden` stops producing output.
#
# WHY THIS EXISTS. OP-297 was a cron that left a transaction open while it
# waited on a second connection in JavaScript. The transaction held the
# per-tenant audit-chain advisory lock from migration 0343, so every audited
# write in that tenant queued behind it, and the next deploy's migration run
# joined the same queue. The runner has no way out of that by itself: it is
# waiting for a lock that only the holder can release.
#
# Two kinds of holder have to go, and they look different:
#
#   * THE ROOT is `idle in transaction`. It waits for nothing
#     (`pg_blocking_pids() = {}`) and it will never commit, because the client
#     that opened it is gone or wedged. PostgreSQL cannot detect this as a
#     deadlock - the holder is not waiting on a lock, so the detector never
#     sees a cycle. Nothing times it out either, unless
#     `idle_in_transaction_session_timeout` is set (migration 0492 sets it for
#     `grc_app` and `grc_worker`; sessions opened before that migration keep
#     the old value until the deploy recycles them).
#
#   * THE ZOMBIES are backends from a CANCELLED deploy. Interrupting
#     `docker compose run ... migrate-all.ts` kills the client, not the server
#     side: PostgreSQL does not notice a vanished client until it next tries
#     to write to the socket, so a backend that is blocked on a lock keeps
#     waiting there indefinitely with the migration still "running". The next
#     deploy then queues behind its own previous attempt.
#
# WHY TERMINATING IS SAFE HERE. `migrate-all.ts` records a file in
# `_arctos_migrations` ONLY after it has been applied successfully, and it
# wraps every file that does not manage its own transaction in one
# transaction. A terminated backend rolls back, so the ledger never claims a
# file that did not land, and the next run simply applies it again.
#
# Usage, on the server:
#   bash /opt/arctos/deploy/unblock-migration-locks.sh            # report + release
#   bash /opt/arctos/deploy/unblock-migration-locks.sh --dry-run  # report only
#
# Exit codes: 0 = nothing blocking any more, 1 = something is still blocking
# (its row is printed; decide by hand), 2 = could not reach the database.
# ============================================================================

set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-/opt/arctos/docker-compose.production.yml}"
DRY_RUN=false
[ "${1:-}" = "--dry-run" ] && DRY_RUN=true

# How long a session may sit in `idle in transaction` before it counts as
# leaked. A healthy request finishes its transaction in milliseconds; a minute
# is three orders of magnitude of headroom.
IDLE_GRACE="${ARCTOS_IDLE_GRACE:-1 minute}"
# How long a backend may wait on a lock before it counts as a zombie from a
# cancelled run. Deliberately generous: a legitimate migration can queue
# behind another legitimate migration for a while.
LOCK_GRACE="${ARCTOS_LOCK_GRACE:-5 minutes}"

psql_q() {
  docker compose -f "$COMPOSE_FILE" exec -T postgres \
    psql -U grc -d grc_platform -v ON_ERROR_STOP=1 "$@"
}

if ! psql_q -tAc 'SELECT 1' >/dev/null 2>&1; then
  echo "Cannot reach postgres via $COMPOSE_FILE. Is the stack up?" >&2
  exit 2
fi

# `pg_stat_activity` is cluster-wide, so one connection sees the tenant
# databases too. Locks are per-database; a blocked tenant would be invisible
# from inside its own database only.
REPORT_SQL="
SELECT pid,
       datname,
       usename,
       state,
       coalesce(wait_event_type || '/' || wait_event, '-')     AS waiting_on,
       pg_blocking_pids(pid)                                   AS blocked_by,
       date_trunc('second', now() - xact_start)                AS xact_age,
       left(regexp_replace(coalesce(query, ''), '\\s+', ' ', 'g'), 48) AS last_statement
  FROM pg_stat_activity
 WHERE pid <> pg_backend_pid()
   AND datname IS NOT NULL
   AND (state LIKE 'idle in transaction%'
        OR wait_event_type = 'Lock')
 ORDER BY xact_start NULLS LAST;"

echo "== holders and waiters =="
psql_q -c "$REPORT_SQL"

if [ "$DRY_RUN" = true ]; then
  echo ""
  echo "--dry-run: nothing terminated."
  exit 0
fi

# One statement, so the snapshot is taken before the first backend dies.
# Terminating a root releases its locks immediately, which would otherwise let
# a zombie leave the waiting state mid-scan and survive.
echo ""
echo "== terminating (idle in transaction > $IDLE_GRACE, or waiting on a lock > $LOCK_GRACE) =="
psql_q -c "
SELECT pid,
       datname,
       state,
       date_trunc('second', now() - xact_start) AS xact_age,
       pg_terminate_backend(pid)                AS terminated
  FROM pg_stat_activity
 WHERE pid <> pg_backend_pid()
   AND datname IS NOT NULL
   AND ( (state LIKE 'idle in transaction%'
          AND now() - state_change > interval '$IDLE_GRACE')
      OR (wait_event_type = 'Lock'
          AND now() - xact_start > interval '$LOCK_GRACE') );"

# Give the released waiters a moment to either finish or re-queue, then look
# again. Reporting "unblocked" without re-reading would be a guess.
sleep 3
echo ""
echo "== after =="
psql_q -c "$REPORT_SQL"

REMAINING=$(psql_q -tAc "
SELECT count(*)
  FROM pg_stat_activity
 WHERE pid <> pg_backend_pid()
   AND datname IS NOT NULL
   AND ( (state LIKE 'idle in transaction%'
          AND now() - state_change > interval '$IDLE_GRACE')
      OR (wait_event_type = 'Lock'
          AND now() - xact_start > interval '$LOCK_GRACE') );" | tr -d '[:space:]')

if [ "${REMAINING:-0}" != "0" ]; then
  echo ""
  echo "$REMAINING session(s) still match. They were opened after the"
  echo "terminate, or something is re-creating them - check the row above"
  echo "before re-running the deploy."
  exit 1
fi

echo ""
echo "Clear. Re-run: sudo bash /opt/arctos/deploy/update-all.sh"
