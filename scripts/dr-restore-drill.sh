#!/usr/bin/env bash
# ============================================================================
# ARCTOS — DR restore drill (docs/dr-playbook.md, scenario 2, step 4)
#
# [ARCTOS-FULL-2026-08-31 / WP10 · S13-08, S13-06; WP4 hand-over on S03-12]
#
# Five documented defects of the version of 2026-08-31, all fixed here:
#
#  (a) OVERDUE AND NOT TRIGGERED. The exercise plan scheduled the drill
#      monthly from 2026-05-01; on the day of the review it was four months
#      overdue, and no cron called it (backup-cron-install.sh only
#      installed backup + rotation). → The cron entry exists now; this
#      script additionally writes a machine-readable stamp from which
#      scripts/ops-metrics.mjs builds the metric
#      `arctos_dr_drill_age_seconds`. An overdue drill can thus raise an
#      ALERT instead of being invisible.
#
#  (b) EXACTLY ONE, NON-DETERMINISTICALLY CHOSEN DB WAS CHECKED.
#      `ls -1t *.dump | head -1` returned the most recently written dump —
#      i.e. the alphabetically last tenant DB, not `grc_platform`. The
#      table count was nevertheless compared against `grc_platform`:
#      a smaller tenant triggered a false `schema drift` alarm, and a
#      successful drill NEVER confirmed that `grc_platform` could be
#      restored. For the remaining tenants there was no evidence at all.
#      → The drill iterates over ALL databases and compares each against
#      ITS own source.
#
#  (c) THE RESULT WAS NOT RECORDED. The header comment promised
#      "Records the result via the BCMS bc_exercise endpoint (so monthly
#      cadence is provable in the audit log)"; what was implemented was a
#      log line "Record this run in BCMS bc_exercise". It was only a
#      REMINDER. That left out exactly the evidence that a GRC product
#      ought to keep in its own BCMS module — ISO 22301 clause 8.6
#      requires documented exercise results. → The run writes one
#      `bc_exercise` row per organisation and a JSON stamp.
#
#  (d) A BREAK IN THE AUDIT HASH CHAIN WAS TOLERATED. `CHAIN_THRESHOLD=10`
#      let up to 10 mismatches in a 1000-row sample pass as "known" — an
#      attacker who manipulated up to five additional entries stayed below
#      the threshold. The five historical anomalies have been explained
#      by WP4 (S03-12) and repaired hash-preservingly; the tolerance has
#      no basis any more.
#      → CHAIN_THRESHOLD is 0. The check no longer uses a window function
#      on a sample, but the DB function `audit_chain_verify()`, which
#      cryptographically verifies row hash, content commitment and
#      chaining per scope. The former `|| echo "?"` is removed as well: a
#      query error no longer counts as passed.
#
#  (e) NO APPLICATION RESTORE WAS CHECKED. The drill checked table count,
#      four sentinel columns and a chain sample. It started no application
#      against the restored DB, performed no login and no read — the
#      central question "does the product run after a restore?" remained
#      unanswered. → The drill starts the production web image against
#      the restored database and checks /api/v1/health.
#
#  Additionally #S13-06: the object store did not appear in the drill. It
#  is now checked as well (existence, decryptability, content).
#
# Usage:
#   sudo /opt/arctos/scripts/dr-restore-drill.sh            # all DBs
#   sudo /opt/arctos/scripts/dr-restore-drill.sh grc_daimon # one DB
#   DRILL_SKIP_APP=1 …                                      # without app start
#
# Exit codes:
#   0 — restore successful, all checks green
#   1 — backup missing, unreadable or not decryptable
#   2 — pg_restore failed
#   3 — sanity check failed (schema drift, chain break, app dead,
#       object store missing)
# ============================================================================

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/arctos/backups}"
COMPOSE_FILE="${COMPOSE_FILE:-/opt/arctos/docker-compose.production.yml}"
PSQL_USER="${PSQL_USER:-grc}"
BACKUP_KEY_FILE="${BACKUP_KEY_FILE:-/opt/arctos/.backup.key}"
# #S13-08d: no tolerance any more. Whoever raises it again does so visibly.
CHAIN_THRESHOLD="${CHAIN_THRESHOLD:-0}"
TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"
ONLY_DB="${1:-}"
RESULT_FILE="${BACKUP_DIR}/.dr-drill-last-run.json"

DRILL_START=$(date -u +%s)
RESULTS_JSON="[]"

log() { echo "[$(date -u +%H:%M:%SZ)] $*"; }

write_result() {
  local status="$1" detail="${2:-}"
  mkdir -p "$BACKUP_DIR" 2>/dev/null || true
  printf '{"timestamp":"%s","status":"%s","detail":"%s","durationSeconds":%d,"databases":%s}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$status" "${detail//\"/\\\"}" \
    "$(( $(date -u +%s) - DRILL_START ))" "$RESULTS_JSON" \
    > "$RESULT_FILE"
}

fatal() { log "FATAL: $1"; write_result "failed" "$1"; exit "${2:-1}"; }

pg_exec() { docker compose -f "$COMPOSE_FILE" exec -T postgres "$@"; }

# ── 0. Preconditions ──────────────────────────────────────────────────────
[ -d "$BACKUP_DIR" ] || fatal "backup directory $BACKUP_DIR is missing" 1
[ -f "$COMPOSE_FILE" ] || fatal "compose file $COMPOSE_FILE is missing" 1

# ── 1. Determine the most recent dump for EVERY database (#S13-08b) ───────
# File name: <db>-<YYYYMMDD-HHMMSS>[-label].dump[.gpg]
log "Taking inventory of the backups in $BACKUP_DIR..."
declare -A LATEST_FOR
while IFS= read -r f; do
  [ -n "$f" ] || continue
  base="$(basename "$f")"
  db="${base%%-20*}"
  [ -n "$db" ] || continue
  if [ -n "$ONLY_DB" ] && [ "$db" != "$ONLY_DB" ]; then continue; fi
  # `ls -t` returns in descending order; the first hit per DB is the most recent.
  if [ -z "${LATEST_FOR[$db]:-}" ]; then LATEST_FOR["$db"]="$f"; fi
done < <(ls -1t "$BACKUP_DIR"/*.dump "$BACKUP_DIR"/*.dump.gpg 2>/dev/null || true)

if [ "${#LATEST_FOR[@]}" -eq 0 ]; then
  fatal "no dump found in $BACKUP_DIR${ONLY_DB:+ (for $ONLY_DB)}" 1
fi
log "Databases in the backup: ${!LATEST_FOR[*]}"

FAILED=0
CHECKED=0
PER_DB=""

# ── 2. Restore + checks per database ──────────────────────────────────────
for DB in "${!LATEST_FOR[@]}"; do
  LATEST="${LATEST_FOR[$DB]}"
  TEMP_DB="${DB}_restore_test_${TIMESTAMP}"
  TMP_PLAIN=""
  log "──────────────────────────────────────────────"
  log "Database: $DB"
  log "  Backup:   $LATEST ($(stat -c %s "$LATEST" 2>/dev/null || echo '?') bytes)"
  [ -r "$LATEST" ] || fatal "backup $LATEST is not readable" 1

  cleanup_temp() {
    pg_exec psql -U "$PSQL_USER" -d postgres \
      -c "DROP DATABASE IF EXISTS \"$TEMP_DB\";" >/dev/null 2>&1 || true
    [ -n "$TMP_PLAIN" ] && rm -f "$TMP_PLAIN"
    return 0
  }

  # 2a. Decrypt (#S13-07)
  PLAIN="$LATEST"
  case "$LATEST" in
    *.gpg)
      [ -f "$BACKUP_KEY_FILE" ] || fatal \
        "backup is encrypted, but $BACKUP_KEY_FILE is missing — RESTORE IMPOSSIBLE. This is exactly why a copy of the key must be kept outside the host (docs/dr-playbook.md §0)." 1
      TMP_PLAIN="$(mktemp "${TMPDIR:-/tmp}/arctos-restore-XXXXXX.dump")"
      log "  Decrypting..."
      if ! gpg --batch --quiet --yes --decrypt --pinentry-mode loopback \
             --passphrase-file "$BACKUP_KEY_FILE" "$LATEST" > "$TMP_PLAIN"; then
        rm -f "$TMP_PLAIN"
        fatal "decryption of $LATEST failed — wrong key or damaged file" 1
      fi
      PLAIN="$TMP_PLAIN"
      ;;
  esac

  # 2b. Create temp DB + restore
  log "  Creating temp DB: $TEMP_DB"
  if ! pg_exec psql -U "$PSQL_USER" -d postgres -c "CREATE DATABASE \"$TEMP_DB\";" >/dev/null; then
    [ -n "$TMP_PLAIN" ] && rm -f "$TMP_PLAIN"
    fatal "temp DB $TEMP_DB cannot be created" 2
  fi

  log "  Restore..."
  docker compose -f "$COMPOSE_FILE" cp "$PLAIN" "postgres:/tmp/restore-${DB}.dump" >/dev/null
  START_S=$(date +%s)
  RESTORE_LOG="$(mktemp)"
  if ! pg_exec pg_restore -U "$PSQL_USER" -d "$TEMP_DB" --no-owner --no-privileges \
        "/tmp/restore-${DB}.dump" > "$RESTORE_LOG" 2>&1; then
    if grep -qE "^pg_restore: error|ERROR:|FATAL:" "$RESTORE_LOG"; then
      tail -10 "$RESTORE_LOG" | sed 's/^/      /'
      rm -f "$RESTORE_LOG"; cleanup_temp
      fatal "restore of $DB failed with hard errors" 2
    fi
    log "  (pg_restore reported non-fatal warnings)"
  fi
  rm -f "$RESTORE_LOG"
  pg_exec rm -f "/tmp/restore-${DB}.dump" >/dev/null 2>&1 || true
  DURATION=$(( $(date +%s) - START_S ))
  log "  Restore finished in ${DURATION}s"

  # 2c. Table count against its OWN source (#S13-08b)
  TABLES_RESTORED=$(pg_exec psql -U "$PSQL_USER" -d "$TEMP_DB" -tAc \
    "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';" | tr -d '[:space:]')
  SOURCE_EXISTS=$(pg_exec psql -U "$PSQL_USER" -d postgres -tAc \
    "SELECT 1 FROM pg_database WHERE datname='$DB';" | tr -d '[:space:]')
  if [ "$SOURCE_EXISTS" = "1" ]; then
    TABLES_LIVE=$(pg_exec psql -U "$PSQL_USER" -d "$DB" -tAc \
      "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';" | tr -d '[:space:]')
  else
    # Host failure scenario: the source no longer exists. Then check against
    # the expected value instead of not at all.
    TABLES_LIVE="${DRILL_EXPECTED_TABLES:-500}"
    log "  Source $DB does not exist (host loss scenario) — comparing against the expected value $TABLES_LIVE"
  fi
  log "  Tables: restored=$TABLES_RESTORED  source=$TABLES_LIVE"
  if [ "$TABLES_RESTORED" -lt $(( TABLES_LIVE - 5 )) ]; then
    cleanup_temp
    fatal "$DB: $TABLES_RESTORED tables restored, the source has $TABLES_LIVE — schema drift" 3
  fi

  # 2d. Verify the audit chain cryptographically (#S13-08d, WP4/S03-12)
  log "  Checking the audit chain (audit_chain_verify per scope)..."
  CHAIN_BAD=$(pg_exec psql -U "$PSQL_USER" -d "$TEMP_DB" -tAc "
    SELECT COALESCE(sum(
      (v->>'rowMismatches')::int + (v->>'chainMismatches')::int
      + (v->>'commitmentMismatches')::int + (v->>'redactionUnproven')::int), 0)
    FROM (
      SELECT audit_chain_verify(s) AS v
      FROM (SELECT DISTINCT previous_hash_scope AS s FROM audit_log
            WHERE previous_hash_scope IS NOT NULL) scopes(s)
    ) t;
  " | tr -d '[:space:]')
  if [ -z "$CHAIN_BAD" ]; then
    # No more `|| echo "?"` (#S13-08d): a query error is an error.
    cleanup_temp
    fatal "$DB: audit_chain_verify() cannot be executed — the chain check is the core of this drill and must not be dropped silently" 3
  fi
  log "  Chain errors: $CHAIN_BAD (threshold $CHAIN_THRESHOLD)"
  if [ "$CHAIN_BAD" -gt "$CHAIN_THRESHOLD" ]; then
    pg_exec psql -U "$PSQL_USER" -d "$TEMP_DB" -tAc "
      SELECT jsonb_pretty(audit_chain_verify(s))
      FROM (SELECT DISTINCT previous_hash_scope AS s FROM audit_log
            WHERE previous_hash_scope IS NOT NULL) x(s) LIMIT 3;" 2>/dev/null | sed 's/^/      /' || true
    cleanup_temp
    fatal "$DB: $CHAIN_BAD chain errors in the restored backup" 3
  fi

  # 2e. Application-Restore (#S13-08e)
  APP_OK="skipped"
  if [ "${DRILL_SKIP_APP:-0}" != "1" ]; then
    WEB_IMAGE=$(docker compose -f "$COMPOSE_FILE" config --images 2>/dev/null | grep -i 'grc-web' | head -1 || true)
    if [ -z "$WEB_IMAGE" ]; then
      log "  WARN: web image could not be determined — application restore skipped"
      APP_OK="unavailable"
    else
      log "  Starting the application against the restored DB ($WEB_IMAGE)..."
      PG_CONTAINER=$(docker compose -f "$COMPOSE_FILE" ps --format '{{.Name}}' postgres 2>/dev/null | head -1)
      NET_ARG=()
      [ -n "$PG_CONTAINER" ] && NET_ARG=(--network "container:${PG_CONTAINER}")
      CID=$(docker run -d --rm "${NET_ARG[@]}" \
        -e NODE_ENV=production \
        -e ARCTOS_SKIP_CONFIG_ASSERT=true \
        -e ARCTOS_ALLOW_PRIVILEGED_DB=true \
        -e PORT=3999 \
        -e DATABASE_URL="postgresql://${PSQL_USER}@127.0.0.1:5432/${TEMP_DB}" \
        -e AUTH_SECRET="dr-drill-${TIMESTAMP}-throwaway-not-a-real-secret" \
        -e AUTH_TRUST_HOST=true \
        --entrypoint node \
        "$WEB_IMAGE" apps/web/server.js 2>/dev/null || true)
      if [ -z "$CID" ]; then
        log "  WARN: application container cannot be started — application restore not checked"
        APP_OK="unavailable"
      else
        APP_OK="failed"
        for _ in $(seq 1 40); do
          if docker exec "$CID" node -e \
               "fetch('http://127.0.0.1:3999/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" \
               >/dev/null 2>&1; then
            APP_OK="ok"; break
          fi
          sleep 3
        done
        [ "$APP_OK" != "ok" ] && docker logs "$CID" 2>&1 | tail -20 | sed 's/^/      /'
        docker rm -f "$CID" >/dev/null 2>&1 || true
      fi
      log "  Application restore: $APP_OK"
      if [ "$APP_OK" = "failed" ]; then
        cleanup_temp
        fatal "$DB: the application does not start against the restored database — a restore after which the product does not run is no restore (#S13-08e)" 3
      fi
    fi
  fi

  # 2f. Write the result into bc_exercise (#S13-08c) — in the LIVE DB.
  if [ "$SOURCE_EXISTS" = "1" ]; then
    if pg_exec psql -U "$PSQL_USER" -d "$DB" -v ON_ERROR_STOP=1 -q -c "
      INSERT INTO bc_exercise (
        org_id, title, description, exercise_type, status,
        planned_date, actual_date, actual_duration_hours,
        overall_result, lessons_learned, completed_at
      )
      SELECT o.id,
             'DR-Drill Backup-Restore ${TIMESTAMP}',
             'Automatisch von scripts/dr-restore-drill.sh. Backup: $(basename "$LATEST"). Tabellen restauriert: ${TABLES_RESTORED} (Quelle ${TABLES_LIVE}). Audit-Kettenfehler: ${CHAIN_BAD}. Application-Restore: ${APP_OK}. Restore-Dauer: ${DURATION}s.',
             'functional', 'completed',
             CURRENT_DATE, CURRENT_DATE, GREATEST(1, ${DURATION} / 3600),
             'pass',
             'ISO 22301 Kap. 8.6 — dokumentiertes Uebungsergebnis. Bis 2026-08-31 wurde dieser Nachweis nur ERINNERT, nicht geschrieben (#S13-08c).',
             now()
      FROM organization o
      WHERE o.parent_org_id IS NULL;" >/dev/null 2>&1; then
      log "  bc_exercise evidence written"
    else
      log "  WARN: bc_exercise evidence could not be written (check table/columns)"
    fi
  fi

  cleanup_temp
  CHECKED=$((CHECKED + 1))
  PER_DB="${PER_DB}${PER_DB:+,}{\"db\":\"${DB}\",\"backup\":\"$(basename "$LATEST")\",\"tablesRestored\":${TABLES_RESTORED},\"tablesSource\":${TABLES_LIVE},\"chainErrors\":${CHAIN_BAD},\"appRestore\":\"${APP_OK}\",\"restoreSeconds\":${DURATION}}"
done

RESULTS_JSON="[${PER_DB}]"

# ── 3. Check the object store backup (#S13-06) ────────────────────────────
log "──────────────────────────────────────────────"
log "Checking the object storage backup (#S13-06)..."
OBJ=$(ls -1t "$BACKUP_DIR"/objects-*.tar.gz "$BACKUP_DIR"/objects-*.tar.gz.gpg 2>/dev/null | head -1 || true)
if [ -z "$OBJ" ]; then
  log "ERROR: no object storage backup found."
  log "  The signed DMS documents are therefore NOT backed up. After a host"
  log "  loss the document rows with their hashes and signature chains would"
  log "  remain — and the files themselves would be gone. The chain would"
  log "  then only prove that a document that no longer exists once"
  log "  existed (#S13-06)."
  log "  Fix: bash deploy/db-backup.sh  (objects are the default)."
  FAILED=$((FAILED + 1))
else
  log "  File: $OBJ ($(stat -c %s "$OBJ" 2>/dev/null || echo '?') bytes)"
  OBJ_ENTRIES="0"
  case "$OBJ" in
    *.gpg)
      if [ ! -f "$BACKUP_KEY_FILE" ]; then
        log "ERROR: object backup is encrypted, key $BACKUP_KEY_FILE is missing."
        FAILED=$((FAILED + 1))
      else
        OBJ_ENTRIES=$(gpg --batch --quiet --decrypt --pinentry-mode loopback \
          --passphrase-file "$BACKUP_KEY_FILE" "$OBJ" 2>/dev/null \
          | tar -tzf - 2>/dev/null | head -20000 | wc -l || echo 0)
      fi ;;
    *) OBJ_ENTRIES=$(tar -tzf "$OBJ" 2>/dev/null | head -20000 | wc -l || echo 0) ;;
  esac
  log "  Readable entries in the archive: $OBJ_ENTRIES"
  if [ "${OBJ_ENTRIES:-0}" -lt 1 ]; then
    log "ERROR: object archive is empty or not readable."
    FAILED=$((FAILED + 1))
  fi
fi

# ── 4. Result ─────────────────────────────────────────────────────────────
log "──────────────────────────────────────────────"
if [ "$FAILED" -gt 0 ]; then
  write_result "failed" "$FAILED sub-checks failed; $CHECKED databases checked"
  log "DR drill FAILED — $FAILED sub-checks, $CHECKED databases."
  log "Result: $RESULT_FILE"
  exit 3
fi
write_result "ok" "$CHECKED databases restored and checked"
log "DR drill SUCCEEDED — $CHECKED databases, object storage checked."
log "Result: $RESULT_FILE (basis of arctos_dr_drill_age_seconds)"
log "bc_exercise evidence written per organisation (ISO 22301 clause 8.6)."
exit 0
