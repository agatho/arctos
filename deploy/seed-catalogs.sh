#!/bin/bash
# ============================================================================
# ARCTOS — roll out the platform baseline catalogues to a tenant DB
#
# Seeds all 46 catalogue frameworks (ISO 27002, NIS2, DORA, BSI, NIST CSF,
# GDPR, ESRS, AI Act, …) plus the cross-framework mappings into a single
# database. All seeds are idempotent (ON CONFLICT DO NOTHING or via the
# insert_mapping() helper), so the script can be re-run any number of times.
#
# Background: catalogue data is scope='platform' (no org_id) and therefore
# genuine baseline data — every tenant must have it, otherwise modules such
# as ISMS, ERM, ICS, DPMS, BCMS are empty, without ready-made frameworks.
#
# Usage:
#   sudo bash deploy/seed-catalogs.sh <DB_NAME>
#   sudo bash deploy/seed-catalogs.sh grc_daimon
#   sudo bash deploy/seed-catalogs.sh grc_platform
#
# Environment:
#   COMPOSE_FILE : /opt/arctos/docker-compose.production.yml (default)
#   SQL_DIR      : /opt/arctos/packages/db/sql (default)
#   VERBOSE=1    : shows every psql output instead of filtering it
#   ENV_FILE     : /opt/arctos/.env (Default) — read for the data region
#                  variables below when they are not set in the environment
#
# [OP-525] Hosting data region (one row in `data_region`, see step 4):
#   ARCTOS_DATA_REGION_CODE     : data_region_code enum value (default eu_central)
#   ARCTOS_DATA_REGION_NAME     : display name (default "EU Central")
#   ARCTOS_DATA_REGION_LOCATION : location (default "Germany")
#   ARCTOS_DATA_REGION_PROVIDER : hosting provider (default "self-hosted")
# ============================================================================

set -uo pipefail

DB_NAME="${1:-}"
if [ -z "$DB_NAME" ]; then
  echo "Usage: sudo bash deploy/seed-catalogs.sh <DB_NAME>"
  exit 1
fi

COMPOSE_FILE="${COMPOSE_FILE:-/opt/arctos/docker-compose.production.yml}"
SQL_DIR="${SQL_DIR:-/opt/arctos/packages/db/sql}"
VERBOSE="${VERBOSE:-0}"

if [ ! -f "$COMPOSE_FILE" ]; then
  # Fallback: try docker-compose.yml without .production
  ALT="/opt/arctos/docker-compose.yml"
  if [ -f "$ALT" ]; then
    COMPOSE_FILE="$ALT"
  else
    echo "ERROR: compose file $COMPOSE_FILE not found."
    exit 2
  fi
fi

if [ ! -d "$SQL_DIR" ]; then
  echo "ERROR: seed directory $SQL_DIR not found."
  exit 2
fi

# Precheck: does the DB exist at all?
if ! docker compose -f "$COMPOSE_FILE" exec -T postgres \
      psql -U grc -d postgres -qAtc \
      "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" 2>/dev/null | grep -q 1; then
  echo "ERROR: database '$DB_NAME' does not exist."
  exit 3
fi

# Precheck: does the catalog table exist? (migration 0064/0069 must have run)
if ! docker compose -f "$COMPOSE_FILE" exec -T postgres \
      psql -U grc -d "$DB_NAME" -qAtc \
      "SELECT to_regclass('public.catalog')" 2>/dev/null | grep -q catalog; then
  echo "ERROR: table 'catalog' does not exist in $DB_NAME."
  echo "        Apply the migrations first:"
  echo "        for f in /opt/arctos/packages/db/drizzle/0*.sql; do"
  echo "          docker compose -f $COMPOSE_FILE exec -T postgres \\"
  echo "            psql -U grc -d $DB_NAME -f /dev/stdin < \"\$f\""
  echo "        done"
  exit 4
fi

# ── [OP-525] Hosting data region: read and validate up front ───────────
#
# A value set in the environment wins; otherwise the deployment's .env is
# read (update-all.sh and create-tenant.sh do not export it); otherwise the
# neutral default applies. An invalid code stops the script before anything
# is written, instead of seeding the catalogs and failing quietly at the end.
ENV_FILE="${ENV_FILE:-/opt/arctos/.env}"
env_value() {
  local name="$1" default="$2" value="${!1:-}"
  if [ -z "$value" ] && [ -f "$ENV_FILE" ]; then
    value=$(grep -E "^${name}=" "$ENV_FILE" | tail -1 | cut -d= -f2- |
      sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/" | tr -d '\r')
  fi
  printf '%s' "${value:-$default}"
}
REGION_CODE=$(env_value ARCTOS_DATA_REGION_CODE eu_central)
REGION_NAME=$(env_value ARCTOS_DATA_REGION_NAME "EU Central")
REGION_LOCATION=$(env_value ARCTOS_DATA_REGION_LOCATION "Germany")
REGION_PROVIDER=$(env_value ARCTOS_DATA_REGION_PROVIDER "self-hosted")

region_codes=$(docker compose -f "$COMPOSE_FILE" exec -T postgres \
  psql -U grc -d "$DB_NAME" -qAtc \
  "SELECT string_agg(e.enumlabel, ' ' ORDER BY e.enumsortorder)
     FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'data_region_code'" 2>/dev/null | tr -d '\r')
if [ -n "$region_codes" ]; then
  case " $region_codes " in
    *" $REGION_CODE "*) ;;
    *)
      echo "ERROR: ARCTOS_DATA_REGION_CODE='$REGION_CODE' is not a data_region_code."
      echo "       Valid values: $region_codes"
      exit 6
      ;;
  esac
fi

pre_counts() {
  docker compose -f "$COMPOSE_FILE" exec -T postgres \
    psql -U grc -d "$DB_NAME" -qAtc "
      SELECT
        (SELECT count(*) FROM catalog) || '|' ||
        (SELECT count(*) FROM catalog_entry) || '|' ||
        (SELECT count(*) FROM catalog_entry_mapping)
    " 2>/dev/null | tr -d '\r'
}

run_sql() {
  local file="$1"
  local label="$2"
  local output
  # ON_ERROR_STOP=0 so that individual row collisions do not kill the whole
  # file, but we print stderr raw so that errors stay visible.
  output=$(
    docker compose -f "$COMPOSE_FILE" exec -T postgres \
      psql -U grc -d "$DB_NAME" -v ON_ERROR_STOP=0 -q \
      -f /dev/stdin < "$file" 2>&1
  )
  local rc=$?
  if [ "$VERBOSE" = "1" ]; then
    printf '%s\n' "$output" | sed 's/^/      /'
  else
    # Show ERROR/FATAL/WARNING lines only.
    #
    # [OP-269] The pattern was anchored to the start of the line —
    # `^(ERROR|FATAL|WARNING):`. But psql writes
    # `psql:/dev/stdin:24: ERROR:  function insert_mapping(...) does not exist`,
    # i.e. it PREPENDS file and line number. The filter therefore never matched
    # anything, and 854 failed calls went through without a single visible
    # line. The comment next to it even said "psql prepends these" — and the
    # anchor stayed anyway.
    local errs
    errs=$(printf '%s\n' "$output" | grep -E '(^|: )(ERROR|FATAL|WARNING):' || true)
    if [ -n "$errs" ]; then
      printf '%s\n' "$errs" | head -5 | sed 's/^/      /'
    fi
  fi
  # [OP-269] `ON_ERROR_STOP=0` is deliberate — a single row collision should
  # not abort the whole file. But it also means psql exits 0 no matter how
  # many statements failed. The return code alone is therefore not a success
  # signal here: the four mapping files exited 0 after EVERY one of their
  # statements had failed. The caller must be able to tell the two apart.
  local hard_errors
  hard_errors=$(printf '%s\n' "$output" | grep -cE '(^|: )(ERROR|FATAL):' || true)
  if [ "${hard_errors:-0}" -gt 0 ]; then
    LAST_SQL_ERRORS="$hard_errors"
    return 1
  fi
  LAST_SQL_ERRORS=0
  return $rc
}

echo "── Platform baseline catalogues → $DB_NAME ──"
echo "  compose: $COMPOSE_FILE"
echo "  sql-dir: $SQL_DIR"

BEFORE=$(pre_counts)
IFS='|' read -r B_CAT B_ENT B_MAP <<< "${BEFORE:-0|0|0}"
echo "  before seed → catalogs=$B_CAT entries=$B_ENT mappings=$B_MAP"
echo ""

# Order: first define the helper function from v1, then seed the
# catalogues, then the mappings (v1 → v5) — the v2/v3/v4/v5 files call
# insert_mapping(), which is defined in v1.

echo "[1/3] insert_mapping() helper (cross-framework v1 header)..."
if [ -f "$SQL_DIR/seed_cross_framework_mappings.sql" ]; then
  run_sql "$SQL_DIR/seed_cross_framework_mappings.sql" "v1"
  echo "  ✓ seed_cross_framework_mappings.sql (v1 + Helper)"
else
  echo "  (file missing — skipped)"
fi

echo ""
echo "[2/3] Catalogue frameworks..."
count=0
failed=0
for f in "$SQL_DIR"/seed_catalog_*.sql; do
  [ -f "$f" ] || continue
  name=$(basename "$f")
  if run_sql "$f" "$name"; then
    count=$((count + 1))
    printf "  ✓ %s\n" "$name"
  else
    failed=$((failed + 1))
    printf "  ✗ %s (exit != 0)\n" "$name"
  fi
done
echo "  → $count seeds applied, $failed failed"

# ── Typed Annex A projection (#OP-270) ─────────────────────────────────
#
# `control_catalog_entry` is what the SoA module reads, and the only file
# that fills it is `seed_control_catalog_annex_a.sql`. OP-268 wired that file
# into the two seed runners — but `deploy/update-all.sh` runs neither of them
# (deliberately: seed-all.ts phase 2 is demo data, and #S13-20 was exactly
# that data landing in the production main database on every update).
#
# The projection is NOT demo data. It is tenant-independent reference data
# with no org_id, and without it every tenant created by the normal deploy
# path has an empty Statement of Applicability. It therefore belongs here, in
# the script that runs for every database in step 3b — after the catalog loop
# above, because it reads the Annex A entries that
# `seed_catalog_iso27001_annex_a.sql` writes.
ANNEX_A="$SQL_DIR/seed_control_catalog_annex_a.sql"
echo ""
echo "[2b/3] Annex A → control_catalog_entry (SoA reference data)..."
if [ -f "$ANNEX_A" ]; then
  if run_sql "$ANNEX_A" "annex-a"; then
    echo "  ✓ seed_control_catalog_annex_a.sql"
  else
    echo "  ✗ seed_control_catalog_annex_a.sql (${LAST_SQL_ERRORS:-?} errors — run with VERBOSE=1 to see them)"
    failed=$((failed + 1))
  fi
else
  echo "  ! seed_control_catalog_annex_a.sql not found — skipped."
fi

# ── Platform reference catalogs (#OP-525) ──────────────────────────────
#
# Incident categories, crisis scenario templates, the due diligence
# questionnaire, the LkSG risk categories and the DPIA screening criteria
# live in `seed_fachliche_stammdaten.sql`, which is not a `seed_catalog_*`
# file. Only the demo seed runners applied it, so no database set up or
# updated through the deploy path had these catalogs, and the DPIA wizard's
# first step offered no criteria. It is tenant-independent reference data
# with no org_id, idempotent and corrective (it rewrites rows that still
# carry the old German-only texts), so it runs here for every database.
REFERENCE="$SQL_DIR/seed_fachliche_stammdaten.sql"
echo ""
echo "[2c/3] Platform reference catalogs (incidents, crisis, DD, LkSG, DPIA)..."
if [ -f "$REFERENCE" ]; then
  if run_sql "$REFERENCE" "reference"; then
    echo "  ✓ seed_fachliche_stammdaten.sql"
  else
    echo "  ✗ seed_fachliche_stammdaten.sql (${LAST_SQL_ERRORS:-?} errors — run with VERBOSE=1 to see them)"
    failed=$((failed + 1))
  fi
else
  echo "  ! seed_fachliche_stammdaten.sql not found — skipped."
fi

# ── Global emission factors (#OP-536) ──────────────────────────────────
#
# `emission_factor` rows with org_id NULL are the factor library every
# organisation reads: POST /esg/emissions looks the factor up there, and the
# compute_co2e trigger derives the CO2e of each activity row from it. Only
# the seed runners (seed-all.ts, seed-demo.ts) applied
# `seed_emission_factors_eu.sql`, so a tenant created or updated through the
# deploy path had an empty library and activity data entered in the UI got
# no CO2e. It is tenant-independent reference data; the file skips every
# factor that already exists, so it runs here for every database, on every
# tenant creation and every update.
EMISSION_FACTORS="$SQL_DIR/seed_emission_factors_eu.sql"
echo ""
echo "[2d/3] Global emission factors (ESG carbon accounting)..."
if [ -f "$EMISSION_FACTORS" ]; then
  if run_sql "$EMISSION_FACTORS" "emission-factors"; then
    echo "  ✓ seed_emission_factors_eu.sql"
  else
    echo "  ✗ seed_emission_factors_eu.sql (${LAST_SQL_ERRORS:-?} errors — run with VERBOSE=1 to see them)"
    failed=$((failed + 1))
  fi
else
  echo "  ! seed_emission_factors_eu.sql not found — skipped."
fi

echo ""
echo "[3/3] Cross-framework mappings v2–v5..."
for v in v2 v3 v4 v5; do
  f="$SQL_DIR/seed_cross_framework_mappings_${v}.sql"
  if [ ! -f "$f" ]; then
    # [OP-269] A missing file used to be a silent skip.
    echo "  ! seed_cross_framework_mappings_${v}.sql missing — skipped."
    continue
  fi
  # [OP-269] The tick was printed UNCONDITIONALLY after `run_sql`, without
  # looking at its return value. Together with the blind error filter above
  # that reported four files as successful although not one of them wrote a
  # single row.
  if run_sql "$f" "$v"; then
    echo "  ✓ seed_cross_framework_mappings_${v}.sql"
  else
    echo "  ✗ seed_cross_framework_mappings_${v}.sql (${LAST_SQL_ERRORS:-?} errors — run with VERBOSE=1 to see them)"
    failed=$((failed + 1))
  fi
done

# ── Bridge into `framework_mapping` (#OP-268) ──────────────────────────
#
# The seeds above write into `catalog_entry_mapping` (UUID-keyed). The
# framework-coverage UI reads `framework_mapping` (string-keyed). Migration
# `0106_framework_mapping_bridge.sql` carries one into the other — and on
# every installation it runs too early: migrations come BEFORE the catalog
# seeds, so it finds nothing.
#
# Measured on `grc_platform` 2026-09-14: 88 rows in `framework_mapping` while
# the seed files define 943 mappings. The bridge is explicitly repeatable
# ("Safe to re-run after adding new catalog_entry_mapping rows",
# ON CONFLICT DO NOTHING) — it belongs behind the seeds that feed it, not only
# in the migration.
BRIDGE="/opt/arctos/packages/db/drizzle/0106_framework_mapping_bridge.sql"
[ -f "$BRIDGE" ] || BRIDGE="$(dirname "$SQL_DIR")/drizzle/0106_framework_mapping_bridge.sql"
echo ""
echo "[3b/3] Bridge catalog_entry_mapping → framework_mapping..."
if [ -f "$BRIDGE" ]; then
  if run_sql "$BRIDGE" "bridge"; then
    echo "  ✓ 0106_framework_mapping_bridge.sql"
  else
    echo "  ✗ 0106_framework_mapping_bridge.sql (exit != 0)"
  fi
else
  echo "  ! $BRIDGE not found — skipped."
fi

# ── [OP-525] Hosting data region ───────────────────────────────────────
#
# `data_region` (migration 0253) is platform-level and was empty in every
# database: the data sovereignty page offered no region, so no organisation
# could configure data residency. The platform's own hosting region is
# created here, once per database. A row an administrator has edited is
# never touched (insert only when the code is missing), and the new row
# becomes the default only when no other region is the default.
echo ""
echo "[4/4] Hosting data region ($REGION_CODE)..."
has_region_table=$(docker compose -f "$COMPOSE_FILE" exec -T postgres \
  psql -U grc -d "$DB_NAME" -qAtc "SELECT to_regclass('public.data_region')" \
  2>/dev/null | tr -d '\r')
if [ -z "$has_region_table" ]; then
  echo "  ! table data_region missing (migration 0253 not applied) — skipped."
else
  region_out=$(
    docker compose -f "$COMPOSE_FILE" exec -T postgres \
      psql -U grc -d "$DB_NAME" -v ON_ERROR_STOP=1 -qAt \
      -v code="$REGION_CODE" -v name="$REGION_NAME" \
      -v location="$REGION_LOCATION" -v provider="$REGION_PROVIDER" \
      -f /dev/stdin 2>&1 <<'SQL'
INSERT INTO data_region (code, name, location, provider, status, is_default)
SELECT :'code'::data_region_code, :'name', :'location', :'provider', 'active',
       NOT EXISTS (SELECT 1 FROM data_region WHERE is_default)
WHERE NOT EXISTS (SELECT 1 FROM data_region WHERE code = :'code'::data_region_code)
ON CONFLICT (code) DO NOTHING
RETURNING 'created';
SQL
  )
  region_rc=$?
  if [ "$region_rc" -ne 0 ] || printf '%s' "$region_out" | grep -qE '(ERROR|FATAL):'; then
    printf '%s\n' "$region_out" | head -5 | sed 's/^/      /'
    echo "  ✗ data region $REGION_CODE could not be created"
    failed=$((failed + 1))
  elif printf '%s' "$region_out" | grep -q created; then
    echo "  ✓ data region $REGION_CODE created ($REGION_NAME, $REGION_LOCATION, $REGION_PROVIDER)"
  else
    echo "  ✓ data region $REGION_CODE already present — left unchanged"
  fi
fi

# ── Summary ────────────────────────────────────────────────────────────
echo ""
echo "── Summary: $DB_NAME ──"
AFTER=$(pre_counts)
IFS='|' read -r A_CAT A_ENT A_MAP <<< "${AFTER:-0|0|0}"
printf "  catalogs        : %6s  (Δ +%s)\n" "$A_CAT" "$((A_CAT - B_CAT))"
printf "  catalog_entries : %6s  (Δ +%s)\n" "$A_ENT" "$((A_ENT - B_ENT))"
printf "  mappings        : %6s  (Δ +%s)\n" "$A_MAP" "$((A_MAP - B_MAP))"

echo ""
if [ "$A_CAT" -eq 0 ]; then
  echo "⚠  catalog table empty — the seeds wrote nothing."
  echo "   Re-run with VERBOSE=1 for the psql output:"
  echo "   sudo VERBOSE=1 bash $0 $DB_NAME"
  exit 5
fi

echo "✓ Catalogue seed complete for $DB_NAME."
