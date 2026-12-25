#!/bin/bash
# ============================================================================
# ARCTOS — Off-Site Backup Sync via rclone -> Backblaze B2
#
# [ARCTOS-FULL-2026-08-31 / WP10 · S13-07, S13-23, S13-05(e)]
#
# What changed and why:
#
#  * S13-07 — THE TRANSFER WAS UNENCRYPTED. ADR-015 §1 promised
#    "rclone uses --password-command with GPG-symmetric", the
#    ADR diagram labelled the path "encrypted", and the evaluation of
#    alternatives justified B2 with "encrypted dumps →
#    minimal". What was implemented was a bare `rclone copyto` against a
#    `type = b2` remote; `/opt/arctos/.rclone.key` was never created or read
#    by any script. A leak of the B2 key (it lives in
#    `$HOME/.config/rclone/rclone.conf` on the SAME host as the
#    application) would have exposed complete `pg_dump` copies of ALL
#    tenants: whistleblower identities, DPMS incident data,
#    password hashes.
#    → Encryption now happens at the SOURCE: `db-backup.sh`
#      writes `.dump.gpg` / `.tar.gz.gpg`. This script only transfers
#      what is encrypted, and REFUSES to upload plaintext dumps
#      (`OFFSITE_ALLOW_PLAINTEXT=1` as an explicit, logged
#      exception). That also protects the LOCAL backup — which
#      transport-only encryption would never have
#      achieved.
#
#  * S13-23(c) — ERRORS ENDED THE SCRIPT WITH EXIT 0. If all
#    uploads failed (expired key, B2 outage, full bucket), the run ended
#    with `"uploaded":0` and exit 0. Cron reported success, nobody
#    read `/var/log/arctos-offsite.log` — the off-site backup could be dead
#    for months without anyone noticing. → Exit 2 on a failed upload,
#    exit 3 when there was nothing at all to transfer.
#
#  * S13-23(d) — The ageing metric `arctos_offsite_backup_age_seconds`
#    foreseen by ADR-015:92 was not implemented. → The
#    run writes `$BACKUP_DIR/.offsite-last-run.json`;
#    `scripts/ops-metrics.mjs` exports the metric from it.
#
#  * S13-05(e) — `dr-playbook.md:80` called `offsite-sync.sh --download latest`.
#    The script evaluated NOT A SINGLE argument; the download path
#    from B2 in the host-loss scenario was not implemented — i.e. exactly
#    the procedure that matters in a disaster.
#    → `--download <latest|FILENAME> [--dest DIR]` is implemented and
#      verifies the checksum after downloading. `--list` shows the
#      inventory.
#
# Prerequisites:
#   - rclone installed (apt install rclone)
#   - remote "b2-arctos" configured (deploy/offsite-sync-setup.sh)
#   - B2 application key with writeFiles, WITHOUT deleteFiles (append-only)
#
# Called via cron — AFTER db-backup.sh (#S13-23b): backup-cron-install.sh
# installs both in ONE chained line in the right order.

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/arctos/backups}"
B2_REMOTE="${B2_REMOTE:-b2-arctos:arctos-backups}"
LOG_FILE="${OFFSITE_LOG_FILE:-/var/log/arctos-offsite.log}"
MAX_AGE_HOURS="${OFFSITE_MAX_AGE_HOURS:-48}"

log_json() { echo "$1" >> "$LOG_FILE"; }
die() {
  log_json "{\"timestamp\":\"$(date -u -Iseconds)\",\"error\":\"$1\"}"
  echo "ERROR: $1" >&2
  exit "${2:-1}"
}

command -v rclone >/dev/null 2>&1 || die "rclone not installed" 1

# ── Mode: --list / --download (#S13-05e) ──────────────────────────────────
MODE="sync"
DL_WHAT=""
DL_DEST="${BACKUP_DIR}/restore"
while [ $# -gt 0 ]; do
  case "$1" in
    --list)     MODE="list" ;;
    --download) MODE="download"; DL_WHAT="${2:-latest}"; shift ;;
    --dest)     DL_DEST="${2:?--dest needs a directory}"; shift ;;
    --help|-h)  sed -n '1,60p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown argument: $1 (--list, --download <latest|name>, --dest <dir>)" 1 ;;
  esac
  shift
done

if [ "$MODE" = "list" ]; then
  echo "Off-site inventory in $B2_REMOTE:"
  rclone lsl "$B2_REMOTE" | sort -k2,3 || die "rclone lsl failed" 2
  exit 0
fi

if [ "$MODE" = "download" ]; then
  mkdir -p "$DL_DEST"
  if [ "$DL_WHAT" = "latest" ]; then
    NAME=$(rclone lsl "$B2_REMOTE" --include "*.dump*" | sort -k2,3 | tail -n1 | awk '{print $NF}')
    [ -n "$NAME" ] || die "remote $B2_REMOTE contains no dump" 3
  else
    NAME="$DL_WHAT"
  fi
  echo "Downloading $NAME to $DL_DEST ..."
  rclone copyto "$B2_REMOTE/$NAME" "$DL_DEST/$NAME" --no-traverse \
    || die "download of $NAME failed" 2

  # Pull the sidecar checksum along and verify it — a silent bit error in
  # a backup otherwise only shows up at restore time, i.e. in an emergency.
  if rclone copyto "$B2_REMOTE/${NAME}.sha256" "$DL_DEST/${NAME}.sha256" \
       --no-traverse 2>/dev/null; then
    EXPECTED=$(awk '{print $1}' "$DL_DEST/${NAME}.sha256")
    ACTUAL=$(sha256sum "$DL_DEST/$NAME" | awk '{print $1}')
    if [ "$EXPECTED" != "$ACTUAL" ]; then
      die "checksum of $NAME does NOT match (expected $EXPECTED, measured $ACTUAL)" 4
    fi
    echo "  Checksum OK."
  else
    echo "  WARNING: no .sha256 on the remote — integrity cannot be checked."
  fi

  echo "Done: $DL_DEST/$NAME"
  case "$NAME" in
    *.gpg)
      echo "Decrypt:"
      echo "  gpg --batch --quiet --decrypt --pinentry-mode loopback \\"
      echo "      --passphrase-file /opt/arctos/.backup.key \\"
      echo "      \"$DL_DEST/$NAME\" > \"${DL_DEST}/$(basename "${NAME%.gpg}")\"" ;;
  esac
  exit 0
fi

# ── Sync ──────────────────────────────────────────────────────────────────
[ -d "$BACKUP_DIR" ] || die "backup dir missing: $BACKUP_DIR" 1

START_TS=$(date -u +%s)
UPLOAD_COUNT=0
FAIL_COUNT=0
SKIPPED_PLAINTEXT=0

FILES=$(find "$BACKUP_DIR" -maxdepth 1 -type f \
  \( -name "*.dump" -o -name "*.dump.gpg" -o -name "*.sql.gz" \
     -o -name "*.tar.gz" -o -name "*.tar.gz.gpg" -o -name "*.sha256" \) \
  -mmin "-$((MAX_AGE_HOURS * 60))" | sort)

# #S13-07: plaintext never goes off-site.
is_encrypted() {
  case "$1" in
    *.gpg)         return 0 ;;
    *.gpg.sha256)  return 0 ;;
    *)             return 1 ;;
  esac
}

for f in $FILES; do
  BASENAME=$(basename "$f")
  if ! is_encrypted "$BASENAME" && [ "${OFFSITE_ALLOW_PLAINTEXT:-0}" != "1" ]; then
    SKIPPED_PLAINTEXT=$((SKIPPED_PLAINTEXT + 1))
    log_json "{\"timestamp\":\"$(date -u -Iseconds)\",\"file\":\"$BASENAME\",\"skipped\":\"plaintext — refusing off-site upload (#S13-07)\"}"
    continue
  fi

  SIZE=$(stat -c%s "$f" 2>/dev/null || echo 0)
  SUB_START=$(date -u +%s%3N)
  if rclone copyto "$f" "$B2_REMOTE/$BASENAME" --immutable --no-traverse 2>/dev/null; then
    SUB_END=$(date -u +%s%3N)
    UPLOAD_COUNT=$((UPLOAD_COUNT + 1))
    log_json "{\"timestamp\":\"$(date -u -Iseconds)\",\"file\":\"$BASENAME\",\"size_bytes\":$SIZE,\"upload_duration_ms\":$((SUB_END - SUB_START)),\"remote\":\"$B2_REMOTE/$BASENAME\"}"
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
    log_json "{\"timestamp\":\"$(date -u -Iseconds)\",\"file\":\"$BASENAME\",\"error\":\"rclone copy failed\"}"
    echo "ERROR: upload of $BASENAME failed." >&2
  fi
done

END_TS=$(date -u +%s)
STATUS="ok"
[ "$UPLOAD_COUNT" -eq 0 ] && STATUS="nothing_uploaded"
[ "$SKIPPED_PLAINTEXT" -gt 0 ] && STATUS="skipped_plaintext"
[ "$FAIL_COUNT" -gt 0 ] && STATUS="failed"

SUMMARY="{\"timestamp\":\"$(date -u -Iseconds)\",\"summary\":{\"uploaded\":$UPLOAD_COUNT,\"failed\":$FAIL_COUNT,\"skipped_plaintext\":$SKIPPED_PLAINTEXT,\"status\":\"$STATUS\",\"total_duration_s\":$((END_TS - START_TS))}}"
log_json "$SUMMARY"
echo "$SUMMARY"
# #S13-23d: basis of the ageing metric arctos_offsite_backup_age_seconds.
echo "$SUMMARY" > "$BACKUP_DIR/.offsite-last-run.json"

if [ "$SKIPPED_PLAINTEXT" -gt 0 ]; then
  cat >&2 <<EOF

ERROR: ${SKIPPED_PLAINTEXT} unencrypted backup files were NOT
transferred. ADR-015 §1 requires encryption; until the audit of 2026-08-31
it was not implemented (#S13-07).

  Create the backup key and back up again:
      umask 077 && openssl rand -base64 48 > /opt/arctos/.backup.key
      chmod 0400 /opt/arctos/.backup.key
      bash /opt/arctos/deploy/db-backup.sh

  The key MUST also be kept outside this host — without it no backup
  can be restored.

  Transfer plaintext on purpose (not recommended):
      OFFSITE_ALLOW_PLAINTEXT=1 bash /opt/arctos/deploy/offsite-sync.sh

EOF
  exit 5
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "ERROR: $FAIL_COUNT off-site uploads failed." >&2
  exit 2
fi
if [ "$UPLOAD_COUNT" -eq 0 ]; then
  echo "ERROR: nothing transferred — there was no backup file from the last" >&2
  echo "       ${MAX_AGE_HOURS} h. Is db-backup.sh running? (#S13-23b/c)" >&2
  exit 3
fi
echo "OK: $UPLOAD_COUNT files transferred to $B2_REMOTE."
