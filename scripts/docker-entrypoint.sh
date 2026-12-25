#!/bin/sh
# ============================================================================
# ARCTOS Docker Entrypoint
# Runs database migrations on startup, then starts the application
#
# [ARCTOS-FULL-2026-08-31 / WP1] Reworked for S13-03, S13-21, S09-12
# and ADR-023 §1. Previously:
#   * `-v ON_ERROR_STOP=0`  → statements kept running after an error, a
#     migration could half take effect; the result was not "applied or
#     not", but an undefined intermediate state per file.
#   * `>/dev/null 2>&1`     → the error message was destroyed. The operator
#     learned a number ("37 failed"), never which file with which error.
#   * no abort              → `exec "$@"` ran unconditionally, the container
#     reported itself "started", and the routes without tables returned 500.
#   * no serialisation      → several containers ran the same DDL sequence
#     concurrently against the same database.
# ============================================================================
set -e

echo "ARCTOS GRC Platform starting..."

MIGRATION_DIR="${MIGRATION_DIR:-/app/packages/db/drizzle}"
# Convergence passes. A small remainder of the migrations is not strictly
# topologically sorted (0068/0069 need `catalog` from 0075, 0106 needs
# `framework_mapping` from 0107). The runner packages/db/src/migrate-all.ts
# has always solved this with several passes; so that production, CI, dev and
# DR produce the same schema (S09-02), the entrypoint now does the same —
# but with ON_ERROR_STOP=1 and a hard abort if anything still fails after
# the last pass.
MIGRATION_PASSES="${MIGRATION_PASSES:-3}"
# Arbitrary but fixed identifier for the advisory lock.
MIGRATION_LOCK_KEY="${MIGRATION_LOCK_KEY:-491972031}"
# Adoption of an already existing database: see the comment at
# _arctos_migrations further down.
MIGRATION_ADOPT_EXISTING="${MIGRATION_ADOPT_EXISTING:-true}"

# ─────────────────────────────────────────────────────────────────
# Run migrations if DATABASE_URL is set and psql is available
# ─────────────────────────────────────────────────────────────────
if [ "$SKIP_MIGRATIONS" = "true" ]; then
  echo "Skipping migrations (SKIP_MIGRATIONS=true)."
elif [ -n "$DATABASE_URL" ] && command -v psql >/dev/null 2>&1; then
  echo "Running database migrations..."

  # Extract connection details from DATABASE_URL
  DB_HOST=$(echo "$DATABASE_URL" | sed -n 's|.*@\([^:/]*\).*|\1|p')
  DB_PORT=$(echo "$DATABASE_URL" | sed -n 's|.*:\([0-9]*\)/.*|\1|p')
  DB_NAME=$(echo "$DATABASE_URL" | sed -n 's|.*/\([^?]*\).*|\1|p')
  DB_USER=$(echo "$DATABASE_URL" | sed -n 's|.*://\([^:]*\):.*|\1|p')
  DB_PASS=$(echo "$DATABASE_URL" | sed -n 's|.*://[^:]*:\([^@]*\)@.*|\1|p')

  export PGPASSWORD="$DB_PASS"
  PSQL="psql -h $DB_HOST -p $DB_PORT -U $DB_USER -d $DB_NAME"

  # Wait for PostgreSQL
  echo "Waiting for PostgreSQL at $DB_HOST:$DB_PORT..."
  DB_READY=0
  i=1
  while [ "$i" -le 60 ]; do
    if $PSQL -c "SELECT 1" >/dev/null 2>&1; then
      echo "PostgreSQL ready."
      DB_READY=1
      break
    fi
    sleep 1
    i=$((i + 1))
  done
  if [ "$DB_READY" -ne 1 ]; then
    echo "FATAL: PostgreSQL at $DB_HOST:$DB_PORT did not become reachable." >&2
    exit 1
  fi

  # Ensure required extensions exist. This one may legitimately fail on a
  # managed database where the role lacks CREATE EXTENSION — the migrations
  # below then surface the real problem with a precise error.
  echo "Ensuring required PostgreSQL extensions..."
  $PSQL -v ON_ERROR_STOP=1 \
    -c "CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE EXTENSION IF NOT EXISTS \"uuid-ossp\";" \
    >/dev/null || echo "WARNING: could not ensure extensions (continuing)." >&2

  # ── Serialisation of several containers (S13-03) ────────────────
  # `docker compose up -d --force-recreate` starts web, worker and the
  # tenant containers at the same time; all of them go through this entrypoint
  # and ran the same DDL sequence against the same database. Without a lock,
  # deadlocks and partial applications are possible.
  #
  # A background psql holds a session advisory lock for as long as it lives.
  # pg_advisory_lock() blocks until the lock is free — so the second container
  # waits instead of migrating in parallel. If the container dies, the
  # connection drops and PostgreSQL releases the lock by itself.
  MIGRATION_LOCK_TIMEOUT="${MIGRATION_LOCK_TIMEOUT:-1800}"
  LOCK_HELD=0
  LOCK_PID=""
  $PSQL -Atq -c "SELECT pg_advisory_lock($MIGRATION_LOCK_KEY); SELECT pg_sleep($MIGRATION_LOCK_TIMEOUT);" >/dev/null 2>&1 &
  LOCK_PID=$!
  w=0
  while [ "$w" -lt "$MIGRATION_LOCK_TIMEOUT" ]; do
    HELD=$($PSQL -Atc "SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND objid=$MIGRATION_LOCK_KEY AND granted" 2>/dev/null || echo 0)
    if [ -n "$HELD" ] && [ "$HELD" != "0" ]; then
      LOCK_HELD=1
      break
    fi
    if ! kill -0 "$LOCK_PID" 2>/dev/null; then
      break
    fi
    [ "$w" -eq 0 ] || [ $((w % 30)) -ne 0 ] || echo "  waiting for migration lock (${w}s)..."
    sleep 1
    w=$((w + 1))
  done
  if [ "$LOCK_HELD" -eq 1 ]; then
    echo "Migration lock acquired (key $MIGRATION_LOCK_KEY)."
  else
    echo "WARNING: could not acquire migration advisory lock; continuing unserialised." >&2
  fi

  release_lock() {
    if [ -n "$LOCK_PID" ]; then
      kill "$LOCK_PID" 2>/dev/null || true
      wait "$LOCK_PID" 2>/dev/null || true
    fi
  }

  # ── Apply migrations ────────────────────────────────────────────
  # Uniform sorting: LC_ALL=C, i.e. pure byte order. With the four-digit
  # zero-padded prefixes this is numerically correct and at the same time
  # bit-identical to `Array.prototype.sort()` in
  # packages/db/src/migrate-all.ts. Production, CI, dev and DR thus apply
  # the same order (S09-15, S13-21) — unlike before, when the
  # entrypoint used `sort -V`, CI `sort` and the runner `.sort()`.
  # ── Applied-state ledger (S09-06, S13-21) ───────────────────────
  # Previously nobody kept records: drizzle/meta/_journal.json covered 25 of
  # 357 files, and this entrypoint replayed the whole directory on EVERY
  # container start. Idempotency was thus a prerequisite, but it does not
  # hold throughout (0285 creates a trigger, 0306 a policy — both without a
  # guard). This never became visible, because ON_ERROR_STOP=0 swallowed the
  # error. With the ledger every file runs exactly once.
  $PSQL -v ON_ERROR_STOP=1 -q -c "
    CREATE TABLE IF NOT EXISTS _arctos_migrations (
      filename    TEXT PRIMARY KEY,
      checksum    TEXT NOT NULL,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      applied_by  TEXT NOT NULL DEFAULT 'entrypoint',
      status      TEXT NOT NULL DEFAULT 'applied'
    )" >/dev/null

  LEDGER_COUNT=$($PSQL -Atc "SELECT count(*) FROM _arctos_migrations")
  HAS_APP_SCHEMA=$($PSQL -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('organization','user','risk')")

  # Adoption: an already deployed database has no ledger, but is the
  # result of many earlier runs. There a strict fresh run would fail on
  # "already exists". In this one case an error of the form
  # "already exists" counts as evidence that the file already has its effect:
  # it is recorded as adopted instead of blocking the deploy. Every other
  # error stays fatal. From the second start on only the ledger
  # applies.  Can be switched off with MIGRATION_ADOPT_EXISTING=false.
  ADOPT=0
  if [ "$LEDGER_COUNT" = "0" ] && [ "$HAS_APP_SCHEMA" != "0" ] && [ "$MIGRATION_ADOPT_EXISTING" = "true" ]; then
    ADOPT=1
    echo "NOTE: existing database without migration ledger detected — adoption run."
    echo "      'already exists' errors are recorded as adopted; every other error is fatal."
  fi

  MIGRATION_ERR="/tmp/arctos-migration-errors.$$"
  : >"$MIGRATION_ERR"
  APPLIED_TOTAL=0
  PENDING_LIST="/tmp/arctos-migration-pending.$$"
  NEXT_LIST="/tmp/arctos-migration-next.$$"

  if [ -d "$MIGRATION_DIR" ]; then
    LC_ALL=C ls "$MIGRATION_DIR"/0*.sql 2>/dev/null | LC_ALL=C sort >"$PENDING_LIST"
  else
    : >"$PENDING_LIST"
    echo "FATAL: migration directory $MIGRATION_DIR does not exist." >&2
    release_lock
    exit 1
  fi

  TOTAL=$(wc -l <"$PENDING_LIST" | tr -d ' ')

  # Filter out files that are already recorded.
  APPLIED_LIST="/tmp/arctos-migration-applied.$$"
  $PSQL -Atc "SELECT filename FROM _arctos_migrations" >"$APPLIED_LIST" 2>/dev/null || : >"$APPLIED_LIST"
  TODO_LIST="/tmp/arctos-migration-todo.$$"
  : >"$TODO_LIST"
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    if grep -Fxq "$(basename "$f")" "$APPLIED_LIST" 2>/dev/null; then
      continue
    fi
    echo "$f" >>"$TODO_LIST"
  done <"$PENDING_LIST"
  mv "$TODO_LIST" "$PENDING_LIST"
  PENDING=$(wc -l <"$PENDING_LIST" | tr -d ' ')
  SKIPPED=$((TOTAL - PENDING))

  echo "Applying migrations from $MIGRATION_DIR: $TOTAL files, $SKIPPED already applied, $PENDING pending (max $MIGRATION_PASSES passes)..."

  PASS=1
  while [ "$PASS" -le "$MIGRATION_PASSES" ]; do
    : >"$NEXT_LIST"
    PASS_OK=0
    PASS_FAIL=0
    while IFS= read -r f; do
      [ -n "$f" ] || continue
      BASE=$(basename "$f")
      SUM=$(sha256sum "$f" 2>/dev/null | cut -d' ' -f1)
      [ -n "$SUM" ] || SUM="unknown"
      if ERR=$($PSQL -v ON_ERROR_STOP=1 -q -f "$f" 2>&1 >/dev/null); then
        PASS_OK=$((PASS_OK + 1))
        APPLIED_TOTAL=$((APPLIED_TOTAL + 1))
        $PSQL -q -c "INSERT INTO _arctos_migrations (filename, checksum, applied_by, status)
                     VALUES ('$BASE', '$SUM', 'entrypoint', 'applied')
                     ON CONFLICT (filename) DO NOTHING" >/dev/null 2>&1 || true
      elif [ "$ADOPT" -eq 1 ] && echo "$ERR" | grep -q "already exists"; then
        PASS_OK=$((PASS_OK + 1))
        echo "  adopted (objects already present): $BASE" >&2
        printf '%s\n%s\n\n' "MIGRATION ADOPTED: $f" "$ERR" >>"$MIGRATION_ERR"
        $PSQL -q -c "INSERT INTO _arctos_migrations (filename, checksum, applied_by, status)
                     VALUES ('$BASE', '$SUM', 'entrypoint', 'adopted')
                     ON CONFLICT (filename) DO NOTHING" >/dev/null 2>&1 || true
      else
        PASS_FAIL=$((PASS_FAIL + 1))
        echo "$f" >>"$NEXT_LIST"
        # stderr is NOT discarded (S13-03). It is the only basis for the
        # post-mortem analysis of a failed deploy.
        printf '%s\n%s\n\n' "MIGRATION FAILED: $f" "$ERR" >>"$MIGRATION_ERR"
      fi
    done <"$PENDING_LIST"

    echo "  Pass $PASS: $PASS_OK applied, $PASS_FAIL deferred"
    cp "$NEXT_LIST" "$PENDING_LIST"
    if [ "$PASS_FAIL" -eq 0 ]; then
      break
    fi
    PASS=$((PASS + 1))
  done

  REMAINING=$(wc -l <"$PENDING_LIST" | tr -d ' ')
  release_lock

  if [ "$REMAINING" -ne 0 ]; then
    echo "" >&2
    echo "FATAL: $REMAINING of $TOTAL migrations could not be applied." >&2
    echo "The application is NOT started; the previously deployed version keeps" >&2
    echo "running (ADR-023 §1: strict mode, forward-only, no silent partial" >&2
    echo "schema). Errors of the final pass:" >&2
    echo "" >&2
    while IFS= read -r f; do
      [ -n "$f" ] || continue
      echo "  - $f" >&2
    done <"$PENDING_LIST"
    echo "" >&2
    echo "--- full psql output of every failed attempt ---" >&2
    cat "$MIGRATION_ERR" >&2
    rm -f "$MIGRATION_ERR" "$PENDING_LIST" "$NEXT_LIST" "$APPLIED_LIST"
    exit 1
  fi

  rm -f "$MIGRATION_ERR" "$PENDING_LIST" "$NEXT_LIST" "$APPLIED_LIST"
  echo "Migrations complete: $APPLIED_TOTAL applied in this run, $SKIPPED already recorded, $TOTAL total."

  # Seed catalog/reference data whenever RUN_SEEDS=true.
  # Demo organizations are gated separately behind SEED_DEMO_DATA=true so that
  # private tenants don't receive Meridian/Arctis test orgs by default.
  if [ "$RUN_SEEDS" = "true" ] && [ -d "/app/packages/db/sql" ]; then
    echo "Seeding catalog data..."
    SEED_FAILED=0
    # [OP-536] The global emission factor library is reference data too; the
    # file skips factors that exist, so it is safe on every start.
    for f in /app/packages/db/sql/seed_catalog_*.sql /app/packages/db/sql/seed_fachliche_stammdaten.sql /app/packages/db/sql/seed_emission_factors_eu.sql /app/packages/db/sql/seed_cross_framework_mappings*.sql; do
      [ -f "$f" ] || continue
      if ! ERR=$($PSQL -v ON_ERROR_STOP=1 -q -f "$f" 2>&1 >/dev/null); then
        SEED_FAILED=$((SEED_FAILED + 1))
        # Seeds are reference data, not schema: a failure is reported
        # loudly, but does not abort the start.
        echo "WARNING: seed failed: $f" >&2
        echo "$ERR" >&2
      fi
    done
    if [ "$SEED_DEMO_DATA" = "true" ]; then
      # #SEC-F04: Demo/RBAC-test accounts ship with KNOWN passwords
      # (admin@arctos.dev, *@arctistx.test, ...). Seeding them onto a
      # production instance that holds real data is unacceptable. Refuse
      # unless the operator explicitly opts in via ALLOW_DEMO_SEED_IN_PROD.
      # Dev/CI (NODE_ENV != production) is unaffected.
      if [ "$NODE_ENV" = "production" ] && [ "$ALLOW_DEMO_SEED_IN_PROD" != "true" ]; then
        echo "WARNING: refusing to seed demo/test accounts in production; set ALLOW_DEMO_SEED_IN_PROD=true to override (SEED_DEMO_DATA=true was set)."
      else
        echo "Seeding demo data (SEED_DEMO_DATA=true)..."
        # [OP-358] The order comes from packages/db/sql/demo-seed-order.txt,
        # generated from seed-demo.ts. A seed_demo_*.sql glob is not an order:
        # it ran seed_demo_01..18 before seed_demo_data.sql, which sorts last
        # and creates the risks, controls, assets and processes they
        # reference. On a fresh database eight files failed on first boot and
        # four never recovered. The manifest also carries the reference seeds
        # those files need (Annex A projection, module definitions); the
        # catalogs the loop above applied are not run a second time.
        SEED_DIR=/app/packages/db/sql
        if [ -f "$SEED_DIR/demo-seed-order.txt" ]; then
          DEMO_SEEDS=$(tr -d '\r' < "$SEED_DIR/demo-seed-order.txt" | grep -v -e '^#' -e '^$')
        else
          echo "WARNING: $SEED_DIR/demo-seed-order.txt is missing; falling back to name order, in which several demo seeds fail on foreign keys." >&2
          DEMO_SEEDS=$(cd "$SEED_DIR" && ls seed_demo_*.sql)
        fi
        for name in $DEMO_SEEDS; do
          case "$name" in
            seed_catalog_*|seed_cross_framework_mappings*|seed_fachliche_stammdaten.sql|seed_emission_factors_eu.sql) continue ;;
          esac
          f="$SEED_DIR/$name"
          [ -f "$f" ] || continue
          if ! ERR=$($PSQL -v ON_ERROR_STOP=1 -q -f "$f" 2>&1 >/dev/null); then
            SEED_FAILED=$((SEED_FAILED + 1))
            echo "WARNING: demo seed failed: $f" >&2
            echo "$ERR" >&2
          fi
        done
        # Seeds generated on the installation. The whistleblowing texts are
        # stored encrypted under WB_ENCRYPTION_KEY, so no file can carry
        # them: the script encrypts with this installation's key and prints
        # SQL. Without a key it prints a comment and nothing is inserted.
        # The SQL goes through a file, not a pipe, so that a failure of the
        # generator is not hidden behind psql's exit status.
        for gen in seed_demo_66_whistleblowing.mjs; do
          g="$SEED_DIR/$gen"
          [ -f "$g" ] || continue
          GEN_SQL=$(mktemp)
          if ! node "$g" > "$GEN_SQL"; then
            SEED_FAILED=$((SEED_FAILED + 1))
            echo "WARNING: demo seed generator failed: $g" >&2
          elif ! ERR=$($PSQL -v ON_ERROR_STOP=1 -q -f "$GEN_SQL" 2>&1 >/dev/null); then
            SEED_FAILED=$((SEED_FAILED + 1))
            echo "WARNING: demo seed failed: $g" >&2
            echo "$ERR" >&2
          fi
          rm -f "$GEN_SQL"
        done
      fi
    else
      echo "Skipping demo data (SEED_DEMO_DATA != true)."
    fi
    echo "Seed complete ($SEED_FAILED failed)."
  fi
else
  echo "Skipping migrations (DATABASE_URL not set or psql not available)."
fi

# ─────────────────────────────────────────────────────────────────
# Start the application
# ─────────────────────────────────────────────────────────────────
echo "Starting ARCTOS on port ${PORT:-3000}..."
exec "$@"
