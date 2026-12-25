#!/usr/bin/env bash
# ============================================================================
# ARCTOS — rollback (image and/or database)
#
# [ARCTOS-FULL-2026-08-31 / WP10 · S13-05]
#
# WHY THIS SCRIPT EXISTS
#
# Before this audit a rollback path existed only on paper, and
# ALL THREE documented commands were wrong:
#
#  (a) `docs/dr-playbook.md:43-44` recommended
#          ARCTOS_IMAGE_TAG=vX.Y.Z docker compose up -d
#      But the Compose file reads `${IMAGE_TAG:-latest}` (line 173), not
#      `ARCTOS_IMAGE_TAG`. The command ran through WITHOUT AN ERROR MESSAGE
#      and started `:latest` again — i.e. exactly the broken image. A
#      rollback that silently does nothing is, during an incident, the most
#      dangerous class of documentation error.
#
#  (b) There was no previous image on the host at all.
#      `update-all.sh` BUILDS the images locally and in doing so overwrites
#      the tag that `image:` points to. A SHA-tagged previous image existed
#      only in GHCR and was never pulled on the host. Even with the
#      right variable the rollback would have been a network pull whose
#      existence nobody had checked.
#      → `update-all.sh` now tags the running state BEFORE the build as
#        `arctos-rollback/grc-<svc>:<old-sha>`. This script uses exactly
#        these tags and otherwise falls back to GHCR.
#
#  (c) `docs/RELEASE_RUNBOOK.md:168-171` recommended
#          psql -U grc -d grc_platform -f /opt/arctos/backups/db-<timestamp>.sql
#      But `db-backup.sh` produces `<db>-<YYYYMMDD-HHMMSS>[-label].dump`
#      (or `.dump.gpg`) — wrong prefix, wrong extension, and a
#      `psql -f` of a plain dump OVER an existing database is not a
#      rollback but produces hundreds of `duplicate key` errors. The correct
#      way is DROP + CREATE + pg_restore.
#
#  (d) `RELEASE_RUNBOOK.md:165` edited `docker-compose.yml` and replaced
#      an `@sha256:` digest — the production Compose file is called
#      `docker-compose.production.yml` and contains no digest.
#
#  (e) `dr-playbook.md:80` called `offsite-sync.sh --download latest`; the
#      script evaluated no argument (now fixed, see there).
#
# USAGE
#
#   sudo bash deploy/rollback.sh --list
#       Shows the available rollback images and backups.
#
#   sudo bash deploy/rollback.sh --image <sha|tag>
#       Restarts web+worker with the given image and waits for
#       "healthy". The DATABASE stays untouched — migrations run
#       forward. This is the normal case.
#
#   sudo bash deploy/rollback.sh --db <backup-file> [--db-name grc_platform]
#       DROP + CREATE + pg_restore. DATA LOSS from the backup point in time.
#       Requires a typed confirmation.
#
#   sudo bash deploy/rollback.sh --full <sha> <backup-file>
#       Both, in the right order (stop the app first, then the DB,
#       then start the old image).
# ============================================================================

set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-/opt/arctos/docker-compose.production.yml}"
BACKUP_DIR="${BACKUP_DIR:-/opt/arctos/backups}"
BACKUP_KEY_FILE="${BACKUP_KEY_FILE:-/opt/arctos/.backup.key}"
DEPLOY_LOG="${DEPLOY_LOG:-/opt/arctos/deploy-history.jsonl}"
PSQL_USER="${PSQL_USER:-grc}"

MODE=""
IMAGE_REF=""
DB_FILE=""
DB_NAME="grc_platform"

usage() { sed -n '1,70p' "$0" | sed 's/^# \{0,1\}//'; }

while [ $# -gt 0 ]; do
  case "$1" in
    --list)    MODE="list" ;;
    --image)   MODE="image"; IMAGE_REF="${2:?--image needs a SHA or tag}"; shift ;;
    --db)      MODE="db";    DB_FILE="${2:?--db needs a backup file}"; shift ;;
    --db-name) DB_NAME="${2:?--db-name needs a database name}"; shift ;;
    --full)    MODE="full";  IMAGE_REF="${2:?--full needs a SHA and a backup}"; DB_FILE="${3:?--full needs a SHA and a backup}"; shift 2 ;;
    --help|-h) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage; exit 1 ;;
  esac
  shift
done
[ -n "$MODE" ] || { usage; exit 1; }

record() {
  printf '{"timestamp":"%s","event":"rollback","mode":"%s","image":"%s","backup":"%s","db":"%s","operator":"%s","result":"%s"}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$MODE" "${IMAGE_REF:-}" "${DB_FILE:-}" "$DB_NAME" \
    "${SUDO_USER:-${USER:-unknown}}" "$1" >> "$DEPLOY_LOG" 2>/dev/null || true
}

pg_exec() { docker compose -f "$COMPOSE_FILE" exec -T postgres "$@"; }

wait_healthy() {
  local svc="$1" timeout="${2:-300}" waited=0 cid state health
  cid=$(docker compose -f "$COMPOSE_FILE" ps -q "$svc" 2>/dev/null | head -1)
  [ -n "$cid" ] || { echo "  ERROR: no container for '$svc'."; return 1; }
  while [ "$waited" -lt "$timeout" ]; do
    state=$(docker inspect -f '{{.State.Status}}' "$cid" 2>/dev/null || echo unknown)
    health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null || echo none)
    case "$state:$health" in
      running:healthy) echo "  $svc: healthy after ${waited}s"; return 0 ;;
      running:none)    [ "$waited" -ge 30 ] && { echo "  $svc: running (image without HEALTHCHECK)"; return 0; } ;;
      exited:*|dead:*) echo "  $svc: '$state'"; return 1 ;;
      *:unhealthy)     echo "  $svc: unhealthy"; return 1 ;;
    esac
    sleep 5; waited=$((waited + 5))
  done
  echo "  $svc: timed out ($state/$health)"; return 1
}

# ── --list ────────────────────────────────────────────────────────────────
if [ "$MODE" = "list" ]; then
  echo "============================================="
  echo "  Available rollback targets"
  echo "============================================="
  echo ""
  echo "IMAGES (local, saved by update-all.sh before the build):"
  docker images --filter "reference=arctos-rollback/*" \
    --format '  {{.Repository}}:{{.Tag}}   ({{.CreatedSince}}, {{.Size}})' 2>/dev/null \
    | sort || echo "  (none)"
  echo ""
  echo "IMAGES (GHCR, by SHA — must be pulled first):"
  REPO=$(git -C /opt/arctos remote get-url origin 2>/dev/null | sed -E 's#.*github.com[:/]([^/]+/[^/.]+)(\.git)?#\1#' || true)
  if [ -n "$REPO" ]; then
    echo "  ghcr.io/${REPO}/grc-web:<commit-sha>"
    echo "  ghcr.io/${REPO}/grc-worker:<commit-sha>"
    echo "  (tags: gh api /users/.../packages/container/... or the GHCR UI)"
  else
    echo "  (repository could not be determined)"
  fi
  echo ""
  echo "BACKUPS in $BACKUP_DIR (newest first):"
  ls -1t "$BACKUP_DIR"/*.dump "$BACKUP_DIR"/*.dump.gpg 2>/dev/null | head -20 \
    | while read -r f; do
        printf '  %-70s %s\n' "$(basename "$f")" "$(date -u -r "$f" +%Y-%m-%dT%H:%MZ 2>/dev/null || echo '?')"
      done || echo "  (none)"
  echo ""
  echo "OBJECT STORAGE BACKUPS (#S13-06):"
  ls -1t "$BACKUP_DIR"/objects-*.tar.gz* 2>/dev/null | head -5 \
    | while read -r f; do printf '  %s\n' "$(basename "$f")"; done || echo "  (none)"
  echo ""
  echo "DEPLOY LOG (last 5):"
  tail -5 "$DEPLOY_LOG" 2>/dev/null | sed 's/^/  /' || echo "  (none)"
  echo ""
  echo "Next step:"
  echo "  sudo bash $0 --image <tag-or-sha>"
  echo "  sudo bash $0 --db <backup-file>"
  exit 0
fi

# ── --image ───────────────────────────────────────────────────────────────
rollback_image() {
  local ref="$1"
  echo "[Image rollback] target: $ref"

  local web_img="" worker_img=""
  if docker image inspect "arctos-rollback/grc-web:${ref}" >/dev/null 2>&1; then
    web_img="arctos-rollback/grc-web:${ref}"
    worker_img="arctos-rollback/grc-worker:${ref}"
    echo "  Local rollback images found."
  else
    local repo
    repo=$(git -C /opt/arctos remote get-url origin 2>/dev/null | sed -E 's#.*github.com[:/]([^/]+/[^/.]+)(\.git)?#\1#' || true)
    [ -n "$repo" ] || { echo "  ERROR: neither a local rollback image nor the GHCR repo could be determined."; return 1; }
    web_img="ghcr.io/${repo}/grc-web:${ref}"
    worker_img="ghcr.io/${repo}/grc-worker:${ref}"
    echo "  No local image — trying GHCR: $web_img"
    # #S13-05b: EXISTENCE is checked before the running containers are
    # touched. The old documented path had never done that.
    docker pull "$web_img"    >/dev/null 2>&1 || { echo "  ERROR: $web_img cannot be pulled."; return 1; }
    docker pull "$worker_img" >/dev/null 2>&1 || { echo "  ERROR: $worker_img cannot be pulled."; return 1; }
  fi

  # ── What is actually in this image? (#OP-272) ─────────────────────────
  #
  # On 2026-09-14 an automatic rollback started `arctos-rollback/grc-web:
  # 7b9c3604e2bc`. The tag named the checkout at the time; the image itself
  # had been built on 2026-07-28. Its entrypoint predated the migration
  # ledger (f6eafc23, 2026-09-01) and therefore replayed its entire migration
  # directory (0000–0381) on start, errors ignored, against a database that
  # was already at 0479. That re-enabled `reporting_bypass` policies, put
  # ~130 superseded policies back next to the current ones, reverted
  # `audit_trigger()` and the tombstone functions, switched RLS off on the
  # five log tables — and the RLS guard's repair of those tables broke every
  # login. Nothing here looked at what the image contained.
  #
  # Checked BEFORE any container is touched:
  local img_created img_sha has_ledger=0
  img_created=$(docker image inspect "$web_img" --format '{{.Created}}' 2>/dev/null || true)
  img_sha=$(docker image inspect "$web_img" \
              --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null \
            | sed -n 's/^NEXT_PUBLIC_GIT_SHA=//p' | head -1 || true)
  echo "  Image built: ${img_created:-unknown}, embedded revision: ${img_sha:-unknown}"
  if [[ "$ref" =~ ^[0-9a-f]{7,40}$ ]] && [ -n "$img_sha" ] && [ "$img_sha" != "unknown" ] \
     && [ "${img_sha:0:${#ref}}" != "$ref" ]; then
    echo "  WARNING: the tag says $ref, but the image was built from ${img_sha:0:12}."
  fi

  # An entrypoint without the ledger replays ALL of its migrations on every
  # start and does not know SKIP_MIGRATIONS either (both arrived together in
  # f6eafc23). No environment variable can make such an image safe, so it is
  # refused. A failed probe (no shell, no entrypoint file) counts as "no
  # ledger" — fail closed.
  if docker run --rm --entrypoint sh "$web_img" \
       -c 'grep -q _arctos_migrations /app/docker-entrypoint.sh' </dev/null >/dev/null 2>&1; then
    has_ledger=1
  fi
  if [ "$has_ledger" != "1" ]; then
    if [ "${ARCTOS_ALLOW_PRELEDGER_ROLLBACK:-false}" != "true" ]; then
      echo "  REFUSED: $web_img predates the migration ledger (2026-09-01)."
      echo "  Starting it would replay its whole migration directory against the"
      echo "  CURRENT database and revert security-relevant schema (OP-272)."
      echo "  Pick a newer rollback image (sudo bash $0 --list), or restore a"
      echo "  database backup together with a matching image (--full)."
      echo "  Override only with a restored matching database:"
      echo "    ARCTOS_ALLOW_PRELEDGER_ROLLBACK=true"
      return 1
    fi
    echo "  ARCTOS_ALLOW_PRELEDGER_ROLLBACK=true — starting a pre-ledger image on explicit instruction."
  fi

  # `image:` in the Compose file points to a moving tag. The reliable
  # way is to tag the target image AS that tag and recreate —
  # that makes the rollback independent of which variable the Compose file
  # happens to read (that was the core of #S13-05a).
  local target_web target_worker
  target_web=$(docker compose -f "$COMPOSE_FILE" config --images 2>/dev/null | grep -i 'grc-web' | head -1)
  target_worker=$(docker compose -f "$COMPOSE_FILE" config --images 2>/dev/null | grep -i 'grc-worker' | head -1)
  [ -n "$target_web" ] || { echo "  ERROR: target image name for 'web' not readable from the compose file."; return 1; }

  echo "  $web_img    -> $target_web"
  echo "  $worker_img -> ${target_worker:-<no worker image>}"
  docker tag "$web_img" "$target_web"
  [ -n "$target_worker" ] && docker tag "$worker_img" "$target_worker"

  # [OP-272] The database is always newer than a rolled-back image — migrations
  # run forward, the database is not rolled back. The old image must therefore
  # never migrate. docker-compose.production.yml passes SKIP_MIGRATIONS into
  # the web container; the next regular deploy recreates the container without
  # it.
  SKIP_MIGRATIONS=true docker compose -f "$COMPOSE_FILE" up -d --force-recreate --no-build web worker 2>&1 | tail -5

  local failed=0
  for svc in web worker; do
    wait_healthy "$svc" 300 || failed=1
  done
  if [ "$failed" = "1" ]; then
    echo "  ERROR: the rolled-back containers are not healthy."
    docker compose -f "$COMPOSE_FILE" logs --tail=40 web worker 2>&1 | sed 's/^/    /'
    return 1
  fi
  echo "  Image rollback succeeded."
  return 0
}

# ── --db ──────────────────────────────────────────────────────────────────
rollback_db() {
  local file="$1" db="$2"
  [ -f "$file" ] || file="$BACKUP_DIR/$file"
  [ -f "$file" ] || { echo "ERROR: backup file not found: $1"; return 1; }

  cat <<EOF

  ############################################################
  #  DATABASE ROLLBACK — DATA LOSS
  #
  #  Database:    $db
  #  Backup:      $(basename "$file")
  #  Taken at:    $(date -u -r "$file" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || echo '?')
  #
  #  Everything written AFTER this point in time is gone afterwards —
  #  including audit log entries and DMS metadata. The FILES in the
  #  object store are NOT rolled back; a document uploaded after the
  #  backup stays as a file without any database row pointing to it.
  #
  #  A DB rollback is the EXCEPTION. The normal case is the
  #  image rollback (--image); migrations run forwards.
  ############################################################

EOF
  printf "  To confirm, type exactly 'ROLLBACK %s': " "$db"
  read -r CONFIRM
  if [ "$CONFIRM" != "ROLLBACK $db" ]; then
    echo "  Aborted."
    return 1
  fi

  local plain="$file" tmp=""
  case "$file" in
    *.gpg)
      [ -f "$BACKUP_KEY_FILE" ] || { echo "ERROR: $BACKUP_KEY_FILE is missing — backup cannot be decrypted."; return 1; }
      tmp="$(mktemp "${TMPDIR:-/tmp}/arctos-rollback-XXXXXX.dump")"
      echo "  Decrypting..."
      gpg --batch --quiet --yes --decrypt --pinentry-mode loopback \
          --passphrase-file "$BACKUP_KEY_FILE" "$file" > "$tmp" \
        || { rm -f "$tmp"; echo "ERROR: decryption failed."; return 1; }
      plain="$tmp" ;;
  esac

  echo "  Stopping the application (web, worker + tenant containers)..."
  docker compose -f "$COMPOSE_FILE" stop web worker 2>&1 | tail -3 || true

  echo "  Creating a safety copy of the CURRENT state..."
  bash /opt/arctos/deploy/db-backup.sh "$db" 2>&1 | sed 's/^/    /' || \
    echo "    WARNING: safety copy failed — continue the rollback anyway? (Ctrl-C to abort, 10 s)" && sleep 10

  echo "  DROP + CREATE $db ..."
  pg_exec psql -U "$PSQL_USER" -d postgres -c \
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$db' AND pid <> pg_backend_pid();" >/dev/null 2>&1 || true
  pg_exec psql -U "$PSQL_USER" -d postgres -c "DROP DATABASE IF EXISTS \"$db\";" \
    || { [ -n "$tmp" ] && rm -f "$tmp"; echo "ERROR: DROP DATABASE failed."; return 1; }
  pg_exec psql -U "$PSQL_USER" -d postgres -c "CREATE DATABASE \"$db\" OWNER $PSQL_USER;" \
    || { [ -n "$tmp" ] && rm -f "$tmp"; echo "ERROR: CREATE DATABASE failed."; return 1; }

  echo "  pg_restore..."
  docker compose -f "$COMPOSE_FILE" cp "$plain" postgres:/tmp/rollback.dump >/dev/null
  # [OP-316] This comment used to claim `--disable-triggers` was here because
  # of the circular foreign keys in TimescaleDB's metadata. It is not: the
  # option takes effect only for a `--data-only` restore (PostgreSQL docs), and
  # this is a full one. It is kept because it is harmless, not because it
  # protects anything.
  #
  # Measured on 2026-10-14 against a database built from all 444 migrations,
  # running this exact sequence (DROP, CREATE, pg_restore with these flags):
  # exit 0, zero pg_restore errors, 621 public tables and every row back.
  # Wrapping it in timescaledb_pre_restore()/timescaledb_post_restore() --
  # which TimescaleDB documents around a restore -- gave an identical result,
  # because this schema has no hypertables and no continuous aggregates
  # (migrations 0136 and 0153 called create_hypertable(); S09-18 removed both
  # over TS103). That wrapping is therefore deliberately NOT added: it buys
  # nothing here and adds a failure mode this path does not have, since
  # pre_restore leaves the database unusable until post_restore runs, and a
  # rollback is already the situation where pg_restore might die.
  #
  # packages/db/tests/integration/restore-path-assumptions.test.ts fails the
  # day a migration adds a hypertable, which is when this has to change.
  if ! pg_exec pg_restore -U "$PSQL_USER" -d "$db" --no-owner --no-privileges \
        --disable-triggers /tmp/rollback.dump 2>&1 | tail -20; then
    echo "  WARNING: pg_restore reported errors — please check above."
  fi
  pg_exec rm -f /tmp/rollback.dump >/dev/null 2>&1 || true
  [ -n "$tmp" ] && rm -f "$tmp"

  echo "  Re-granting the runtime roles (new DB = new objects)..."
  local app_pw worker_pw
  app_pw=$(grep -E '^GRC_APP_PASSWORD=' /opt/arctos/.env 2>/dev/null | head -1 | cut -d= -f2-)
  worker_pw=$(grep -E '^GRC_WORKER_PASSWORD=' /opt/arctos/.env 2>/dev/null | head -1 | cut -d= -f2-)
  GRC_APP_PASSWORD="$app_pw" GRC_WORKER_PASSWORD="$worker_pw" COMPOSE_FILE="$COMPOSE_FILE" \
    bash /opt/arctos/deploy/provision-grc-app.sh "$db" 2>&1 | sed 's/^/    /' || \
    echo "    WARNING: provision-grc-app.sh failed — check the RLS grants!"

  echo "  Starting the application..."
  docker compose -f "$COMPOSE_FILE" start web worker 2>&1 | tail -3 || true
  wait_healthy web 300 || { echo "  ERROR: web is not healthy after the DB rollback."; return 1; }
  echo "  Database rollback complete."
  return 0
}

# ── Execution ─────────────────────────────────────────────────────────────
RC=0
case "$MODE" in
  image) rollback_image "$IMAGE_REF" || RC=1 ;;
  db)    rollback_db "$DB_FILE" "$DB_NAME" || RC=1 ;;
  full)
    rollback_db "$DB_FILE" "$DB_NAME" || RC=1
    [ "$RC" = "0" ] && { rollback_image "$IMAGE_REF" || RC=1; }
    ;;
esac

if [ "$RC" = "0" ]; then
  record "success"
  echo ""
  echo "============================================="
  echo "  Rollback succeeded ($MODE)"
  echo "  Log:      $DEPLOY_LOG"
  echo "============================================="
else
  record "failed"
  echo ""
  echo "============================================="
  echo "  ROLLBACK FAILED ($MODE)"
  echo "  Work through docs/dr-playbook.md scenario 2 by hand."
  echo "============================================="
fi
exit "$RC"
