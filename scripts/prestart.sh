#!/bin/sh
# ============================================================================
# #S13-10 (WP10) — pre-start gate for both production images.
#
# Runs as ENTRYPOINT BEFORE everything else: checks the mandatory operating
# variables (scripts/assert-runtime-config.mjs) and only then hands over to
# the actual entrypoint or the command.
#
# Why a separate wrapper and not a block in docker-entrypoint.sh:
# the entrypoint belongs to WP1 (migration sequence) and runs only in the web
# image. The worker has no entrypoint at all. This wrapper covers both and
# keeps the responsibilities separate.
#
# Invocation:
#   ENTRYPOINT ["/app/prestart.sh", "web"]     -> assert, then docker-entrypoint.sh "$@"
#   ENTRYPOINT ["/app/prestart.sh", "worker"]  -> assert, then exec "$@"
#
# Abort behaviour: assert-runtime-config.mjs exits in
# NODE_ENV=production with 78 (EX_CONFIG) if a mandatory variable is missing.
# `set -e` carries that outwards — the container then does NOT start. That is
# intended: an instance without APP_DATABASE_URL serves every request as
# superuser and removes tenant separation; a container that does not start
# is by far the more harmless outcome.
#
# Emergency switch for an operating case in which the gate is demonstrably wrong:
#   ARCTOS_SKIP_CONFIG_ASSERT=true
# This is deliberately long, greppable and visible in the log.
# ============================================================================
set -e

ROLE="${1:-web}"
shift 2>/dev/null || true

if [ "${ARCTOS_SKIP_CONFIG_ASSERT}" = "true" ]; then
  echo "[prestart:${ROLE}] WARNING: ARCTOS_SKIP_CONFIG_ASSERT=true — the" \
       "startup validation of the mandatory configuration is DISABLED (#S13-10)."
else
  node /app/scripts/assert-runtime-config.mjs --role "${ROLE}"
fi

if [ "${ROLE}" = "web" ] && [ -x /app/docker-entrypoint.sh ]; then
  exec /app/docker-entrypoint.sh "$@"
fi

exec "$@"
