#!/bin/bash
# ============================================================================
# ARCTOS — update all containers (main + all tenants)
#
# [ARCTOS-FULL-2026-08-31 / WP10 · S13-04, S13-19, S13-20, S13-21, S13-22]
#
# The deploy had neither a safety net nor a way back. What changed:
#
#  * S13-04(a) NO PRE-DEPLOY BACKUP. ADR-016 justifies the manual deploy
#    explicitly by the fact that migrations cannot be rolled back, and
#    `db-backup.sh` supports `--pre-migration` for exactly that — this
#    script NEVER called it. The safeguard existed as a script and was
#    not wired into the deploy path; it depended on the operator having
#    read `runbook.md:57` and remembering it. A migration abort
#    at 22:00 left up to 19 h of data loss (last nightly dump
#    03:00). → Step 0: backup, and BLOCKING.
#
#  * S13-04(b) MIGRATION ERRORS WERE DISCARDED. The loop ran with
#    `>/dev/null 2>&1 || true` against every production DB — `set -euo
#    pipefail` in line 15 was defeated for exactly the critical part.
#    Unlike the entrypoint, the script did not even print an error count.
#    → The migration run now uses the same runner as CI, dev
#    and the entrypoint (`packages/db/src/migrate-all.ts` with the
#    `_arctos_migrations` ledger); a failure aborts the deploy.
#    That also does away with S13-21: one sort order, one ledger, no
#    double application.
#
#  * S13-04(c) THE HEALTH CHECK EVALUATED NOTHING. `$CODE` was
#    printed and never compared; a deploy after which the application
#    returned HTTP 500 ended with "Update complete" and exit 0.
#    → Health gate with a waiting period, evaluation and automatic
#    image rollback.
#
#  * S13-04(d) `provision-grc-app.sh` ERRORS HAD NO CONSEQUENCES. If
#    provisioning failed, "WARNING:" was printed and the containers were
#    restarted anyway with `APP_DATABASE_URL=grc_app:…` — the app
#    then could not connect. If `GRC_APP_PASSWORD` was missing, the
#    role was not created at all, again only with a warning. → Both now
#    abort.
#
#  * S13-19 NO EVIDENCE THAT THE DEPLOYED COMMIT PASSED CI GREEN.
#    What was deployed was the tip of `main`, without a tag, without a release,
#    without querying the CI status. → The CI status of the target commit is
#    queried via `gh`; without a green run the deploy aborts
#    (`ARCTOS_ALLOW_UNVERIFIED_DEPLOY=true` as a visible exception). The
#    deploy also writes a record to
#    /opt/arctos/deploy-history.jsonl — ADR-016 claimed "visible in the
#    audit log", without anything being written.
#
#  * S13-20 DEMO DATA IN THE PRODUCTION MAIN DB. `seed_demo_13` and
#    `seed_demo_14` ran UNCONDITIONALLY against `grc_platform` on EVERY update
#    — without checking SEED_DEMO_DATA, NODE_ENV or
#    ALLOW_DEMO_SEED_IN_PROD. The deploy path thereby bypassed exactly the
#    protective measure that is built into the entrypoint for the same purpose
#    (#SEC-F04). According to its own comment, `seed_demo_14` writes into the
#    hash chain. → Both now run only with an explicit
#    `ALLOW_DEMO_SEED_IN_PROD=true`.
#
#  * S13-22 NO ZERO-DOWNTIME DEPLOY. `--force-recreate` stops and
#    starts; there is no second replica. The container healthcheck from
#    S13-13 at least turns it into a CONTROLLED window: the deploy
#    waits for "healthy" and otherwise rolls back. Real zero downtime
#    needs a second replica behind Caddy — documented as an operator
#    item, see docs/runbook.md §6.
#
# Usage: sudo bash /opt/arctos/deploy/update-all.sh
#   ARCTOS_ALLOW_UNVERIFIED_DEPLOY=true  skip the CI status check
#   ALLOW_DEMO_SEED_IN_PROD=true         load the demo seeds explicitly
#   ARCTOS_SKIP_PREDEPLOY_BACKUP=true    skip the backup (not recommended)
# ============================================================================

set -euo pipefail

cd /opt/arctos
COMPOSE_FILE="/opt/arctos/docker-compose.production.yml"
DEPLOY_LOG="/opt/arctos/deploy-history.jsonl"
ENV_FILE=/opt/arctos/.env

# #S13-04: a deploy that aborts halfway must SAY so — and
# it must say where the pre-deploy backup is.
DEPLOY_STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
PREDEPLOY_BACKUP_LABEL=""
PREVIOUS_IMAGE_TAG=""

deploy_record() {
  # $1 = status, $2 = detail
  printf '{"timestamp":"%s","startedAt":"%s","status":"%s","fromCommit":"%s","toCommit":"%s","preDeployBackup":"%s","previousImage":"%s","operator":"%s","detail":"%s"}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$DEPLOY_STARTED_AT" "$1" \
    "${OLD_COMMIT:-unknown}" "${NEW_COMMIT:-unknown}" \
    "${PREDEPLOY_BACKUP_LABEL:-none}" "${PREVIOUS_IMAGE_TAG:-none}" \
    "${SUDO_USER:-${USER:-unknown}}" "${2//\"/\'}" \
    >> "$DEPLOY_LOG" 2>/dev/null || true
}

abort() {
  echo ""
  echo "============================================="
  echo "  DEPLOY ABORTED"
  echo "  $1"
  echo "============================================="
  if [ -n "$PREDEPLOY_BACKUP_LABEL" ]; then
    echo "  Pre-Deploy-Backup: /opt/arctos/backups/*-${PREDEPLOY_BACKUP_LABEL}*"
    echo "  Rollback:          sudo bash /opt/arctos/deploy/rollback.sh --list"
  fi
  deploy_record "aborted" "$1"
  exit 1
}
trap 'rc=$?; [ $rc -ne 0 ] && deploy_record "failed" "unexpected abort (exit $rc)"; exit $rc' ERR

echo "============================================="
echo "  ARCTOS — update of all instances"
echo "  $(date -u +"%Y-%m-%d %H:%M UTC")"
echo "============================================="
echo ""

# ── 1. Fetch the code (do NOT apply it yet) ───────────────
# #S13-19b: until 2026-09 this step pulled the code with `git pull` and
# checked the CI status only AFTERWARDS. If the check aborted, the
# unchecked state was already in the deploy tree — and every following run
# reported "no update available", because Git correctly saw it as current.
# Three runs thus looked like "nothing to do", while unchecked code
# was checked out. Fetching now goes to FETCH_HEAD; the working tree
# is only moved in 1d, after the check has passed.
echo "[1/5] Fetching the code..."
# [OP-310] WORKTREE_COMMIT is where the tree stands; OLD_COMMIT is the release
# being replaced. They are the same thing only on the FIRST pass.
#
# 1a re-executes this script when the pull changed it. The new process then
# read HEAD again -- but 1d had already moved the tree -- so it saw
# OLD_COMMIT == NEW_COMMIT and concluded "no code change". Everything keyed on
# that comparison then did the wrong thing, in the one case where the deploy
# carries the most change:
#
#   * 1d skipped the pre-deploy backup. On 2026-10-09 that is exactly what
#     happened: 442 migrations ran against four databases with
#     preDeployBackup "none" in the log.
#   * deploy-history recorded fromCommit == toCommit, so the record cannot say
#     what to roll back TO.
#   * PREVIOUS_IMAGE_TAG was built from the NEW commit, so the rollback image
#     was tagged rollback-e27dcebdc0fd while containing 80a78a263. The script
#     printed its own warning: "this snapshot does not contain e27dcebdc0fd".
#
# One cause, four symptoms. The re-exec now carries the predecessor forward,
# and the control flow below keeps using the WORKTREE state, so the second
# pass still recognises a tree that is already up to date.
WORKTREE_COMMIT=$(git rev-parse HEAD)
OLD_COMMIT="${ARCTOS_DEPLOY_FROM_COMMIT:-$WORKTREE_COMMIT}"
git fetch origin main
TARGET_COMMIT=$(git rev-parse FETCH_HEAD)
# Set the target state here already, so that deploy_record logs on an abort
# WHERE the deploy was heading.
NEW_COMMIT="$TARGET_COMMIT"

if [ "$WORKTREE_COMMIT" = "$TARGET_COMMIT" ]; then
  echo "  No update available (${WORKTREE_COMMIT:0:8})"
else
  echo "  Available: ${WORKTREE_COMMIT:0:8} → ${TARGET_COMMIT:0:8} (not applied yet)"
fi

# ── 1c. Change control: did CI run green for this commit? (#S13-19) ───────
# ADR-016 deliberately decides against auto-deploy and justifies that with
# change control. But the chosen manual path did not implement it:
# what was deployed was the tip of `main`, without a tag, without a release,
# without querying the CI status, without a signature check.
#
# #S13-19c: the first version queried `gh run list --workflow CI` and
# threw EVERY non-success into the same pot ("error" → "gh auth?").
# That was wrong for two reasons:
#   * Under sudo HOME=/root, but the operator's gh login lives
#     under the operator's HOME — the query failed reliably and
#     reported that as "not queryable", even with red CI.
#   * The conclusion of ONE workflow says nothing about the checks that
#     branch protection actually requires.
# Now: query as the calling operator, required checks from branch
# protection as the single source of truth, and three distinguishable
# outcomes — green, red, unknown. Only "unknown" is a candidate
# for ARCTOS_ALLOW_UNVERIFIED_DEPLOY at all.
gh_as_operator() {
  if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
    sudo -u "$SUDO_USER" -H gh "$@"
  else
    gh "$@"
  fi
}

echo ""
echo "[1c/6] Checking the CI status of ${TARGET_COMMIT:0:8} (#S13-19, ISO 27001 A.14.2.2)..."
if [ "${ARCTOS_ALLOW_UNVERIFIED_DEPLOY:-false}" = "true" ]; then
  echo "  SKIPPED: ARCTOS_ALLOW_UNVERIFIED_DEPLOY=true."
  echo "  This exception is recorded in the deploy log ($DEPLOY_LOG)."
  deploy_record "ci-check-skipped" "ARCTOS_ALLOW_UNVERIFIED_DEPLOY=true"
elif ! command -v gh >/dev/null 2>&1; then
  abort "gh (GitHub CLI) is not installed — the CI status of ${TARGET_COMMIT:0:8} cannot be checked.
  Install it (apt-get install -y gh, then gh auth login) or run the deploy
  deliberately without evidence: ARCTOS_ALLOW_UNVERIFIED_DEPLOY=true"
elif ! gh_as_operator auth status >/dev/null 2>&1; then
  abort "gh is not logged in (checked as '${SUDO_USER:-root}').
  Under sudo, HOME is /root; the operator's login is read via
  sudo -u \$SUDO_USER. Run 'gh auth login' as that user, or set
  GH_TOKEN. Deliberately without evidence: ARCTOS_ALLOW_UNVERIFIED_DEPLOY=true"
else
  REPO_SLUG=$(git config --get remote.origin.url | sed -E 's#^.*github\.com[:/]##; s#\.git$##')

  # The gate reads the TARGET COMMIT's OWN check runs. It used to ask branch
  # protection for a list of required contexts and fall back to a list hard-
  # coded here. Both halves had failed by 2026-10:
  #
  #   * the API answers 403 on this repository -- "Upgrade to GitHub Pro or
  #     make this repository public to enable this feature". Branch protection
  #     is not available for a private repository on the Free plan, so the
  #     list was never retrievable, not merely absent;
  #   * the fallback then demanded a context named "Lint & Type Check", which
  #     no workflow produces any more (it is "Lint & Ratschen" plus "Type
  #     Check"). A name nothing reports looks exactly like a check that has
  #     not started, so the gate aborted with "no run for this commit"
  #     on every deploy -- naming a phantom job, while the real ones were
  #     green.
  #
  # Reading what the commit actually reports removes both failure modes and the
  # drift the old comment worried about: a renamed job is still that commit's
  # check run, so there is no list to keep in step.
  #
  # `skipped` is counted as neither green nor red, which is a change of meaning
  # and deliberate. The old code treated it as a failure because jobs hang off
  # `needs:` and a red Build leaves its dependents skipped -- but that case is
  # already caught by the Build itself being red. What the old rule could not
  # express is a job that skips by its own `if:` and never intended to run:
  # `Review Dependencies` (needs Advanced Security, unavailable here) and the
  # weekly full-history scan. Failing the deploy over those is a false red.
  # A commit with NOTHING but skips still aborts -- see the green-count check.
  if ! CHECKS=$(gh_as_operator api \
        "repos/$REPO_SLUG/commits/$TARGET_COMMIT/check-runs" --paginate \
        --jq '.check_runs[] | [.name, .status, (.conclusion // "")] | @tsv' 2>&1); then
    abort "CI status cannot be queried — the GitHub API answered:
  $CHECKS
  This is an infrastructure finding, not a quality finding. Run again once
  resolved; deliberately without evidence: ARCTOS_ALLOW_UNVERIFIED_DEPLOY=true"
  fi

  CI_FAILED=()
  CI_PENDING=()
  CI_SKIPPED=()
  CI_GREEN=0
  while IFS=$'	' read -r CNAME CSTATUS CCONCL; do
    [ -z "$CNAME" ] && continue
    if [ "$CSTATUS" != "completed" ]; then
      CI_PENDING+=("$CNAME — still running ($CSTATUS)")
    elif [ "$CCONCL" = "success" ]; then
      CI_GREEN=$((CI_GREEN + 1))
    elif [ "$CCONCL" = "skipped" ] || [ "$CCONCL" = "neutral" ]; then
      CI_SKIPPED+=("$CNAME")
    else
      CI_FAILED+=("$CNAME — $CCONCL")
    fi
  done <<< "$CHECKS"

  if [ ${#CI_SKIPPED[@]} -gt 0 ]; then
    printf '    skipped: %s
' "${CI_SKIPPED[@]}"
  fi

  if [ ${#CI_FAILED[@]} -gt 0 ]; then
    printf '    RED:     %s
' "${CI_FAILED[@]}"
    abort "CI for ${TARGET_COMMIT:0:8} is not green (${#CI_FAILED[@]} checks failed).
  A commit with red CI does not belong in production (#S13-19).
  The deploy tree is unchanged at ${OLD_COMMIT:0:8}."
  elif [ ${#CI_PENDING[@]} -gt 0 ]; then
    printf '    PENDING: %s
' "${CI_PENDING[@]}"
    abort "CI for ${TARGET_COMMIT:0:8} is not decided yet.
  Wait and run again.
  Deliberately without evidence: ARCTOS_ALLOW_UNVERIFIED_DEPLOY=true"
  elif [ "$CI_GREEN" -eq 0 ]; then
    # No green check at all. Either no workflow ran for this commit, or every
    # one of them skipped. Both mean the same thing for a deploy gate: nothing
    # verified this commit. Seen for real on 2026-09-25, when GitHub Actions was
    # cut off account-wide ("The job was not started because recent account
    # payments have failed or your spending limit needs to be increased") and
    # every job reported failure in 2 s having executed no steps.
    abort "There is NO green check for ${TARGET_COMMIT:0:8}
  (${#CI_SKIPPED[@]} skipped, 0 green, 0 red, 0 pending).
  Either no workflow ran for this commit, or all of them were
  skipped — either way nothing checked this state.
  Common causes: Actions is blocked account-wide (billing), the workflow
  does not trigger for this path, or the commit is not pushed.
  Deliberately without evidence: ARCTOS_ALLOW_UNVERIFIED_DEPLOY=true"
  else
    echo "  OK — $CI_GREEN checks green, ${#CI_SKIPPED[@]} skipped, none red."
  fi
fi

# ── 1d. Apply the checked state ───────────────────────────
if [ "$WORKTREE_COMMIT" != "$TARGET_COMMIT" ]; then
  echo ""
  echo "[1d/6] Applying the checked state..."
  if ! git merge --ff-only "$TARGET_COMMIT"; then
    abort "Fast-forward to ${TARGET_COMMIT:0:8} not possible — the deploy tree
  has diverged from origin/main (force push on main?). The tree was NOT
  touched. Check: git log --oneline HEAD..FETCH_HEAD and the reverse."
  fi
  echo "  ${OLD_COMMIT:0:8} → $(git rev-parse --short HEAD)"
fi
NEW_COMMIT=$(git rev-parse HEAD)

# ── 1a. Self-update: restart with the new script version ──
# bash runs the already loaded script to the end — changes to
# update-all.sh itself would otherwise only take effect on the run AFTER
# NEXT (as happened with the env migration). Re-exec once,
# if the pull changed this script.
if [ "${ARCTOS_UPDATE_REEXEC:-0}" != "1" ] && [ "$OLD_COMMIT" != "$NEW_COMMIT" ] \
   && ! git diff --quiet "$OLD_COMMIT" "$NEW_COMMIT" -- deploy/update-all.sh; then
  echo "  update-all.sh was updated — restarting with the new version..."
  # [OP-548] One logical line: a literal backslash-n here (instead of a
  # line continuation) made bash run a script called `n` and abort.
  ARCTOS_UPDATE_REEXEC=1 ARCTOS_DEPLOY_FROM_COMMIT="$OLD_COMMIT" exec bash \
    /opt/arctos/deploy/update-all.sh
fi

# ── 1b. Env migration: make sure new variables exist ──────
# setup-hetzner.sh creates the .env only ONCE at first installation.
# Variables that later releases introduce have to be added
# afterwards — otherwise the containers run with empty values. This block
# is idempotent: existing entries (including commented-out ones) are
# NEVER touched, mandatory secrets are generated, optional variables
# are only added as a commented hint.
echo ""
echo "[1b/6] Env migration (ensuring new variables)..."

ensure_env_secret() {
  # $1 = key, $2 = generator command
  if ! grep -Eq "^#? *${1}=" "$ENV_FILE"; then
    printf '\n# Auto-generated by update-all.sh on %s\n%s=%s\n' \
      "$(date -u +%F)" "$1" "$($2)" >> "$ENV_FILE"
    echo "  + $1 generated"
  fi
}

ensure_env_hint() {
  # $1 = key, $2 = comment hint
  if ! grep -Eq "^#? *${1}=" "$ENV_FILE"; then
    printf '\n# %s\n# %s=\n' "$2" "$1" >> "$ENV_FILE"
    echo "  + $1 added as a hint (optional, commented out)"
  fi
}

# Mandatory: encrypt-at-rest for connector/SSO secrets (since 2026-07-10).
# Without the key the affected routes refuse to save (fail-hard by design).
ensure_env_secret "SECRET_ENCRYPTION_KEY" "openssl rand -base64 32"

# Mandatory (#SEC-F01): password for the non-superuser runtime role grc_app.
# At runtime the app connects as grc_app (RLS applies); migrations still run
# as grc. provision-grc-app.sh (further down) creates the role with
# this password and grants least-privilege DML.
ensure_env_secret "GRC_APP_PASSWORD" "openssl rand -hex 24"

# MinIO sidecar (docker-compose.production.yml): generate the root password.
# The S3 backend is only activated by STORAGE_BACKEND=s3 + S3_* values.
ensure_env_secret "MINIO_ROOT_PASSWORD" "openssl rand -hex 24"

# [OP-435] Garage, which replaced MinIO. docker-compose.production.yml says
# these two are generated here, and they never were: a fresh install started
# garage with an empty RPC secret. The RPC secret must be 32 bytes of hex.
ensure_env_secret "GARAGE_RPC_SECRET" "openssl rand -hex 32"
ensure_env_secret "GARAGE_ADMIN_TOKEN" "openssl rand -base64 32"

# Optional: AI provider (policy drafts, control suggestions, gap explanation;
# embeddings need OPENAI_API_KEY or Ollama)
ensure_env_hint "ANTHROPIC_API_KEY" "AI-Assist via Claude (optional)"
ensure_env_hint "OPENAI_API_KEY" "AI-Assist + control embeddings via OpenAI (optional)"

# Optional: DMS storage backend (default: local FS, no entry needed)
ensure_env_hint "STORAGE_BACKEND" "DMS storage: local (default) or s3 — with s3 also set S3_ENDPOINT/S3_REGION/S3_BUCKET/S3_ACCESS_KEY_ID/S3_SECRET_ACCESS_KEY"

# Optional: ClamAV upload scan (container clamav/clamd, otherwise skipped)
ensure_env_hint "CLAMAV_HOST" "ClamAV virus scan for DMS uploads (optional, e.g. clamav with a sidecar container)"

# ── New MANDATORY variables from the 2026-08-31 remediation ──────────────
# Without them the containers deliberately no longer start (#S13-10). They are
# generated here so that an existing deployment does not fail on the update;
# the value then lives in /opt/arctos/.env and belongs in the secret rotation.
#
# IMPORTANT: AUDIT_SEAL_KEY and PII_PSEUDONYM_KEY can NOT be rotated at
# will. Changing AUDIT_SEAL_KEY makes existing anchor seals
# unverifiable (WP4/S03-01); changing PII_PSEUDONYM_KEY separates
# existing pseudonyms from new ones (WP8/S07-03). Both therefore belong in
# the emergency manual and in the off-host key store.
ensure_env_secret "GRC_WORKER_PASSWORD" "openssl rand -hex 24"   # WP2/S01-09
ensure_env_secret "AUDIT_SEAL_KEY"      "openssl rand -hex 32"   # WP4/S03-01
ensure_env_secret "PII_PSEUDONYM_KEY"   "openssl rand -hex 32"   # WP8/S07-03
# [OP-262] `scripts/assert-runtime-config.mjs` requires these two for
# `web` AND `worker`, but they were never generated here: WB_ENCRYPTION_KEY only
# by `setup-hetzner.sh` at the FIRST installation, CONNECTOR_ENCRYPTION_KEY in
# neither of the two scripts. An installation older than the
# startup guard therefore could not meet the requirement on the normal update
# path — it failed in step 3 on a container that refuses
# to start. Reported from a real deploy on 2026-09-11.
#
# Both are WRITE-ONCE like the three above: changing the
# WB_ENCRYPTION_KEY makes existing whistleblower reports undecryptable
# (HinSchG data, no recovery path), changing the
# CONNECTOR_ENCRYPTION_KEY invalidates every stored connector credential
# row. `ensure_env_secret` only writes when the key is MISSING — that is
# exactly why generating it here is safe and rotating it is not.
ensure_env_secret "WB_ENCRYPTION_KEY"        "openssl rand -hex 32"   # WP8/HinSchG
ensure_env_secret "CONNECTOR_ENCRYPTION_KEY" "openssl rand -hex 32"   # connector credentials
ensure_env_hint   "AUDIT_SEAL_KEY_ID"   "Key ID of the anchor seals (default k1)"
ensure_env_hint   "WB_PSEUDONYM_KEY"    "HMAC for the reporter IP pseudonymisation; derived from WB_ENCRYPTION_KEY without it (WP8/S07-02)"
ensure_env_hint   "FREETSA_CA_PEM"      "CA chain for validating the RFC 3161 timestamps (WP4/S03-11)"
ensure_env_hint   "TRUSTED_PROXY_HOPS"  "Number of own reverse proxies; decides which X-Forwarded-For entry is trusted (WP9/S10-05). Default 1 = one Caddy."

# ── End of 1b: check what the CONTAINERS get ────────────────────────────
#
# [OP-263] The guard `scripts/assert-runtime-config.mjs` only runs in the
# container (via `scripts/prestart.sh`). On an update that means: the
# abort comes in step 3 — after the pre-deploy backup and after two
# image builds. This check brings it forward.
#
# [OP-266] The first version of this check was wrong twice. Both errors
# are recorded here, because together they are the lesson:
#
#   1. It read the mandatory names from the guard and searched for each as a
#      LINE in the .env. That is the wrong question. DATABASE_URL, for
#      instance, is not there at all — the Compose file assembles it from
#      GRC_WORKER_PASSWORD. What has to be checked is not "is the name in the
#      file", but "can what the containers request be resolved".
#   2. The line read the value with grep, head and cut in one pipeline. If
#      grep finds nothing, the return value is 1 — and with `set -euo pipefail`
#      (line 72) that ends the deploy IMMEDIATELY and without a word. Exactly
#      that happened on 2026-09-14: output up to "[1b/6] Env-Migration...",
#      then silence and exit 1. A check that aborts the run more quietly than
#      the error it is meant to find is worse than none.
#
# `docker compose config` answers both in one step: it resolves every
# variable reference of the Compose file and fails with exactly the
# message that is stored there for the mandatory case. No second
# list of names, no Node on the host — and what is checked is what the
# containers really see.
if command -v docker >/dev/null 2>&1; then
  if CONFIG_ERR=$(docker compose -f "$COMPOSE_FILE" config --quiet 2>&1); then
    echo "  Compose configuration fully resolvable."
  else
    echo ""
    printf '%s\n' "$CONFIG_ERR" | sed 's/^/    /'
    echo ""
    echo "  The variables named above are missing from $ENV_FILE or empty."
    echo "  Generate a hex key:  openssl rand -hex 32"
    echo ""
    echo "  If one of them is COMMENTED OUT there, ensure_env_secret skips it"
    echo "  permanently — the check above is '^#? *KEY='. Look with"
    echo "  grep -nE '^#? *(NAME)=' $ENV_FILE and delete the line."
    echo ""
    echo "  Reference: .env.example, docs/env-vars-reference.md, docs/runbook.md §1"
    abort "Mandatory configuration incomplete — aborted BEFORE backup and build."
  fi
else
  echo "  ! docker not found — pre-check skipped."
fi

# ── 1d. PRE-DEPLOY BACKUP (#S13-04a) ─────────────────────
# ADR-016:70-71 justifies the manual deploy explicitly by the fact that
# DB migrations cannot be rolled back and "the pre-migration backup
# (ADR-014) has to be started manually". `db-backup.sh --pre-migration`
# existed for exactly this purpose and was NEVER called from here.
echo ""
echo "[1d/6] Pre-deploy backup (#S13-04)..."
if [ "$OLD_COMMIT" = "$NEW_COMMIT" ] && [ "${ARCTOS_FORCE_UPDATE:-0}" != "1" ]; then
  echo "  No code change — backup skipped."
elif [ "${ARCTOS_SKIP_PREDEPLOY_BACKUP:-false}" = "true" ]; then
  echo "  SKIPPED: ARCTOS_SKIP_PREDEPLOY_BACKUP=true — recorded in the log."
  deploy_record "backup-skipped" "ARCTOS_SKIP_PREDEPLOY_BACKUP=true"
else
  PREDEPLOY_BACKUP_LABEL="pre-migration"
  if bash /opt/arctos/deploy/db-backup.sh --pre-migration 2>&1 | sed 's/^/  /'; then
    echo "  Backup succeeded."
  else
    PREDEPLOY_BACKUP_LABEL=""
    abort "The pre-deploy backup FAILED. A deploy without a way back is not
  run: an aborted migration would otherwise leave up to 24 h of data
  loss behind (#S13-04a). Fix the cause or — deliberately and at your
  own risk — ARCTOS_SKIP_PREDEPLOY_BACKUP=true."
  fi
fi

# Record the previous image for the rollback (#S13-05b). Previously there was
# NO previous image AT ALL on the host: update-all.sh BUILDS locally and
# in doing so overwrites the tag that `image:` points to. A SHA-tagged
# previous image existed only in GHCR and was never pulled on the host.
PREVIOUS_IMAGE_TAG="rollback-${OLD_COMMIT:0:12}"
for svc in web worker; do
  CUR_IMG=$(docker compose -f "$COMPOSE_FILE" images -q "$svc" 2>/dev/null | head -1)
  if [ -n "$CUR_IMG" ]; then
    # [OP-273] The result of `docker tag` used to be discarded and the success
    # line printed regardless. For months that reported a web snapshot that
    # never existed: the running web image had lost its name (see step 5) and
    # could not be tagged. No snapshot means no rollback — say so.
    if ! docker tag "$CUR_IMG" "arctos-rollback/grc-${svc}:${OLD_COMMIT:0:12}" 2>/dev/null; then
      echo "  WARNING: rollback snapshot for '$svc' FAILED — image $CUR_IMG cannot be tagged."
      echo "           An automatic rollback of '$svc' will not be possible for this deploy."
      deploy_record "snapshot-failed" "$svc image ${CUR_IMG:0:19} not taggable"
      continue
    fi
    echo "  Rollback image saved: arctos-rollback/grc-${svc}:${OLD_COMMIT:0:12}"
    # [OP-272] The tag names the CHECKOUT, not the image. After an aborted run
    # the checkout has already moved on while the container still runs an
    # older build — on 2026-09-14 a "7b9c3604" snapshot contained a build from
    # 2026-07-28. Say what is really being saved; rollback.sh checks it again.
    SNAP_SHA=$(docker image inspect "$CUR_IMG" \
                 --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null \
               | sed -n 's/^NEXT_PUBLIC_GIT_SHA=//p' | head -1 || true)
    SNAP_BUILT=$(docker image inspect "$CUR_IMG" --format '{{.Created}}' 2>/dev/null || true)
    echo "    contains: revision ${SNAP_SHA:-unknown}, built ${SNAP_BUILT:-unknown}"
    if [ -n "$SNAP_SHA" ] && [ "$SNAP_SHA" != "unknown" ] && [ "${SNAP_SHA:0:12}" != "${OLD_COMMIT:0:12}" ]; then
      echo "    WARNING: this snapshot does not contain ${OLD_COMMIT:0:12}."
    fi
  fi
done

# ── 2. Rebuild the Docker images (web + worker) ───────────
# The worker MUST be built as well, otherwise the cron engine still runs with
# an old image — the typical crash loop would be "Cannot find module ..."
# after schema or dependency changes. Both images use the same
# layer cache; the worker build takes ~30 s when only source changed.
#
# #WAVE23.4: pass GIT_SHA / GIT_BRANCH / BUILD_TIME as build-args so
# /api/v1/meta/build returns the real running commit instead of
# "unknown". CI already passes these via docker/build-push-action's
# build-args input; this mirrors it for the local-build deploy path.
# Reading from the just-pulled checkout, so values match the source
# tree that's about to be baked into the image.
echo ""
echo "[2/5] Rebuilding the Docker images (web + worker)..."
export GIT_SHA="$(git rev-parse HEAD)"
export GIT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
export BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "  GIT_SHA=${GIT_SHA:0:8} GIT_BRANCH=${GIT_BRANCH} BUILD_TIME=${BUILD_TIME}"
docker compose -f "$COMPOSE_FILE" build \
  --build-arg "GIT_SHA=${GIT_SHA}" \
  --build-arg "GIT_BRANCH=${GIT_BRANCH}" \
  --build-arg "BUILD_TIME=${BUILD_TIME}" \
  web worker 2>&1 | tail -15

# ── 3. Migrations on all DBs ─────────────────────────────
# [#S13-04b, #S13-21]
#
# This used to be a loop that ran EVERY migration file via `psql` against
# EVERY production DB — with `>/dev/null 2>&1 || true`. That defeated the
# `set -euo pipefail` from line 15 for exactly the critical part:
# every migration error was discarded completely and silently, not
# even counted. In addition the loop ran with `sort`
# (lexicographic), while the entrypoint used `sort -V` and CI ran a
# third variant — the same set of migrations was applied in production in
# a DIFFERENT order than in CI (#S13-21).
#
# Both are dealt with in one step: the runner from WP1
# (`packages/db/src/migrate-all.ts`) is now the ONE source. It
# keeps a ledger in `_arctos_migrations` (SHA-256 per file), sorts
# uniformly, respects the transaction control of the files and ends
# with exit != 0 if a migration fails. It runs in the
# worker container, because that image brings the sources and `tsx` along.
#
# Consequence for S13-21: the entrypoint of the newly started containers finds
# the same migrations already recorded and does not apply them again.
# ── 2b. Stop the workers BEFORE migrating ─────────────────
# [OP-298] Migrations used to run against a database that the PREVIOUS
# release's worker was still writing to. On 2026-10-09 that cost a deploy and
# 26 hours of a tenant's audited writes: a cron in the running worker had left
# a transaction open (OP-297), it held the per-tenant audit-chain advisory lock
# from migration 0343, and migration 0481 queued behind it for 13.5 hours.
#
# The worker is the one component that writes unattended, on a timer, from the
# OLD image, for the whole length of the migration window. The web container
# at least only writes when a person clicks something, and a request that
# waits on a lock produces a complaint; a cron that waits on one produces
# silence.
#
# Stopping it costs nothing that was not already going to happen: step 4
# recreates `web worker` from the new image and step 5 does the same for every
# tenant. Cron jobs are scheduled, not queued, so a missed tick simply runs at
# its next due time.
#
# Step 3 is unaffected -- it runs the migration runner with
# `run --rm --no-deps`, a NEW one-off container from the freshly built image,
# which does not need the long-running service.
echo ""
echo "[2b/6] Stopping workers for the migration window (OP-298)..."
docker compose -f "$COMPOSE_FILE" stop worker 2>&1 | sed 's/^/  /' || true
if [ -d /opt/arctos/tenants ]; then
  for tdir in /opt/arctos/tenants/*/; do
    [ -d "$tdir" ] || continue
    TENANT=$(basename "$tdir")
    # Tenant workers write to the tenant databases this deploy also migrates.
    # Step 5 force-recreates them, so stopping them here is recovered.
    ( cd "$tdir" && docker compose stop "worker-$TENANT" >/dev/null 2>&1 ) || true
    echo "  stopped worker-$TENANT"
  done
fi

# [OP-430] The migration runner below is started with `--no-deps`, which
# assumes the database is already up. That holds for every update and fails
# on a fresh install or after `docker compose down`: the one-off container
# cannot resolve `postgres` (EAI_AGAIN) and the deploy aborts before the
# first migration. Starting it here is a no-op when it is already running.
echo ""
echo "[2c/6] Starting database and Redis..."
if ! docker compose -f "$COMPOSE_FILE" up -d --wait postgres redis 2>&1 | sed 's/^/  /'; then
  abort "postgres/redis did not become healthy — see docker compose logs postgres."
fi

# [OP-431] The runtime ROLES must exist before the first migration, the
# grants after the last (step 3d). 0396 grants EXECUTE on
# app_current_org_scope() — called by every RLS policy — only if grc_app
# exists; on a fresh install it did not, the grant was skipped silently, and
# every query of the application failed with "permission denied for function
# app_current_org_scope" (OP-238). CI has run this split since OP-241; the
# deploy path did not. Roles are cluster-wide, so no database is named.
echo ""
echo "[2d/6] Creating runtime roles before migrating (grc_app + grc_worker)..."
PRE_APP_PW=$(grep -E '^GRC_APP_PASSWORD=' "$ENV_FILE" | head -1 | cut -d= -f2-)
PRE_WORKER_PW=$(grep -E '^GRC_WORKER_PASSWORD=' "$ENV_FILE" | head -1 | cut -d= -f2-)
[ -n "$PRE_APP_PW" ] || abort "GRC_APP_PASSWORD is missing from $ENV_FILE."
if ! GRC_APP_PASSWORD="$PRE_APP_PW" GRC_WORKER_PASSWORD="$PRE_WORKER_PW" \
     COMPOSE_FILE="$COMPOSE_FILE" bash /opt/arctos/deploy/provision-grc-app.sh --roles-only 2>&1 | sed 's/^/  /'; then
  abort "provision-grc-app.sh --roles-only failed; migrating without the roles would skip the RLS function grant (OP-238)."
fi

echo ""
echo "[3/6] Applying migrations (ledger runner, errors abort)..."

MIGRATE_DBS=(grc_platform)
if [ -d /opt/arctos/tenants ]; then
  for tdir in /opt/arctos/tenants/*/; do
    [ -d "$tdir" ] || continue
    MIGRATE_DBS+=("grc_$(basename "$tdir")")
  done
fi

DB_PASSWORD_VALUE=$(grep -E '^DB_PASSWORD=' "$ENV_FILE" | head -1 | cut -d= -f2-)
[ -n "$DB_PASSWORD_VALUE" ] || abort "DB_PASSWORD is missing from $ENV_FILE — migrations cannot run."

for DB_NAME in "${MIGRATE_DBS[@]}"; do
  echo "  DB: $DB_NAME"
  # #S13-23: NOT `exec`. That runs the command in the RUNNING container,
  # i.e. in the image of the PREVIOUS version — the migration run thereby
  # permanently used the code and SQL files of the last deploy, while the
  # freshly built image stood next to it. On 10.09.2026 the unrepaired
  # version of 0300/0315 therefore ran against production. `run --rm` starts
  # a new container from the image just built; --no-deps, because the
  # database is already running.
  if ! docker compose -f "$COMPOSE_FILE" run --rm --no-deps -T \
        -e DATABASE_URL="postgresql://grc:${DB_PASSWORD_VALUE}@postgres:5432/${DB_NAME}" \
        worker sh -c 'cd /app && npx tsx packages/db/src/migrate-all.ts' 2>&1 | sed 's/^/    /'; then
    abort "Migration on $DB_NAME FAILED.
  The ledger (_arctos_migrations) records what was applied; the error
  message is above. Before 2026-08-31 exactly this error was swallowed
  and the deploy reported success (#S13-04b).
  Pre-Deploy-Backup: /opt/arctos/backups/*-${PREDEPLOY_BACKUP_LABEL:-pre-migration}*
  Rollback:          sudo bash /opt/arctos/deploy/rollback.sh --list"
  fi
done

# ── 3b. Catalogue baseline top-up (idempotent) ────────────
# All catalogues are scope='platform'. Older tenants (from before the
# catalogue seeder was introduced in create-tenant.sh) have no frameworks.
# The seeds are idempotent via ON CONFLICT DO NOTHING → simply load
# them again, rows that already exist are skipped.
echo ""
echo "[3b/6] Catalogue baseline top-up (idempotent, all DBs)..."
SEEDER=/opt/arctos/deploy/seed-catalogs.sh
if [ -f "$SEEDER" ]; then
  chmod +x "$SEEDER" 2>/dev/null || true
  echo "  → grc_platform"
  bash "$SEEDER" grc_platform 2>&1 | sed 's/^/    /' || true
  if [ -d /opt/arctos/tenants ]; then
    for tdir in /opt/arctos/tenants/*/; do
      [ -d "$tdir" ] || continue
      TENANT=$(basename "$tdir")
      echo "  → grc_${TENANT}"
      bash "$SEEDER" "grc_${TENANT}" 2>&1 | sed "s/^/    /" || true
    done
  fi
else
  echo "  ERROR: $SEEDER is missing — tenants stay without frameworks!"
fi

# ── 3c. Wave-21+22 reference seed top-up (idempotent) ────
# Beyond the catalogue frameworks, further reference and
# demo seeds do NOT land automatically via the migration loop:
#
#   - seed_esrs_datapoints.sql           → 65 ESRS datapoints (B2)
#                                           POST /esg/metrics needs them,
#                                           otherwise 422 {datapointId:Required}.
#   - seedProgrammeTemplates() (TS)      → 4 standard templates (ISO27001/22301,
#                                           GDPR, ISO42001) — prerequisite for
#                                           seed_demo_13_programmes.sql.
#   - seed_demo_13_programmes.sql        → 2 journey instances (ISO 27001 Cert
#                                           2026 + GDPR roadmap) for the
#                                           main/demo DB grc_platform.
#   - seed_demo_14_july_features.sql     → demo data for the July 2026 features
#                                           (process map, approval chain,
#                                           management review cockpit, DMS
#                                           effective dating + e-signature,
#                                           risk acceptance, retention) —
#                                           main DB only, like seed_demo_13.
#
# All seeds are idempotent (ON CONFLICT DO NOTHING) — can run again on every
# update. We seed templates only in the main DB (demo data);
# tenants can create programmes manually.
echo ""
echo "[3c/6] Wave-21+22 Reference-Seed-Top-up..."

# B2: ESG datapoints into every DB (reference data, not demo)
echo "  → seed_esrs_datapoints.sql (all DBs)"
ESRS_FILE=/opt/arctos/packages/db/sql/seed_esrs_datapoints.sql
if [ -f "$ESRS_FILE" ]; then
  docker compose -f "$COMPOSE_FILE" exec -T postgres \
    psql -U grc -d grc_platform -v ON_ERROR_STOP=0 -q -f /dev/stdin \
    < "$ESRS_FILE" 2>&1 | grep -E '^(ERROR|FATAL):' | head -3 | sed 's/^/    /' || true
  if [ -d /opt/arctos/tenants ]; then
    for tdir in /opt/arctos/tenants/*/; do
      [ -d "$tdir" ] || continue
      TENANT=$(basename "$tdir")
      docker compose -f "$COMPOSE_FILE" exec -T postgres \
        psql -U grc -d "grc_${TENANT}" -v ON_ERROR_STOP=0 -q -f /dev/stdin \
        < "$ESRS_FILE" 2>&1 | grep -E '^(ERROR|FATAL):' | head -3 | sed 's/^/    /' || true
    done
  fi
else
  echo "    (file missing — skipped)"
fi

# B6: programme templates (TS seeder) + demo journeys for the main DB only.
# Templates must run BEFORE the journeys (FK lookup on
# programme_template.code). Runs in the worker container, because its
# image (Dockerfile.worker) copies the whole source tree along
# (`COPY . .`) — the web image only copies drizzle/ + sql/ and has
# no packages/db/src/ available at runtime.
# Programme templates are reference data (standard templates), not demo
# content — they stay unconditional. Only the two seed_demo_* files are gated.
echo "  → programme-templates (TS seeder via worker, Main-DB only)"
# [OP-311] `exec` needs a RUNNING worker, and since OP-298 there is none at
# this point: 2b stops the workers for the migration window and 4 restarts
# them. On 2026-10-09 this step therefore reported `service "worker" is not
# running`, the `|| echo` swallowed it, and the deploy stayed green while the
# programme templates -- reference data, not demo content -- went unseeded.
# A regression of the OP-298 fix, and visible only in the log.
#
# `run --rm --no-deps` starts a one-off container from the freshly built image,
# exactly as step 3 does for the migrations, and works whether the service is
# up or not.
docker compose -f "$COMPOSE_FILE" run --rm --no-deps -T worker \
  sh -c "cd /app && npx tsx packages/db/src/seeds/run-programme-templates.ts" 2>&1 \
  | sed 's/^/    /' || echo "    (seeder error — reference data may be missing, check manually)"

# ── #S13-20: DEMO SEEDS ONLY WITH EXPLICIT CONSENT ─────────────────────
# Both demo seeds ran here UNCONDITIONALLY on every production update against
# the main DB `grc_platform` — without checking SEED_DEMO_DATA, NODE_ENV
# or ALLOW_DEMO_SEED_IN_PROD. The deploy path thereby bypassed exactly the
# protective measure that is built into the entrypoint for the same purpose
# (#SEC-F04, docker-entrypoint.sh:71-77).
#
# Effect: the production main DB permanently contained demo business data
# ("ISO 27001 Cert 2026", "DSGVO Roadmap", Meridian demo org), which was
# counted in reports, dashboards, KRI aggregates and AI retrieval.
# In a product whose outputs serve as compliance evidence, mixing
# demo and real data is an integrity defect.
# According to its own comment, `seed_demo_14` additionally writes into the
# hash chain.
if [ "${ALLOW_DEMO_SEED_IN_PROD:-false}" != "true" ]; then
  echo "  → demo seeds SKIPPED (#S13-20)."
  echo "    seed_demo_13_programmes.sql and seed_demo_14_july_features.sql"
  echo "    write demo business data into the productive main DB. Apply them"
  echo "    only with ALLOW_DEMO_SEED_IN_PROD=true — and only on a"
  echo "    demo instance."
else
  echo "  → CAUTION: ALLOW_DEMO_SEED_IN_PROD=true — demo seeds are being applied."
  deploy_record "demo-seed" "ALLOW_DEMO_SEED_IN_PROD=true — demo data in grc_platform"

echo "  → seed_demo_13_programmes.sql (Main-DB only)"
DEMO_PROG=/opt/arctos/packages/db/sql/seed_demo_13_programmes.sql
if [ -f "$DEMO_PROG" ]; then
  docker compose -f "$COMPOSE_FILE" exec -T postgres \
    psql -U grc -d grc_platform -v ON_ERROR_STOP=0 -q -f /dev/stdin \
    < "$DEMO_PROG" 2>&1 | grep -E '^(ERROR|FATAL):' | head -3 | sed 's/^/    /' || true
fi

# July 2026 features: map, approval chain/acknowledgement, management
# review cockpit, DMS effective dating + e-signature (hash chain via
# pgcrypto), risk acceptance + authority, retention policy. Main DB only
# (demo data of the Meridian demo org). ON_ERROR_STOP=1, because the seed is a
# BEGIN/COMMIT transaction — partial execution would leave the hash chain
# inconsistent.
echo "  → seed_demo_14_july_features.sql (Main-DB only)"
DEMO_JULY=/opt/arctos/packages/db/sql/seed_demo_14_july_features.sql
if [ -f "$DEMO_JULY" ]; then
  docker compose -f "$COMPOSE_FILE" exec -T postgres \
    psql -U grc -d grc_platform -v ON_ERROR_STOP=1 -q -f /dev/stdin \
    < "$DEMO_JULY" 2>&1 | grep -E '^(ERROR|FATAL):' | head -3 | sed 's/^/    /' || true
fi
fi  # end of ALLOW_DEMO_SEED_IN_PROD (#S13-20)

# ── 3d. Provision the grc_app role (#SEC-F01) ─────────────
# After the migrations (the tables exist) and BEFORE the container restart:
# create/refresh the non-superuser role grc_app and set least-privilege
# grants on all DBs. Only then may web+worker restart with
# APP_DATABASE_URL=grc_app. ALTER DEFAULT PRIVILEGES covers future
# tables. Also closes #SEC-F09 (FORCE RLS on organization).
# [#S13-04d] Errors here had NO CONSEQUENCES: if provisioning failed,
# "WARNING:" was printed and the containers were restarted anyway with
# APP_DATABASE_URL=grc_app:… — the app then could not
# connect. If GRC_APP_PASSWORD was missing, the role was not created at all,
# again only with a warning. Both now abort.
#
# In addition (WP2/S01-09, WP9): the role `grc_worker` is created as well.
# Without it the worker container no longer starts — that is intentional, but
# it has to happen in the deploy path, not in the operator's head.
echo ""
echo "[3d/6] Provisioning the runtime roles (grc_app + grc_worker)..."
GRC_APP_PW=$(grep -E '^GRC_APP_PASSWORD=' "$ENV_FILE" | head -1 | cut -d= -f2-)
GRC_WORKER_PW=$(grep -E '^GRC_WORKER_PASSWORD=' "$ENV_FILE" | head -1 | cut -d= -f2-)
PROVISION=/opt/arctos/deploy/provision-grc-app.sh
[ -n "$GRC_APP_PW" ] || abort "GRC_APP_PASSWORD is missing from $ENV_FILE.
  Without the non-superuser role grc_app the application runs as superuser
  and every RLS policy is ineffective (#S13-09/#S13-10). The env
  migration step [1b] normally generates the value itself."
[ -n "$GRC_WORKER_PW" ] || abort "GRC_WORKER_PASSWORD is missing from $ENV_FILE.
  Since the remediation the worker connects as grc_worker (BYPASSRLS, no
  SUPERUSER, WP2/S01-09) and does not start without the variable."
[ -f "$PROVISION" ] || abort "$PROVISION is missing — runtime roles cannot be provisioned."

chmod +x "$PROVISION" 2>/dev/null || true
PROV_DBS=(grc_platform)
if [ -d /opt/arctos/tenants ]; then
  for tdir in /opt/arctos/tenants/*/; do
    [ -d "$tdir" ] || continue
    PROV_DBS+=("grc_$(basename "$tdir")")
  done
fi
if ! GRC_APP_PASSWORD="$GRC_APP_PW" GRC_WORKER_PASSWORD="$GRC_WORKER_PW" \
     COMPOSE_FILE="$COMPOSE_FILE" bash "$PROVISION" "${PROV_DBS[@]}" 2>&1 | sed 's/^/  /'; then
  abort "provision-grc-app.sh failed. Restarting the containers with
  APP_DATABASE_URL=grc_app after that would be a deploy into a
  connection error (#S13-04d)."
fi

# ── 4. Restart the main containers (web + worker) ─────────
echo ""
echo "[4/6] Restarting the main containers (web + worker)..."
# Only start sidecars when they are enabled in the .env (2026-07-24:
# ClamAV helped cause a host OOM on the 16 GB server — anyone who wants the
# scan sets CLAMAV_HOST actively; MinIO only with STORAGE_BACKEND=s3).
# [OP-331] These two lines asked for `minio` and `minio-init` until
# 2026-10-14, and #S06-09 had removed both services from
# docker-compose.production.yml in favour of `garage` / `garage-init` (the
# MinIO community image carried unfixed CVEs). Every deploy therefore printed
# `no such service: minio` twice, and `|| true` swallowed it.
#
# The noise was the smaller half. `web` depends_on postgres and redis only --
# not on object storage -- and this script never named `garage` anywhere, so a
# deploy with STORAGE_BACKEND=s3 started no object storage at all and never ran
# the idempotent `garage-init` bootstrap that replaced `minio-init`. It went
# unnoticed because `garage` carries `restart: unless-stopped`: once started by
# hand it survives reboots, so an existing host looks healthy while a fresh
# install gets no bucket and no access key.
#
# The `miniodata` volume stays untouched (it holds the pre-migration objects;
# see docker-compose.production.yml and MIGRATION.md).
if grep -q '^STORAGE_BACKEND=s3' "$ENV_FILE" 2>/dev/null; then
  docker compose -f "$COMPOSE_FILE" up -d garage 2>&1 | tail -2 || true
  # [OP-435] The bootstrap runs here, on the host: the garage image has no
  # shell, so the former `garage-init` container never started. Each garage
  # command runs inside the garage container, where the CLI reaches its node.
  # Idempotent; a failure is reported, not fatal, as before. The full output
  # (bucket and key listings) goes to a log; only its own lines are shown.
  s3_env() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2- || true; }
  GARAGE_LOG=/tmp/arctos-garage-bootstrap.log
  if S3_BUCKET="$(s3_env S3_BUCKET)" \
     S3_ACCESS_KEY_ID="$(s3_env S3_ACCESS_KEY_ID)" \
     S3_SECRET_ACCESS_KEY="$(s3_env S3_SECRET_ACCESS_KEY)" \
     GARAGE_ZONE="$(s3_env GARAGE_ZONE)" \
     GARAGE_CAPACITY="$(s3_env GARAGE_CAPACITY)" \
     GARAGE_BIN="docker compose -f $COMPOSE_FILE exec -T garage /garage" \
     sh /opt/arctos/deploy/garage/bootstrap/garage-bootstrap.sh >"$GARAGE_LOG" 2>&1; then
    grep -E "^garage-bootstrap:" "$GARAGE_LOG" | sed 's/^/  /'
  else
    echo "  WARN: garage bootstrap failed (full output: $GARAGE_LOG):"
    tail -10 "$GARAGE_LOG" | sed 's/^/    /'
  fi
else
  echo "  Object storage skipped (STORAGE_BACKEND != s3)"
fi
if grep -q '^CLAMAV_HOST=' "$ENV_FILE" 2>/dev/null; then
  docker compose -f "$COMPOSE_FILE" up -d clamav 2>&1 | tail -2 || true
else
  echo "  ClamAV skipped (CLAMAV_HOST not active in .env)"
  docker compose -f "$COMPOSE_FILE" stop clamav 2>/dev/null || true
fi
docker compose -f "$COMPOSE_FILE" up -d --force-recreate web worker 2>&1 | tail -5

# ── #S13-22 / #S13-13: WAIT for "healthy" instead of looking at "running" ──
# `--force-recreate` stops and starts; there is no second replica and
# therefore no real zero downtime (that needs two replicas behind Caddy —
# documented as an operator item in docs/runbook.md §6). What is
# established here is a CONTROLLED window: since the remediation both
# containers have a HEALTHCHECK (#S13-13), and the deploy waits for
# it, instead of seeing "running" after 5 seconds and moving on. A
# hanging Node process is "running" and dead nonetheless.
wait_healthy() {
  local svc="$1" timeout="${2:-300}" waited=0 cid state health
  cid=$(docker compose -f "$COMPOSE_FILE" ps -q "$svc" 2>/dev/null | head -1)
  if [ -z "$cid" ]; then echo "  ERROR: container for '$svc' does not exist."; return 1; fi
  while [ "$waited" -lt "$timeout" ]; do
    state=$(docker inspect -f '{{.State.Status}}' "$cid" 2>/dev/null || echo unknown)
    health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null || echo none)
    case "$state:$health" in
      running:healthy) echo "  $svc: healthy after ${waited}s"; return 0 ;;
      running:none)
        # Image without HEALTHCHECK (an older image in circulation) — then
        # only "running" remains, and that is logged explicitly as a weaker
        # statement.
        sleep 10; waited=$((waited + 10))
        if [ "$waited" -ge 30 ]; then
          echo "  $svc: running, but the image has no HEALTHCHECK —"
          echo "         a weaker statement than 'healthy' (#S13-13)."
          return 0
        fi ;;
      exited:*|dead:*)
        echo "  $svc: status '$state' — container has exited."; return 1 ;;
      *:unhealthy)
        echo "  $svc: HEALTHCHECK reports 'unhealthy'."; return 1 ;;
      *) sleep 5; waited=$((waited + 5)) ;;
    esac
  done
  echo "  $svc: neither healthy nor exited after ${timeout}s (status $state/$health)."
  return 1
}

DEPLOY_UNHEALTHY=0
for svc in web worker; do
  if ! wait_healthy "$svc" 300; then
    DEPLOY_UNHEALTHY=1
    echo "  Latest logs ($svc):"
    docker compose -f "$COMPOSE_FILE" logs --tail=40 "$svc" 2>&1 | sed 's/^/    /'
  fi
done

if [ "$DEPLOY_UNHEALTHY" = "1" ]; then
  echo ""
  echo "  The main containers are NOT healthy after the update — attempting"
  echo "  a rollback to the previous image ${OLD_COMMIT:0:12} (#S13-05)."
  if bash /opt/arctos/deploy/rollback.sh --image "${OLD_COMMIT:0:12}" 2>&1 | sed 's/^/    /'; then
    abort "Update failed, image rollback to ${OLD_COMMIT:0:12} carried out.
  The DATABASE is NOT rolled back — migrations run forwards.
  If the migration was the cause: sudo bash deploy/rollback.sh --db --list"
  else
    abort "Update failed AND the image rollback failed.
  Immediately: sudo bash /opt/arctos/deploy/rollback.sh --list"
  fi
fi

# ── 4b. Make sure tenant worker services exist (backfill) ─
# Older tenants were created before the per-tenant worker architecture
# was introduced and only have web-<name> in their docker-compose.yml. That
# means: no cron processing per tenant (programme deadlines, SoA
# sync, NIS2 reminders etc. are lost). The helper is idempotent —
# it regenerates docker-compose.yml with web + worker, preserves the
# existing host port. A backup is stored once as .pre-worker-backup.
echo ""
echo "[4b/6] Ensuring the tenant worker service (idempotent)..."
HELPER=/opt/arctos/deploy/ensure-tenant-worker.sh
if [ -f "$HELPER" ]; then
  chmod +x "$HELPER" 2>/dev/null || true
  bash "$HELPER" 2>&1 | sed 's/^/  /' || true
else
  echo "  WARNING: $HELPER is missing — existing tenants get no worker"
fi

# ── 5. Restart all tenant containers ─────────────────────
echo ""
echo "[5/6] Restarting the tenant containers (web + worker)..."
# [OP-273] Tenants run EXACTLY the images step 2 built — no rebuild here.
#
# This step used to run `docker compose up -d --force-recreate --build` per
# tenant. The tenant compose declares `image: ghcr.io/arctos/grc-web:latest`
# plus its own `build:` block WITHOUT the GIT_SHA/GIT_BRANCH/BUILD_TIME build
# args, so every tenant rebuilt the application from scratch and moved the
# `:latest` tag onto that build. Three effects, all measured on 2026-09-15:
#   * the image the MAIN web container runs lost its name (`<none>`, 0B), so
#     the rollback snapshot of the next deploy could not tag it — no
#     `arctos-rollback/grc-web:*` image existed for any recent deploy;
#   * tenants ran a separately built artefact without its revision baked in,
#     never checked by the pilot-readiness step;
#   * tenant workers built their own images under per-tenant names.
#
# A `docker-compose.override.yml` in each tenant directory pins both services
# to the images step 2 built. Compose merges that file automatically, so a
# manual `docker compose up -d` in the tenant directory uses the same pins.
MAIN_IMAGES=$(docker compose -f "$COMPOSE_FILE" config --images 2>/dev/null || true)
MAIN_WEB_IMAGE=$(printf '%s\n' "$MAIN_IMAGES" | grep -i 'grc-web' | head -1 || true)
MAIN_WORKER_IMAGE=$(printf '%s\n' "$MAIN_IMAGES" | grep -i 'grc-worker' | head -1 || true)
if [ -d /opt/arctos/tenants ] && { [ -z "$MAIN_WEB_IMAGE" ] || [ -z "$MAIN_WORKER_IMAGE" ]; }; then
  abort "Main image names not resolvable from $COMPOSE_FILE (web='$MAIN_WEB_IMAGE', worker='$MAIN_WORKER_IMAGE') — tenants not restarted."
fi
# [OP-440] Connection pools of the tenant instances, see the override below.
tenant_pool() {
  local v
  v=$(grep -E "^$1=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2- || true)
  case "$v" in ''|*[!0-9]*) echo "$2" ;; *) echo "$v" ;; esac
}
TENANT_POOL_MAX=$(tenant_pool TENANT_DB_POOL_MAX 5)
TENANT_REQUEST_POOL_MAX=$(tenant_pool TENANT_DB_REQUEST_POOL_MAX 15)
TENANT_LOCK_POOL_MAX=$(tenant_pool TENANT_DB_LOCK_POOL_MAX 12)

# [OP-489] The file volumes (uploads, reports, branding) of the instances
# were created with a root-owned mount point while web and worker run as uid
# 1001: every file write on the tenants failed with EACCES, on the main
# instance the programme evidence and the branding logos. New volumes take
# the ownership from the image now; this repairs the existing ones. It only
# touches entries that are not owned by 1001, so a repaired volume costs one
# `find`.
repair_file_volumes() {
  # $1 = compose project (main instance: arctos, tenant: its name)
  local vol fixed
  for vol in $(docker volume ls -q --filter "label=com.docker.compose.project=$1" |
               grep -E '_(uploads|reports|branding)$' || true); do
    fixed=$(docker run --rm --network none --user 0:0 --entrypoint sh \
      -v "$vol:/v" "$MAIN_WEB_IMAGE" \
      -c 'n=$(find /v ! -user 1001 | wc -l); [ "$n" -eq 0 ] || find /v ! -user 1001 -exec chown 1001 {} +; echo "$n"' \
      2>&1 | tail -1)
    case "$fixed" in
      0) ;;
      ''|*[!0-9]*) echo "    WARNING: owner of volume $vol not checked: $fixed" ;;
      *) echo "    volume $vol: owner of $fixed entries set to 1001" ;;
    esac
  done
}
if [ -n "$MAIN_WEB_IMAGE" ]; then
  echo "  File volumes of the main instance"
  repair_file_volumes arctos
fi

if [ -d /opt/arctos/tenants ]; then
  echo "  Images: web=$MAIN_WEB_IMAGE worker=$MAIN_WORKER_IMAGE"
  echo "  Pools:  base=$TENANT_POOL_MAX request=$TENANT_REQUEST_POOL_MAX lock=$TENANT_LOCK_POOL_MAX"
  for tdir in /opt/arctos/tenants/*/; do
    [ -d "$tdir" ] || continue
    TENANT=$(basename "$tdir")
    echo "  Tenant: $TENANT"
    cd "$tdir"
    PIN="${tdir%/}/docker-compose.override.yml"
    PIN_MARK="# ARCTOS image pin — generated by deploy/update-all.sh (OP-273)"
    if [ -f "$PIN" ] && ! head -1 "$PIN" | grep -qF "$PIN_MARK"; then
      echo "    WARNING: $PIN exists and was not written by this script — tenant not restarted."
      cd /opt/arctos
      continue
    fi
    # Image pins, pool sizes ([OP-440]; TENANT_DB_*_MAX in .env override them)
    # and the file volumes ([OP-489]), see the script.
    TENANT_POOL_MAX="$TENANT_POOL_MAX" \
      TENANT_REQUEST_POOL_MAX="$TENANT_REQUEST_POOL_MAX" \
      TENANT_LOCK_POOL_MAX="$TENANT_LOCK_POOL_MAX" \
      bash /opt/arctos/deploy/tenant-compose-override.sh \
        "$tdir" "$MAIN_WEB_IMAGE" "$MAIN_WORKER_IMAGE" > "$PIN"
    repair_file_volumes "$TENANT"
    docker compose up -d --force-recreate --no-build 2>&1 | tail -3

    # Worker health check per tenant: shows immediately whether the cron
    # engine for this tenant is running or stuck in a crash loop.
    sleep 3
    # [OP-273] `|| true`: without a match grep returns 1, and under
    # `set -euo pipefail` a failing assignment ends the deploy silently — the
    # OP-266 pattern. A tenant without a worker service would have hit it.
    WORKER_STATE=$(docker compose ps --format json "worker-$TENANT" 2>/dev/null | grep -oP '"State":"\K[^"]+' | head -1 || true)
    if [ -n "$WORKER_STATE" ] && [ "$WORKER_STATE" != "running" ]; then
      echo "    WARNING: worker-$TENANT not 'running' (currently: $WORKER_STATE)"
      docker compose logs --tail=15 "worker-$TENANT" 2>&1 | sed 's/^/      /'
    fi
    cd /opt/arctos
  done
fi

# ── 6. Health gate (#S13-04c) ─────────────────────────────
# This used to print `$CODE` and NEVER compare it. A deploy after which
# the application returned HTTP 500 ended with
#   main (127.0.0.1:3000)   HTTP 500
#   Update complete: <sha>
# and exit code 0. The operator saw a success message.
echo ""
echo "[6/6] Health-Gate..."
sleep 5

HEALTH_FAILED=0

check_endpoint() {
  # $1 = label, $2 = URL, $3 = expected status code
  local label="$1" url="$2" want="${3:-200}" code
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$url" 2>/dev/null || echo "000")
  printf "  %-42s HTTP %s (expected %s)\n" "$label" "$code" "$want"
  if [ "$code" != "$want" ]; then
    HEALTH_FAILED=$((HEALTH_FAILED + 1))
    return 1
  fi
  return 0
}

# Main: /api/v1/health is the statement about the application, /login only
# the one about the HTTP server.
check_endpoint "main /api/v1/health" "http://127.0.0.1:3000/api/v1/health" 200 || true
check_endpoint "main /login"         "http://127.0.0.1:3000/login"         200 || true
HEALTH_URLS=("main|http://127.0.0.1:3000/api/v1/health")

# Tenants
if [ -d /opt/arctos/tenants ]; then
  for tdir in /opt/arctos/tenants/*/; do
    [ -d "$tdir" ] || continue
    TENANT=$(basename "$tdir")
    PORT=$(cd "$tdir" && docker compose ps --format json 2>/dev/null | grep -oP '"Publishers":\[\{[^}]*"PublishedPort":\K[0-9]+' | head -1)
    if [ -n "$PORT" ]; then
      check_endpoint "$TENANT /api/v1/health" "http://127.0.0.1:$PORT/api/v1/health" 200 || true
      HEALTH_URLS+=("$TENANT|http://127.0.0.1:$PORT/api/v1/health")
    else
      echo "  WARNING: port for tenant $TENANT could not be determined — not checked."
      HEALTH_FAILED=$((HEALTH_FAILED + 1))
    fi
  done
fi

# Schema drift after the migration (ADR-014 deploy gate). The endpoint is
# admin-authenticated; without a cookie it returns 401 — that is still a
# statement (the router is alive). The content comparison belongs in monitoring
# (scripts/ops-metrics.mjs).
DRIFT_CODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 \
  "http://127.0.0.1:3000/api/v1/health/schema-drift" 2>/dev/null || echo "000")
printf "  %-42s HTTP %s\n" "main /health/schema-drift (401 = ok)" "$DRIFT_CODE"

if [ "$HEALTH_FAILED" -gt 0 ]; then
  echo ""
  echo "  $HEALTH_FAILED health check(s) failed."
  echo "  Attempting a rollback to the previous image ${OLD_COMMIT:0:12}."
  bash /opt/arctos/deploy/rollback.sh --image "${OLD_COMMIT:0:12}" 2>&1 | sed 's/^/    /' || true
  abort "Deploy not healthy after the restart ($HEALTH_FAILED checks red).
  Before 2026-08-31 exactly this case ended with 'update complete' and
  exit 0 (#S13-04c)."
fi

# [OP-489] File storage. The health probe stays 200 when the app cannot write
# its file directories (a restart or an image rollback would not change a
# volume's owner), but reports `"storage":"not_writable"`. Until now nothing
# looked at it, and on the tenants every upload failed unnoticed.
STORAGE_FAILED=""
for entry in "${HEALTH_URLS[@]}"; do
  label="${entry%%|*}"
  body=$(curl -s --max-time 10 "${entry#*|}" 2>/dev/null || true)
  if printf '%s' "$body" | grep -q '"storage":"not_writable"'; then
    printf "  %-42s %s\n" "$label file storage" "NOT WRITABLE"
    STORAGE_FAILED="$STORAGE_FAILED $label"
  else
    printf "  %-42s %s\n" "$label file storage" "ok"
  fi
done
if [ -n "$STORAGE_FAILED" ]; then
  abort "File storage not writable on:$STORAGE_FAILED.
  The container log names the directories ('health probe: file storage not
  writable'). Check the owner of the volumes behind them (uid 1001)."
fi

# ── 6b. Pilot-readiness checks against the deployed instance (#OP-271) ──
#
# `scripts/pilot-readiness-gate.sh` used to be a pre-merge CI job against a
# staging URL. It could never pass there: nothing deploys a PR's commit to
# staging, so its build-SHA check failed by construction, and the STAGING_*
# secrets were never set — every PR since #S13-30 was red on it. Here it runs
# against the instance this script has just built from $NEW_COMMIT, so the
# SHA check is true by construction and no admin password has to live in
# GitHub.
#
# Read-only by default: the write checks (A1/B4/C3) would put test findings,
# control tests and contracts into the audit trail of a real instance on every
# deploy. PILOT_GATE_MODE=full is for a disposable staging instance only.
#
# Not configured is NOT silent (#S13-30): it is printed and recorded in the
# deploy history. On failure there is no automatic rollback — the containers
# already passed the health gate, and a failing acceptance check (e.g. hash
# chain) is not something an image rollback repairs. The deploy is marked
# failed and the operator decides.
echo ""
echo "[6b/6] Pilot-readiness checks (main instance)..."
env_value() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2- || true; }
PILOT_EMAIL="$(env_value PILOT_GATE_ADMIN_EMAIL)"
PILOT_PASSWORD="$(env_value PILOT_GATE_ADMIN_PASSWORD)"
PILOT_MODE="$(env_value PILOT_GATE_MODE)"
PILOT_ORG="$(env_value PILOT_GATE_ORG_ID)"
PILOT_SCRIPT=/opt/arctos/scripts/pilot-readiness-gate.sh
# The checks log in, so they must use the PUBLIC https URL, not
# http://127.0.0.1:3000. With AUTH_URL on https, Auth.js issues its CSRF and
# session cookies as `__Host-…` / `__Secure-…` with the Secure flag, and curl
# does not send those over plain http: the CSRF check fails silently, the
# login "succeeds" with HTTP 200, and no session exists. That is exactly how
# the first run of this step failed on 2026-09-15 ("Session not established
# after login"). Going through the public URL also exercises Caddy and TLS,
# which is what a user hits.
PILOT_URL="$(env_value AUTH_URL)"
[ -n "$PILOT_URL" ] || PILOT_URL="$(env_value NEXTAUTH_URL)"

if [ -z "$PILOT_URL" ]; then
  echo "  NOT RUN: neither AUTH_URL nor NEXTAUTH_URL is set in $ENV_FILE."
  deploy_record "pilot-gate-skipped" "no AUTH_URL/NEXTAUTH_URL"
elif [ -z "$PILOT_EMAIL" ] || [ -z "$PILOT_PASSWORD" ]; then
  echo "  NOT RUN: PILOT_GATE_ADMIN_EMAIL / PILOT_GATE_ADMIN_PASSWORD are not set in $ENV_FILE."
  echo "  Use a dedicated admin account for the checks, not your own login."
  deploy_record "pilot-gate-skipped" "PILOT_GATE_ADMIN_EMAIL/PASSWORD not configured"
elif ! command -v jq >/dev/null 2>&1; then
  echo "  NOT RUN: jq is not installed (apt-get install -y jq)."
  deploy_record "pilot-gate-skipped" "jq not installed"
elif [ ! -f "$PILOT_SCRIPT" ]; then
  echo "  NOT RUN: $PILOT_SCRIPT not found."
  deploy_record "pilot-gate-skipped" "script missing"
else
  if STAGING_URL="$PILOT_URL" \
     STAGING_ADMIN_EMAIL="$PILOT_EMAIL" \
     STAGING_ADMIN_PASSWORD="$PILOT_PASSWORD" \
     STAGING_DEMO_ORG_ID="$PILOT_ORG" \
     PILOT_GATE_MODE="${PILOT_MODE:-read-only}" \
     EXPECTED_STAGING_SHA="$NEW_COMMIT" \
     bash "$PILOT_SCRIPT" 2>&1 | sed 's/^/  /'; then
    echo "  Pilot-readiness checks passed."
  else
    abort "Pilot-readiness checks FAILED against $NEW_COMMIT (see above).
  The new version IS running and passed the health gate; it was not rolled
  back automatically, because a failed acceptance check is not necessarily
  fixed by an older image. Roll back deliberately if needed:
    sudo bash /opt/arctos/deploy/rollback.sh --image ${OLD_COMMIT:0:12}"
  fi
fi

deploy_record "success" "$NEW_COMMIT deployed, all health checks green"

echo ""
echo "============================================="
echo "  Update complete: $NEW_COMMIT"
echo "  All health checks green."
echo "  Log:       $DEPLOY_LOG"
if [ -n "$PREDEPLOY_BACKUP_LABEL" ]; then
  echo "  Pre-Deploy-Backup: /opt/arctos/backups/*-${PREDEPLOY_BACKUP_LABEL}*"
fi
echo "  Rollback:  sudo bash /opt/arctos/deploy/rollback.sh --list"
echo "============================================="
