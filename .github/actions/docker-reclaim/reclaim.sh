#!/usr/bin/env bash
#
# [OP-327] Reclaim what a CI run leaves in the runner's Docker daemon.
#
# Called twice per Build job: once BEFORE the build and once after it with
# `if: always()`. Both calls are needed and they collect different garbage.
#
# The "after" call is the tidy one. The "before" call is the one that matters:
# a job the host kills never reaches its own cleanup, so the only place that
# reliably runs after a dead run is the start of the next one.
#
# Nothing here touches an object that is in use, so it is safe while the other
# four lanes are building:
#
#   * a builder that is not running cannot be mid-build;
#   * `docker volume prune` without `--all` considers anonymous volumes only,
#     and only those no container references;
#   * `docker image prune` without `-a` considers untagged images only;
#   * images and containers belonging to another live run are younger than
#     STALE_HOURS, and no job here comes close to that age.
#
# Env:
#   PHASE          before | after
#   OWN_IMAGES     newline-separated tags this job created ("after" only)
#   STALE_HOURS    age past which a stopped container or a local image counts
#                  as abandoned by a run that died
#   BUILDER_IDLE_HOURS
#                  time since a builder last stopped, past which it counts as
#                  abandoned rather than kept for its warm cache (OP-306)
#   RUNNER_NAME    set by the runner; names the builder this lane keeps
#
# Output (via GITHUB_OUTPUT):
#   builder        the name of this lane's builder, for the job that creates it
set -uo pipefail

PHASE=${PHASE:-before}
OWN_IMAGES=${OWN_IMAGES:-}
STALE_HOURS=${STALE_HOURS:-3}
BUILDER_IDLE_HOURS=${BUILDER_IDLE_HOURS:-24}

# [OP-327] The name of the builder OP-306 keeps for this lane. Derived here and
# nowhere else, and published as this action's `builder` output, so that the
# Build job which CREATES the builder and the sweep which SPARES it can never
# disagree about its name. They did once: OP-306 changed the rule and the
# builders under the old name stayed on disk with their caches.
#
# `printf`, not `echo`: echo appends a newline, which `tr -c` counts as a
# disallowed character and turns into a trailing dash.
#
# On a GitHub-hosted runner this names a builder that does not exist, which is
# the correct outcome -- `setup-buildx-action` makes its own and that one is
# running, so it is spared for being busy rather than for being named.
KEEP_BUILDER="arctos-$(printf '%s' "${RUNNER_NAME:-}" | tr -c 'A-Za-z0-9_.-' '-')"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "builder=$KEEP_BUILDER" >> "$GITHUB_OUTPUT"
fi
echo "this lane's builder: $KEEP_BUILDER"

if ! command -v docker >/dev/null 2>&1; then
  echo "no docker on this runner -- nothing to reclaim"
  exit 0
fi
if ! docker version >/dev/null 2>&1; then
  echo "docker is installed but not answering -- nothing to reclaim"
  exit 0
fi

NOW=$(date +%s)
STALE_SECONDS=$(( STALE_HOURS * 3600 ))
BUILDER_IDLE_SECONDS=$(( BUILDER_IDLE_HOURS * 3600 ))

# Age of any object `docker inspect` knows, in seconds. Prints nothing and
# fails if the object is gone -- a concurrent lane may have removed it between
# the listing and this call, which is not an error.
age_of() {
  local created ts
  created=$(docker inspect -f '{{.Created}}' "$1" 2>/dev/null) || return 1
  [ -n "$created" ] || return 1
  ts=$(date -d "$created" +%s 2>/dev/null) || return 1
  echo $(( NOW - ts ))
}

# `docker system df` does not account for a docker-container builder's state
# volume, which is where the cache of a kept builder actually lives. Report it
# by name, or this step would repeat the blind spot it exists to close.
report() {
  echo "=== docker disk: $1 ==="
  docker system df 2>/dev/null || true
  docker system df -v 2>/dev/null |
    awk '/^buildx_buildkit_/ { printf "  builder state volume %-58s %s\n", $1, $3 }' || true
  echo "=== end docker disk: $1 ==="
}

report "$PHASE (start)"

# -- 1. Abandoned BuildKit builders, with their state volumes -----------------
#
# `docker buildx prune` can only reach a RUNNING builder. A builder that has
# exited therefore keeps every byte of its cache and is invisible to every
# prune, including OP-306's cap. This is where 15.73 GB sat in one lane's state
# volume and 8.51 GB in another's.
#
# It is also where a renamed builder goes to hide. When OP-306 fixed the
# trailing dash in the builder name, the builders under the OLD name stayed on
# disk with their caches intact, so this machine carried two complete sets --
# `...-5-0` beside `...-50`. Matching on "stopped and idle" rather than on a
# list of known names means the next rename cannot leak a set either.
#
# The test is when the builder last STOPPED, not how old it is. OP-306 keeps
# one builder per lane precisely so its cache survives between runs, and this
# step runs in `lint` as well, which lands on whichever lane is free -- so
# "stopped" alone would have each run destroy the four other lanes' caches and
# undo OP-306 entirely. A builder in rotation is used many times a day; one
# that has not been touched in BUILDER_IDLE_HOURS has been abandoned.
#
# A builder that was created but never started reports FinishedAt as year 0001,
# which lands far outside any threshold and is collected -- correctly.
docker ps -a --filter 'name=buildx_buildkit_' --format '{{.Names}} {{.State}}' 2>/dev/null |
  while read -r name state; do
    [ -n "${name:-}" ] || continue
    [ "${state:-}" = "running" ] && continue
    # container `buildx_buildkit_<builder>0` backs builder `<builder>`
    builder=${name#buildx_buildkit_}
    builder=${builder%0}
    if [ "$builder" = "$KEEP_BUILDER" ]; then
      echo "sparing this lane's builder: $builder"
      continue
    fi
    stopped=$(docker inspect -f '{{.State.FinishedAt}}' "$name" 2>/dev/null) || continue
    stopped_ts=$(date -d "$stopped" +%s 2>/dev/null) || continue
    idle=$(( NOW - stopped_ts ))
    if [ "$idle" -lt "$BUILDER_IDLE_SECONDS" ]; then
      echo "sparing builder $builder -- idle ${idle}s, under ${BUILDER_IDLE_SECONDS}s"
      continue
    fi
    echo "removing abandoned builder $builder (idle ${idle}s; container $name, volume ${name}_state)"
    docker buildx rm --force "$builder" >/dev/null 2>&1 || true
    docker rm -f "$name" >/dev/null 2>&1 || true
    docker volume rm -f "${name}_state" >/dev/null 2>&1 || true
  done

# -- 2. Builder state volumes nothing references ------------------------------
#
# A `docker rm` of a builder container without the matching `buildx rm` leaves
# the named volume behind, and the volume is the part that holds the cache. A
# kept builder's state volume is referenced by its stopped container and so is
# never dangling.
docker volume ls -q --filter name=buildx_buildkit_ --filter dangling=true 2>/dev/null |
  while read -r vol; do
    [ -n "${vol:-}" ] || continue
    echo "removing orphaned builder state volume $vol"
    docker volume rm -f "$vol" >/dev/null 2>&1 || true
  done

# -- 3. This job's own per-commit images --------------------------------------
#
# The Build job loads `arctos-local/grc-web:<sha>` and `grc-worker:<sha>` into
# the daemon so Trivy scans the local image before anything is pushed
# (S08-07). Nothing ever removed them again. On 2026-10-14 there were 27 of
# them, 17.71 GB, of which one was in use.
if [ "$PHASE" = "after" ] && [ -n "$OWN_IMAGES" ]; then
  printf '%s\n' "$OWN_IMAGES" | while read -r img; do
    [ -n "${img:-}" ] || continue
    echo "removing this job's image $img"
    docker image rm -f "$img" >/dev/null 2>&1 || true
  done
fi

# -- 4. Per-commit images a dead run left behind ------------------------------
#
# Restricted to `arctos-local/*`. The shared base images stay: re-pulling
# `timescale/timescaledb-ha:pg16` costs 3.31 GB over the network every time a
# DB job starts, which is more expensive than keeping it.
docker images --filter 'reference=arctos-local/*' --format '{{.ID}} {{.Repository}}:{{.Tag}}' 2>/dev/null |
  sort -u |
  while read -r id ref; do
    [ -n "${id:-}" ] || continue
    age=$(age_of "$id") || continue
    if [ "$age" -gt "$STALE_SECONDS" ]; then
      echo "removing abandoned image $ref (${age}s old, limit ${STALE_SECONDS}s)"
      docker image rm -f "$id" >/dev/null 2>&1 || true
    fi
  done

# -- 5. Stopped containers from runs that died --------------------------------
#
# `worker-smoke` is removed by its own step on the happy path; a job killed
# mid-step leaves it, and so does every `services:` container the runner never
# got to tear down. Done by hand rather than with `docker container prune`,
# which has no name filter and would take the kept builder's container with
# it -- orphaning the very state volume that justifies keeping the builder.
docker ps -a --format '{{.ID}} {{.Names}} {{.State}}' 2>/dev/null |
  while read -r id name state; do
    [ -n "${id:-}" ] || continue
    case "${name:-}" in buildx_buildkit_*) continue ;; esac
    [ "${state:-}" = "running" ] && continue
    age=$(age_of "$id") || continue
    if [ "$age" -gt "$STALE_SECONDS" ]; then
      echo "removing abandoned container $name (${age}s old)"
      docker rm -f "$id" >/dev/null 2>&1 || true
    fi
  done

# -- 6. Anonymous volumes and untagged images ---------------------------------
#
# The `services:` postgres containers each leave an anonymous data volume
# behind when the runner never tears them down: three of them, 565 MB, on
# 2026-10-14. `volume prune` without `--all` cannot reach a NAMED volume, so a
# kept builder's state is not a candidate.
echo -n "anonymous volumes: "; docker volume prune -f 2>/dev/null | grep -i '^Total' || echo "nothing to prune"
echo -n "untagged images:   "; docker image prune -f 2>/dev/null | grep -i '^Total' || echo "nothing to prune"

# -- 7. Cap the cache of the builder that was kept ----------------------------
#
# The daemon-side ceiling in `.github/buildkitd-cache-cap.toml` is the one
# that holds when a job dies. This asks for the same number explicitly, so the
# cache is at the ceiling when the job ENDS rather than somewhere during the
# next one.
if [ -n "$KEEP_BUILDER" ]; then
  docker buildx prune --builder "$KEEP_BUILDER" --max-used-space 8GB -f >/dev/null 2>&1 || true
  docker buildx du --builder "$KEEP_BUILDER" 2>/dev/null | tail -1 || true
fi

report "$PHASE (end)"

# This step reports; it never decides whether the build was good.
exit 0
