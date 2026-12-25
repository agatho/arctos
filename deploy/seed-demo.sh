#!/bin/bash
# ============================================================================
# ARCTOS — seed-demo.sh   (OP-434)
#
# Puts the demo data set into one database of a production-mode instance and
# gives every demo login a fresh random password.
#
# Why a script of its own: the entrypoint seeds demo data only with
# SEED_DEMO_DATA=true and ALLOW_DEMO_SEED_IN_PROD=true, while
# scripts/assert-runtime-config.mjs refuses to start web or worker as soon as
# either is set (#SEC-F04, #S13-09e). In production that entrypoint branch can
# never run; setting the flags only stops the application. This script runs
# the same files in the same order out of band, so the flags stay off.
#
# The demo seeds create accounts whose passwords are published in the
# repository. On an instance reachable from the internet those must not stay
# valid, so step 3 replaces each one with a random password and prints the
# list ONCE. Store it; it is not kept anywhere else.
#
# Usage:
#   bash deploy/seed-demo.sh <database>                 # seeds + rotation
#   bash deploy/seed-demo.sh <database> --rotate-only   # rotation only
#
# Needs: docker compose access to the postgres service (docker group).
# ============================================================================
set -euo pipefail

DB="${1:?Usage: bash deploy/seed-demo.sh <database> [--rotate-only]}"
MODE="${2:-}"
ROOT=/opt/arctos
COMPOSE_FILE="${COMPOSE_FILE:-$ROOT/docker-compose.production.yml}"
SQL_DIR="$ROOT/packages/db/sql"
PSQL=(docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U grc -d "$DB")

if [ "$MODE" != "--rotate-only" ]; then
  echo "[1/3] Catalog and reference seeds..."
  FAILED=0
  for f in "$SQL_DIR"/seed_catalog_*.sql "$SQL_DIR"/seed_fachliche_stammdaten.sql "$SQL_DIR"/seed_cross_framework_mappings*.sql; do
    [ -f "$f" ] || continue
    if ! ERR=$("${PSQL[@]}" -v ON_ERROR_STOP=1 -q -f /dev/stdin < "$f" 2>&1 >/dev/null); then
      FAILED=$((FAILED + 1)); echo "  FAILED: $(basename "$f")"; echo "$ERR" | head -3 | sed 's/^/    /'
    fi
  done

  echo "[2/3] Demo seeds (order from demo-seed-order.txt, as in docker-entrypoint.sh)..."
  [ -f "$SQL_DIR/demo-seed-order.txt" ] || { echo "ERROR: $SQL_DIR/demo-seed-order.txt is missing"; exit 1; }
  for name in $(tr -d '\r' < "$SQL_DIR/demo-seed-order.txt" | grep -v -e '^#' -e '^$') \
              seed_demo_13_programmes.sql seed_demo_14_july_features.sql; do
    case "$name" in
      seed_catalog_*|seed_cross_framework_mappings*|seed_fachliche_stammdaten.sql) continue ;;
    esac
    f="$SQL_DIR/$name"
    [ -f "$f" ] || { echo "  missing: $name"; continue; }
    if ! ERR=$("${PSQL[@]}" -v ON_ERROR_STOP=1 -q -f /dev/stdin < "$f" 2>&1 >/dev/null); then
      FAILED=$((FAILED + 1)); echo "  FAILED: $name"; echo "$ERR" | head -3 | sed 's/^/    /'
    fi
  done
  echo "  Seed complete ($FAILED failed)."
fi

echo "[3/3] New random passwords for the demo logins (shown once):"
# The four domains the demo seeds and the RBAC migrations use (see 0480).
"${PSQL[@]}" -At -v ON_ERROR_STOP=1 </dev/null -c "
  WITH pw AS (
    SELECT id, email, translate(encode(gen_random_bytes(15), 'base64'), '+/', '-_') AS p
    FROM \"user\"
    WHERE is_active AND deleted_at IS NULL
      AND (email LIKE '%@arctos.dev' OR email LIKE '%@arctistx.test'
           OR email LIKE '%@meridian.test' OR email LIKE '%@arctos.test')
  ), upd AS (
    UPDATE \"user\" u
       SET password_hash = crypt(pw.p, gen_salt('bf', 12)),
           failed_login_attempts = 0, locked_until = NULL
      FROM pw WHERE u.id = pw.id
    RETURNING u.email, pw.p
  )
  SELECT email || '=' || p FROM upd ORDER BY 1;" | sed 's/^/  /'
