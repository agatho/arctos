#!/bin/bash
# ============================================================================
# ARCTOS — Provision the non-superuser runtime role `grc_app`  (#SEC-F01)
#
# The application must connect to PostgreSQL as a NON-superuser so that
# Row-Level Security is actually enforced at runtime. The historical prod
# config connected as `grc` (SUPERUSER + BYPASSRLS), which silently disabled
# every RLS policy — a cross-tenant blast radius across all databases.
#
# This script (idempotent) creates/refreshes the login role `grc_app` with
# LEAST privilege — no SUPERUSER, CREATEDB, CREATEROLE or BYPASSRLS — and
# grants it exactly the DML it needs (SELECT/INSERT/UPDATE/DELETE on tables,
# USAGE/SELECT on sequences, EXECUTE on functions) on the given database(s).
# ALTER DEFAULT PRIVILEGES covers objects that FUTURE migrations create.
#
# IMPORTANT: grc_app is deliberately NOT the OWNER of any table. Table owners
# bypass RLS unless FORCE ROW LEVEL SECURITY is set; keeping ownership with
# `grc` and handing grc_app only GRANTs means the RLS policies always apply.
#
# It also closes #SEC-F09: `ALTER TABLE organization FORCE ROW LEVEL SECURITY`
# (the one tenant-root table that was missing FORCE).
#
# Usage:
#   GRC_APP_PASSWORD=... sudo -E bash deploy/provision-grc-app.sh <DB> [<DB> ...]
#   GRC_APP_PASSWORD=... sudo -E bash deploy/provision-grc-app.sh grc_platform
#
# Local dev (no docker compose — talk to localhost:5432 directly):
#   DIRECT_PSQL=1 GRC_APP_PASSWORD=grc_app_dev_password \
#     bash deploy/provision-grc-app.sh grc_platform
#
# Environment:
#   GRC_APP_PASSWORD  (required)  login password for role grc_app
#   COMPOSE_FILE      default /opt/arctos/docker-compose.production.yml
#   PGSUPERUSER       default grc  (owner role that runs CREATE ROLE + GRANTs)
#   DIRECT_PSQL=1     bypass docker compose and use a local psql binary
#                     (honours PGHOST/PGPORT/PGUSER/PGPASSWORD; dev defaults
#                     localhost:5432 / grc / grc_dev_password)
#   GRC_WORKER_PASSWORD  (optional) — see S01-09 below
#
# ----------------------------------------------------------------------------
# [ARCTOS-FULL-2026-08-31 / WP2 · S01-09] The role `grc_worker`
# ----------------------------------------------------------------------------
# Today the worker connects as SUPERUSER `grc`, because it runs cross-org
# system jobs (docker-compose.production.yml deliberately does not set
# APP_DATABASE_URL there, ci.yml even enforces that). The decision is
# understandable, the chosen role is not: besides BYPASSRLS, SUPERUSER also
# brings `COPY FROM PROGRAM`, `ALTER SYSTEM` and owner rights on every
# object — none of which a cron job needs.
#
# If `GRC_WORKER_PASSWORD` is set, this script additionally creates the role
# `grc_worker`: NOSUPERUSER, NOCREATEDB, NOCREATEROLE, but BYPASSRLS. It
# does exactly what the worker needs (cross-org reading and
# writing), and nothing beyond that.
#
# Switching the worker deployment to this role is NOT part of WP2:
# `docker-compose.production.yml` and `.github/workflows/ci.yml` belong to
# WP10, the worker processes to WP9. Handed over in
# /work/audit/remediation/WP2.md. Until then the worker stays superuser and
# must set `ARCTOS_ALLOW_PRIVILEGED_DB=true` for that (see the
# startup assertion in packages/db/src/index.ts, S01-10).
# ============================================================================

set -uo pipefail

# ── [ARCTOS-FULL-2026-08-31 · OP-241] Two phases, two points in time ────────
#
# The role `grc_app` must exist BEFORE the migrations: `0396_rls_log_
# tables.sql:117` grants EXECUTE on `app_current_org_scope()` only
# `IF EXISTS (… rolname = 'grc_app')`, and `0398` revokes the blanket
# grant again. If the role is missing during migration, the GRANT silently
# drops out (OP-238).
#
# The grants, on the other hand, must run AFTER the migrations: `GRANT … ON ALL
# TABLES` acts on the tables that exist at the moment of the GRANT. On an
# empty database that is none, and the self-check at the end of phase 2
# says so too — it just could not be heard until OP-240.
#
# That is why, from here on, the script can be split into two modes:
#
#   bash deploy/provision-grc-app.sh --roles-only        # before the migrations
#   bash deploy/provision-grc-app.sh <DB> [<DB> ...]     # afterwards, as before
#
# Without a flag it behaves unchanged (roles + grants + acceptance check), so
# that an existing installation and every previous invocation stay the same.
ROLES_ONLY=0
if [ "${1:-}" = "--nur-rollen" ] || [ "${1:-}" = "--roles-only" ]; then
  ROLES_ONLY=1
  shift
fi

if [ "$ROLES_ONLY" = "0" ] && [ "$#" -lt 1 ]; then
  echo "Usage: GRC_APP_PASSWORD=... bash deploy/provision-grc-app.sh [--roles-only] <DB_NAME> [<DB_NAME> ...]" >&2
  exit 1
fi

if [ -z "${GRC_APP_PASSWORD:-}" ]; then
  echo "ERROR: GRC_APP_PASSWORD is not set — role grc_app needs a password." >&2
  exit 1
fi

COMPOSE_FILE="${COMPOSE_FILE:-/opt/arctos/docker-compose.production.yml}"
PGSUPERUSER="${PGSUPERUSER:-grc}"
DIRECT_PSQL="${DIRECT_PSQL:-0}"

# Escape single quotes for safe embedding in the PASSWORD literal.
ESCAPED_PW="${GRC_APP_PASSWORD//\'/\'\'}"

if [ "$DIRECT_PSQL" != "1" ] && [ ! -f "$COMPOSE_FILE" ]; then
  ALT="/opt/arctos/docker-compose.yml"
  if [ -f "$ALT" ]; then
    COMPOSE_FILE="$ALT"
  else
    echo "ERROR: compose file $COMPOSE_FILE not found (or set DIRECT_PSQL=1)." >&2
    exit 2
  fi
fi

# psql wrapper: reads SQL from stdin, runs it against database $1 as superuser.
# ON_ERROR_STOP=0 so a GRANT on a not-yet-existing object never aborts the
# whole batch; real ERROR lines are surfaced by the caller.
# [ARCTOS-FULL-2026-08-31 · OP-238] Query a single value. `psql_db` reads SQL
# from standard input (`-f -`) and passes no further arguments through —
# a `psql_db "$DB" -tAc "..."` goes nowhere there and returns EMPTY, which
# looks like "function not present". That is exactly how the first version
# of this acceptance check passed silently.
psql_query() {
  local db="$1" sql="$2"
  if [ "$DIRECT_PSQL" = "1" ]; then
    PGHOST="${PGHOST:-localhost}" \
    PGPORT="${PGPORT:-5432}" \
    PGUSER="${PGUSER:-$PGSUPERUSER}" \
    PGPASSWORD="${PGPASSWORD:-grc_dev_password}" \
      psql -tA -q -d "$db" -c "$sql" 2>/dev/null | tr -d '[:space:]'
  else
    docker compose -f "$COMPOSE_FILE" exec -T postgres \
      psql -U "$PGSUPERUSER" -tA -q -d "$db" -c "$sql" 2>/dev/null | tr -d '[:space:]'
  fi
}

psql_db() {
  local db="$1"
  if [ "$DIRECT_PSQL" = "1" ]; then
    PGHOST="${PGHOST:-localhost}" \
    PGPORT="${PGPORT:-5432}" \
    PGUSER="${PGUSER:-$PGSUPERUSER}" \
    PGPASSWORD="${PGPASSWORD:-grc_dev_password}" \
      psql -v ON_ERROR_STOP=0 -q -d "$db" -f -
  else
    docker compose -f "$COMPOSE_FILE" exec -T postgres \
      psql -U "$PGSUPERUSER" -v ON_ERROR_STOP=0 -q -d "$db" -f -
  fi
}

db_exists() {
  local db="$1"
  if [ "$DIRECT_PSQL" = "1" ]; then
    PGHOST="${PGHOST:-localhost}" PGPORT="${PGPORT:-5432}" \
    PGUSER="${PGUSER:-$PGSUPERUSER}" PGPASSWORD="${PGPASSWORD:-grc_dev_password}" \
      psql -qAtc "SELECT 1 FROM pg_database WHERE datname = '$db'" -d postgres 2>/dev/null | grep -q 1
  else
    docker compose -f "$COMPOSE_FILE" exec -T postgres \
      psql -U "$PGSUPERUSER" -qAtc \
      "SELECT 1 FROM pg_database WHERE datname = '$db'" -d postgres 2>/dev/null | grep -q 1
  fi
}

# ── 1. Cluster-global role (create or refresh password + strip privileges) ──
# Roles are cluster-wide, so this only needs to run once; we target the
# maintenance DB `postgres`. Idempotent: CREATE on first run, ALTER after.
echo "[1/2] Ensuring role grc_app (LOGIN, no SUPERUSER/BYPASSRLS)..."
ROLE_SQL=$(cat <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
    CREATE ROLE grc_app LOGIN PASSWORD '${ESCAPED_PW}';
  ELSE
    ALTER ROLE grc_app LOGIN PASSWORD '${ESCAPED_PW}';
  END IF;
END \$\$;
-- Defence in depth: guarantee grc_app can never bypass RLS.
ALTER ROLE grc_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
SQL
)
# [ARCTOS-FULL-2026-08-31 · OP-240] The pattern was `^(ERROR|FATAL):` — with
# an anchor. But psql prefixes an error line with its own location as soon as
# it reads from a file, and `psql_db` reads via `-f -` in exactly that way:
#
#   $ psql -d empty -f - <<< "DO \$\$ BEGIN RAISE EXCEPTION 'x'; END \$\$;"
#   psql:<stdin>:1: ERROR:  x
#
# The anchor never matched that. As a result EVERY error check of this script
# was dead: role creation, worker role and the whole grant block reported
# success without exception, even with aborted SQL — including the
# self-check "grc_app has SELECT on not a single table".
# Measured on 2026-09-09 against an empty database: the script said
# "✓ Grants + default privileges + FORCE RLS set.", while psql
# printed `psql:<stdin>:6: ERROR: … Grants wirkungslos` ("grants ineffective").
#
# When re-measuring, a third error form turned up that the anchor did not
# match either — the rejected connection itself:
#
#   psql: error: connection to server at "localhost" (127.0.0.1), port 5432
#         failed: FATAL:  password authentication failed for user "postgres"
#
# There too the script reported "✓ Role grc_app ready.", although it had not
# executed a single statement. The pattern now covers all three
# forms: an error at the start of the line, an error after psql's location
# note, and psql's own `psql: error:` line.
PSQL_ERROR_PATTERN='^psql: error:|(^|: )(ERROR|FATAL):'

if printf '%s\n' "$ROLE_SQL" | psql_db postgres 2>&1 | grep -E "$PSQL_ERROR_PATTERN"; then
  echo "  WARNING: error while creating/altering role grc_app (see above)." >&2
else
  echo "  ✓ Role grc_app ready."
fi

# ── 1b. Optional: grc_worker (S01-09) ───────────────────────────────────────
# BYPASSRLS without SUPERUSER — for the worker's cross-org system jobs.
if [ -n "${GRC_WORKER_PASSWORD:-}" ]; then
  echo "[1b] Ensuring role grc_worker (BYPASSRLS, no SUPERUSER)..."
  ESCAPED_WORKER_PW="${GRC_WORKER_PASSWORD//\'/\'\'}"
  WORKER_SQL=$(cat <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_worker') THEN
    CREATE ROLE grc_worker LOGIN PASSWORD '${ESCAPED_WORKER_PW}';
  ELSE
    ALTER ROLE grc_worker LOGIN PASSWORD '${ESCAPED_WORKER_PW}';
  END IF;
END \$\$;
-- BYPASSRLS yes (cross-organisation system jobs), SUPERUSER no.
ALTER ROLE grc_worker NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
SQL
)
  if printf '%s\n' "$WORKER_SQL" | psql_db postgres 2>&1 | grep -E "$PSQL_ERROR_PATTERN"; then
    echo "  WARNING: error while creating/altering role grc_worker." >&2
  else
    echo "  ✓ Role grc_worker ready (BYPASSRLS, NOSUPERUSER)."
  fi
fi

# ── 2. Per-DB grants + default privileges + FORCE RLS on organization ──
# [OP-241] In `--roles-only` mode the script ends here: the tables on which
# phase 2 grants privileges are only created by the migrations afterwards.
if [ "$ROLES_ONLY" = "1" ]; then
  echo "[2/2] skipped (--roles-only) — the grants run AFTER the migrations."
  exit 0
fi

echo "[2/2] Grants per database..."
FAILED=0
for DB in "$@"; do
  if ! db_exists "$DB"; then
    echo "  ✗ $DB: database does not exist — skipped." >&2
    FAILED=$((FAILED + 1))
    continue
  fi

  GRANT_SQL=$(cat <<'SQL'
GRANT USAGE ON SCHEMA public TO grc_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO grc_app;

-- Future objects created by the `grc` owner during later migrations
-- inherit the same least-privilege grants automatically.
ALTER DEFAULT PRIVILEGES FOR ROLE grc IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO grc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE grc IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO grc_app;

-- [WP2 · S01-09] Optional worker role: the same DML privileges, but with
-- BYPASSRLS instead of SUPERUSER. Only if the role exists.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO grc_worker';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_worker';
    EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO grc_worker';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE grc IN SCHEMA public
               GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO grc_worker';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE grc IN SCHEMA public
               GRANT USAGE, SELECT ON SEQUENCES TO grc_worker';
  END IF;
END $$;

-- [ARCTOS-FULL-2026-08-31 / WP2 · S01-13] `GRANT EXECUTE ON ALL FUNCTIONS`
-- used to stand here and granted EXECUTE across the board — including on the
-- SECURITY DEFINER functions, which run with superuser rights and bypass
-- RLS. Migration 0398 revokes them from PUBLIC and grants them specifically
-- for the one function the application really calls
-- (`tombstone_audit_entry`). A blanket GRANT here would undo that. Ordinary
-- functions need no explicit GRANT — PUBLIC has EXECUTE on them by default.

-- [ARCTOS-FULL-2026-08-31 / WP2 · S01-04, S01-08] Counterparts to the
-- blanket GRANTs above. `ON ALL TABLES` also covers views and
-- materialized views:
--   * session/account/verification_token have carried deny-all RLS since
--     migration 0392 (Auth.js adapter tables, unused in the code, with the
--     most sensitive columns of the schema). Without a table privilege the
--     error is unambiguous instead of a silent empty result.
--   * Materialized views cannot carry RLS; their content is built across
--     tenants on REFRESH.
DO $$ DECLARE r record; t text; BEGIN
  FOREACH t IN ARRAY ARRAY['session','account','verification_token'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM grc_app', t);
    END IF;
  END LOOP;

  -- [OP-321] registration_request, by name rather than by shape. 0493 creates
  -- it with RLS, FORCE and deliberately no policy, which is what the generic
  -- rule below matches on. But the table has an `org_id` column -- the
  -- organisation that approval creates -- and the permanent RLS guard of 0477
  -- gives EVERY table carrying that column a `<table>_org_isolation` policy
  -- when it finds none. So by the time this script runs, the table has one
  -- policy, the generic rule no longer matches, and the blanket GRANT above
  -- stays: measured on a database built from the migrations on 2026-10-13,
  -- grc_app AND grc_worker each held SELECT/INSERT/UPDATE/DELETE on it.
  --
  -- grc_worker has BYPASSRLS, so for it that policy is not a barrier at all
  -- and the table privilege alone decides whether it can read the queue. The
  -- rows carry an address, a name, a company and a free-text note belonging to
  -- people who have no account yet. Every legitimate caller reaches them
  -- through the SECURITY DEFINER accessors in 0493 and needs no table right.
  --
  -- By name because the shape cannot distinguish this table from a tenant
  -- table: the guard has made them look identical, and `org_id` here is the
  -- organisation a request PRODUCED, not the tenant a row belongs to.
  IF to_regclass('public.registration_request') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON public.registration_request FROM grc_app';
    EXECUTE 'REVOKE ALL ON public.registration_request FROM PUBLIC';
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker') THEN
      EXECUTE 'REVOKE ALL ON public.registration_request FROM grc_worker';
    END IF;
  END IF;
  -- [OP-284] Generic deny-all rule, in addition to the three names above.
  -- A table with RLS enabled and FORCEd and no policy at all is deny-all by
  -- construction, so a table grant on it is meaningless and its absence IS
  -- the invariant. The blanket GRANT ... ON ALL TABLES above runs after the
  -- migrations and would otherwise hand grc_app e.g. account_token (one-time
  -- credential token hashes). A name list has already failed to generalise
  -- once, and later work adds more deny-all tables, so match the shape, not
  -- the name. grc_worker is included: BYPASSRLS skips row policies but not
  -- table privileges, so a table grant is what would let a compromised worker
  -- enumerate credential hashes. Its intended route is EXECUTE on the
  -- SECURITY DEFINER functions, which this loop does not touch.
  FOR r IN SELECT c.relname FROM pg_class c
             JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
              AND c.relrowsecurity AND c.relforcerowsecurity
              AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)
  LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM grc_app', r.relname);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', r.relname);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM grc_worker', r.relname);
    END IF;
  END LOOP;
  FOR r IN SELECT c.relname FROM pg_class c
             JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'm' LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM grc_app', r.relname);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', r.relname);
  END LOOP;
END $$;

-- #SEC-F09: the organization table (tenant root) was missing FORCE RLS,
-- so its owner could read across tenants. Enforce it idempotently.
--
-- [WP2 · S01-12] Since migration 0395/0399 this is also in the versioned
-- schema — before, it lived ONLY here, which is why every database built
-- purely from migrations (CI, DR restore, new region, local development) had
-- the tenant root table without FORCE. It stays here as a no-op.
DO $$ BEGIN
  IF to_regclass('public.organization') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE organization FORCE ROW LEVEL SECURITY';
  END IF;
END $$;

-- [WP2 · S01-10/S01-12] Final self-check: did the role really receive
-- privileges, and is it really unprivileged? Without this check the script
-- reported success even when ALTER DEFAULT PRIVILEGES had no effect under a
-- different owner role.
DO $$
DECLARE n_tables int; is_priv boolean;
BEGIN
  SELECT count(DISTINCT table_name) INTO n_tables
    FROM information_schema.table_privileges
   WHERE grantee = 'grc_app' AND table_schema = 'public'
     AND privilege_type = 'SELECT';
  SELECT rolsuper OR rolbypassrls INTO is_priv
    FROM pg_roles WHERE rolname = 'grc_app';
  IF n_tables = 0 THEN
    RAISE EXCEPTION 'grc_app has SELECT on not a single table — grants ineffective';
  END IF;
  IF is_priv THEN
    RAISE EXCEPTION 'grc_app is SUPERUSER or BYPASSRLS — RLS would be ineffective';
  END IF;
  RAISE NOTICE 'grc_app: SELECT on % tables, unprivileged.', n_tables;
END $$;
SQL
)
  ERRS=$(printf '%s\n' "$GRANT_SQL" | psql_db "$DB" 2>&1 | grep -E "$PSQL_ERROR_PATTERN" || true)
  if [ -n "$ERRS" ]; then
    echo "  ✗ $DB: errors in the grants:" >&2
    printf '%s\n' "$ERRS" | head -5 | sed 's/^/      /' >&2
    FAILED=$((FAILED + 1))
  else
    echo "  ✓ $DB: grants + default privileges + FORCE RLS set."
  fi

  # ── [ARCTOS-FULL-2026-08-31 · OP-238] Acceptance check, not just execution ──
  #
  # This script creates the role and grants table, sequence and
  # default privileges. What it DELIBERATELY DOES NOT do is a blanket
  # `GRANT EXECUTE ON ALL FUNCTIONS` — migration 0398 deliberately revoked
  # EXECUTE on the SECURITY DEFINER functions, because they run with
  # superuser rights and bypass RLS. A blanket GRANT here
  # would undo exactly that hardening.
  #
  # The targeted grants are made by the MIGRATIONS — namely under
  # `IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app')`
  # (`0396_rls_log_tables.sql:117` and the event trigger from
  # `0397_rls_policy_normalization.sql`). If the role does not exist yet
  # during migration, they SILENTLY drop out. What remains is a database that
  # looks finished, and the application fails on EVERY query with
  #
  #   ERROR:  permission denied for function app_current_org_scope
  #
  # because every RLS policy calls this function.
  #
  # This script cannot repair that without giving up the hardening.
  # But it can prevent that state from being shipped unnoticed.
  # That is why, at the end, it checks the one condition everything hangs on.
  USABLE=$(psql_query "$DB" "SELECT has_function_privilege('grc_app', 'public.app_current_org_scope()', 'EXECUTE')")
  if [ "$USABLE" = "f" ]; then
    echo "" >&2
    echo "  ✗ $DB: grc_app may NOT execute app_current_org_scope()." >&2
    echo "" >&2
    echo "    Every RLS policy calls this function. In this state" >&2
    echo "    EVERY query of the application fails with" >&2
    echo "      ERROR:  permission denied for function app_current_org_scope" >&2
    echo "" >&2
    echo "    Cause (OP-238): the migrations only grant it if the role" >&2
    echo "    already exists while migrating. Here the migration ran" >&2
    echo "    before the provisioning." >&2
    echo "" >&2
    echo "    Remedy, either of:" >&2
    echo "      * run the migrations again — they are idempotent, and" >&2
    echo "        the role exists now; or" >&2
    echo "      * on a fresh installation, run this script BEFORE the" >&2
    echo "        migrations." >&2
    echo "" >&2
    echo "    A blanket GRANT EXECUTE is NOT the remedy — it would undo" >&2
    echo "    the hardening from migration 0398." >&2
    FAILED=$((FAILED + 1))
  elif [ "$USABLE" = "t" ]; then
    echo "  ✓ $DB: grc_app can execute app_current_org_scope()."
  else
    echo "  ! $DB: the app_current_org_scope() check is not possible" >&2
    echo "    (function missing? database not migrated yet?)." >&2
    echo "    This is NOT a finding — but not an acceptance either." >&2
  fi
done

echo ""
if [ "$FAILED" -gt 0 ]; then
  echo "Finished with $FAILED error(s)." >&2
  exit 1
fi
echo "grc_app provisioning complete."
