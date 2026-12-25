#!/bin/bash
# ============================================================================
# ARCTOS — create a new tenant
#
# Creates a separate DB + web instance + Caddy subdomain
# Complete data isolation: own DB, own container
#
# Usage:
#   sudo bash deploy/create-tenant.sh <tenant-name> <subdomain> [--with-demo] [--org "<name>"]
#
# --org "<name>" creates one empty organization (OP-433); create-admin.ts
# needs one before it can create the first administrator.
#
# Default (without --with-demo): "private" tenant
#   - The platform baseline (modules + work item types) is seeded
#   - NO demo organisations and NO demo users
#   - After setup: the first administrator is created with `db:create-admin`
#     (#S13-09e; a demo account with a known password used to be here);
#     they can log in and
#     create the first organisation via the UI wizard. In the new tenant the
#     first user has to be created manually via SQL or a UI invite.
#
# With --with-demo: "demo" tenant
#   - As above, PLUS Meridian Holdings + Arctis Gruppe + 10 demo users
#   - Suitable for training, showcases, demo environments
#
# Examples:
#   sudo bash deploy/create-tenant.sh daimon daimon.arctos.charliehund.de
#   sudo bash deploy/create-tenant.sh demo demo.arctos.charliehund.de --with-demo
# ============================================================================

set -euo pipefail

if [ $# -lt 2 ]; then
  echo "Usage: sudo bash deploy/create-tenant.sh <tenant-name> <subdomain> [--with-demo] [--org \"<name>\"]"
  echo "Example:    sudo bash deploy/create-tenant.sh daimon daimon.arctos.charliehund.de"
  exit 1
fi

TENANT="$1"
SUBDOMAIN="$2"
shift 2
WITH_DEMO="false"
# [OP-433] --org "<name>" creates one empty organization, so that
# create-admin.ts (which refuses to run without one) works in a private tenant.
ORG_NAME=""
while [ $# -gt 0 ]; do
  case "$1" in
    --with-demo|demo) WITH_DEMO="true" ;;
    --org) ORG_NAME="${2:?--org needs a name}"; shift ;;
    *) echo "Unknown argument: $1"; exit 1 ;;
  esac
  shift
done
COMPOSE_FILE="/opt/arctos/docker-compose.production.yml"
TENANT_DIR="/opt/arctos/tenants/$TENANT"
DB_NAME="grc_${TENANT}"

# Fetch the DB password from the main config (all tenants use the same DB instance)
MAIN_DB_PW=$(grep "^DB_PASSWORD=" /opt/arctos/.env 2>/dev/null | cut -d= -f2)
if [ -z "$MAIN_DB_PW" ]; then
  echo "ERROR: DB_PASSWORD not found in /opt/arctos/.env"
  exit 1
fi
main_env() { grep -E "^$1=" /opt/arctos/.env 2>/dev/null | head -1 | cut -d= -f2-; }
# [OP-433] The runtime roles are cluster-wide; web connects as grc_app (RLS
# applies), the worker as grc_worker, exactly as in the main instance.
GRC_APP_PW=$(main_env GRC_APP_PASSWORD)
GRC_WORKER_PW=$(main_env GRC_WORKER_PASSWORD)
if [ -z "$GRC_APP_PW" ] || [ -z "$GRC_WORKER_PW" ]; then
  echo "ERROR: GRC_APP_PASSWORD / GRC_WORKER_PASSWORD missing from /opt/arctos/.env"
  exit 1
fi
AUTH_SECRET=$(openssl rand -hex 32)
WB_KEY=$(openssl rand -hex 32)
CRON_SECRET=$(openssl rand -hex 16)

# Make sure the tenant directory exists
mkdir -p /opt/arctos/tenants

# Find the next free port (from 3010)
# [OP-433] The port lives in each tenant's compose file. The env carries it
# only as the comment `# HOST_PORT: 3010`, which the former `PORT=` search
# never matched, so every tenant was given 3010.
EXISTING_PORTS=$(grep -rhoE '127\.0\.0\.1:[0-9]+:3000' /opt/arctos/tenants/*/docker-compose.yml 2>/dev/null | cut -d: -f2 | sort -n || true)
NEXT_PORT=3010
for p in $EXISTING_PORTS; do
  if [ "$p" -ge "$NEXT_PORT" ]; then
    NEXT_PORT=$((p + 1))
  fi
done

echo "============================================="
echo "  ARCTOS — new tenant: $TENANT"
echo "============================================="
echo "  Subdomain:  $SUBDOMAIN"
echo "  Database:   $DB_NAME"
echo "  Port:       $NEXT_PORT"
echo ""

# ── 1. Tenant directory ───────────────────────────────────
echo "[1/5] Creating the tenant directory..."
mkdir -p "$TENANT_DIR"

# ── 2. Create the database ────────────────────────────────
echo "[2/5] Creating database $DB_NAME..."
docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U grc -d postgres -c "
  SELECT 'exists' FROM pg_database WHERE datname = '$DB_NAME';
" | grep -q exists && echo "  DB already exists" || {
  docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U grc -d postgres -c "CREATE DATABASE $DB_NAME OWNER grc;"
  echo "  DB created"
}

# Extensions
docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U grc -d "$DB_NAME" -c "
  CREATE EXTENSION IF NOT EXISTS pgcrypto;
  CREATE EXTENSION IF NOT EXISTS \"uuid-ossp\";
" 2>/dev/null

# [OP-433] Migrated by the ledger runner, as update-all.sh does for every
# database. The former path copied the schema with `pg_dump --schema-only`
# (which drops every row a migration inserts) and then replayed each file
# through raw psql with its errors discarded, leaving the ledger empty.
echo "  Applying migrations (ledger runner)..."
if ! docker compose -f "$COMPOSE_FILE" run --rm --no-deps -T \
      -e DATABASE_URL="postgresql://grc:${MAIN_DB_PW}@postgres:5432/${DB_NAME}" \
      worker sh -c 'cd /app && npx tsx packages/db/src/migrate-all.ts' </dev/null 2>&1 | tail -5 | sed 's/^/    /'; then
  echo "ERROR: migrations on $DB_NAME failed — see the output above."
  exit 1
fi

# [OP-433] Grants for grc_app and grc_worker on the new database.
GRC_APP_PASSWORD="$GRC_APP_PW" GRC_WORKER_PASSWORD="$GRC_WORKER_PW" COMPOSE_FILE="$COMPOSE_FILE" \
  bash /opt/arctos/deploy/provision-grc-app.sh "$DB_NAME" 2>&1 | sed 's/^/    /'

# Platform baseline (always): module definitions + work item types.
# Without these, triggers/module gates do not work.
echo "  Platform baseline (modules + work item types)..."
docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U grc -d "$DB_NAME" -f "/dev/stdin" < /opt/arctos/packages/db/sql/seed_platform_baseline.sql 2>/dev/null || true

# Catalogue baseline (always): 46 compliance frameworks (ISO 27002, NIS2, DORA,
# BSI, NIST CSF, GDPR, AI Act, ESRS, …) + cross-framework mappings.
# Scope 'platform' → no org_id, hence baseline data.
echo "  Catalogue baseline (46 frameworks + mappings)..."
bash /opt/arctos/deploy/seed-catalogs.sh "$DB_NAME" | sed 's/^/    /' || true
docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U grc -d "$DB_NAME" -v ON_ERROR_STOP=0 -q -f /dev/stdin \
  < /opt/arctos/packages/db/sql/seed_esrs_datapoints.sql 2>&1 | grep -E '^(ERROR|FATAL)' | head -3 | sed 's/^/    /' || true

# Demo data (only with --with-demo): Meridian + Arctis + 10 demo users.
if [ "$WITH_DEMO" = "true" ]; then
  echo "  Demo data (Meridian + Arctis + 10 users)..."
  docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U grc -d "$DB_NAME" -f "/dev/stdin" < /opt/arctos/packages/db/sql/seed_demo_00_platform.sql 2>/dev/null || true
else
  echo "  Private tenant: no demo organizations or users."
fi

ORG_ID=""
if [ -n "$ORG_NAME" ]; then
  ORG_SQL_NAME=${ORG_NAME//\'/\'\'}
  ORG_ID=$(docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U grc -d "$DB_NAME" -Atq -c \
    "INSERT INTO organization (name, short_name, type) VALUES ('$ORG_SQL_NAME', left('$ORG_SQL_NAME', 50), 'holding') RETURNING id" </dev/null | head -1)
  echo "  Organization created: $ORG_NAME ($ORG_ID)"
fi

# [OP-537] An organization inserted with SQL does not pass through
# seedDefaultTemplates(), so its reports page was empty. The function of
# migration 0538 installs the default report templates with the same guard
# (nothing for an organization that has default templates already); here it
# covers the --org organization and, with --with-demo, the demo organizations.
TEMPLATES_ADDED=$(docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U grc -d "$DB_NAME" -Atq -c \
  "SELECT coalesce(sum(public.install_default_report_templates(id)), 0) FROM organization WHERE deleted_at IS NULL" </dev/null | head -1)
echo "  Default report templates installed: ${TEMPLATES_ADDED:-0}"

echo "  Database ready"

# ── 3. Create the tenant .env ─────────────────────────────
echo "[3/5] Tenant configuration..."

cat > "$TENANT_DIR/env" << TENVEOF
# Tenant: $TENANT
# Created: $(date -u +"%Y-%m-%d %H:%M UTC")
# HOST_PORT: $NEXT_PORT (only for the Docker Compose mapping, not in the container)
TENANT_NAME=$TENANT
DOMAIN=$SUBDOMAIN
DATABASE_URL=postgresql://grc:${MAIN_DB_PW}@postgres:5432/$DB_NAME
AUTH_SECRET=$AUTH_SECRET
AUTH_URL=https://$SUBDOMAIN
NEXT_PUBLIC_APP_URL=https://$SUBDOMAIN
AUTH_TRUST_HOST=true
WB_ENCRYPTION_KEY=$WB_KEY
CRON_SECRET=$CRON_SECRET
NODE_ENV=production
REDIS_URL=redis://redis:6379
RUN_SEEDS=false
# [OP-433] Everything below is required by scripts/assert-runtime-config.mjs;
# without it web and worker exit with code 78 on start. Keys are per tenant.
APP_DATABASE_URL=postgresql://grc_app:${GRC_APP_PW}@postgres:5432/$DB_NAME
GRC_WORKER_PASSWORD=$GRC_WORKER_PW
AUDIT_SEAL_KEY=$(openssl rand -hex 32)
AUDIT_SEAL_KEY_ID=k1
PII_PSEUDONYM_KEY=$(openssl rand -hex 32)
CONNECTOR_ENCRYPTION_KEY=$(openssl rand -hex 32)
SECRET_ENCRYPTION_KEY=$(openssl rand -base64 32)
STORAGE_BACKEND=local
UPLOAD_DIR=/app/uploads/documents
CLAMAV_HOST=$(main_env CLAMAV_HOST)
EMAIL_ENABLED=$(main_env EMAIL_ENABLED)
# [OP-440] Smaller connection pools than the main instance; all instances share
# one Postgres. update-all.sh sets the same values in docker-compose.override.yml.
DB_POOL_MAX=5
DB_REQUEST_POOL_MAX=15
DB_LOCK_POOL_MAX=12
TENVEOF
# [OP-433] Mail: the tenant sends through the main instance's account.
grep -E '^(RESEND_|MAIL_)' /opt/arctos/.env >> "$TENANT_DIR/env" || true
# Readable for the docker group, so `docker compose exec` works without sudo.
chgrp docker "$TENANT_DIR/env" 2>/dev/null || true
chmod 640 "$TENANT_DIR/env"

echo "  Config saved: $TENANT_DIR/env"

# ── 4. Docker Compose for the tenant ──────────────────────
echo "[4/5] Starting containers..."

cat > "$TENANT_DIR/docker-compose.yml" << DCEOF
# ============================================================================
# Tenant: $TENANT
#
# Two services per tenant:
#   - web-$TENANT     : Next.js app, exposed on host port $NEXT_PORT
#   - worker-$TENANT  : Cron engine (Hono), tenant-isolated DATABASE_URL,
#                       CRON_SECRET, WB_ENCRYPTION_KEY from ./env
#
# Tenant isolation guarantees:
#   - Each tenant has its own Docker network membership but its OWN process,
#     so a compromised cron handler in tenant A cannot reach tenant B's data.
#   - Each tenant has its own CRON_SECRET → tenant A operators cannot
#     trigger tenant B's crons even with shell access to the same host.
#   - DATABASE_URL is per-tenant; the worker can ONLY see its own DB.
# ============================================================================

services:
  # [OP-273] No build: blocks. Tenants run the images deploy/update-all.sh
  # builds for the main instance; update-all.sh additionally pins both
  # services via docker-compose.override.yml on every deploy.
  web-$TENANT:
    image: ghcr.io/arctos/grc-web:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:$NEXT_PORT:3000"
    security_opt:
      - no-new-privileges:true
    read_only: true
    tmpfs:
      - /tmp
    # [OP-433] The root filesystem is read-only; uploads need a volume.
    volumes:
      - uploads:/app/uploads
    env_file:
      - env
    networks:
      - arctos_arctos

  worker-$TENANT:
    image: ghcr.io/arctos/grc-worker:latest
    restart: unless-stopped
    security_opt:
      - no-new-privileges:true
    env_file:
      - env
    environment:
      PORT: "3001"
      # [OP-433] As in the main instance: grc_worker (BYPASSRLS, no SUPERUSER).
      DATABASE_URL: postgresql://grc_worker:${GRC_WORKER_PW}@postgres:5432/$DB_NAME
      # [OP-436] The shared env file sets APP_DATABASE_URL (grc_app) for web,
      # and @grc/db prefers it over DATABASE_URL. Without this override the
      # worker runs under RLS and never sees the org-less account mails.
      APP_DATABASE_URL: postgresql://grc_worker:${GRC_WORKER_PW}@postgres:5432/$DB_NAME
      ARCTOS_ALLOW_PRIVILEGED_DB: "true"
    networks:
      - arctos_arctos
    # No host port published — worker is reachable only via internal
    # Docker DNS (worker-$TENANT:3001), not from outside.

networks:
  arctos_arctos:
    external: true

volumes:
  uploads:
DCEOF
# It carries the grc_worker password.
chgrp docker "$TENANT_DIR/docker-compose.yml" 2>/dev/null || true
chmod 640 "$TENANT_DIR/docker-compose.yml"

cd "$TENANT_DIR"
# [OP-489] The same override update-all.sh writes on every deploy: image pins,
# pool sizes and the reports/branding volumes. Without it a new tenant ran
# until the next deploy with reports in the worker's private /tmp.
MAIN_IMAGES=$(docker compose -f "$COMPOSE_FILE" config --images 2>/dev/null || true)
MAIN_WEB_IMAGE=$(printf '%s\n' "$MAIN_IMAGES" | grep -i 'grc-web' | head -1 || true)
MAIN_WORKER_IMAGE=$(printf '%s\n' "$MAIN_IMAGES" | grep -i 'grc-worker' | head -1 || true)
bash /opt/arctos/deploy/tenant-compose-override.sh "$TENANT_DIR" \
  "${MAIN_WEB_IMAGE:-ghcr.io/arctos/grc-web:latest}" \
  "${MAIN_WORKER_IMAGE:-ghcr.io/arctos/grc-worker:latest}" \
  > "$TENANT_DIR/docker-compose.override.yml"
# [OP-273] No --build: rebuilding here moved `:latest` off the image the main
# instance runs and left it without a rollback snapshot. The images come from
# the last `arctos-update`; without one, this fails with a clear "not found".
docker compose up -d --no-build 2>&1 | tail -5

echo "  Container web-$TENANT started on port $NEXT_PORT"

# ── 5. Add the Caddy subdomain ───────────────────────────
echo "[5/5] Caddy routing for $SUBDOMAIN..."

# Check whether the subdomain is already in the Caddyfile
if grep -q "$SUBDOMAIN" /etc/caddy/Caddyfile 2>/dev/null; then
  echo "  Subdomain already configured"
else
  # Insert before the catch-all block (or at the end)
  cat >> /etc/caddy/Caddyfile << CADDYEOF

# Tenant: $TENANT
$SUBDOMAIN {
  @trace method TRACE TRACK
  respond @trace 405

  reverse_proxy 127.0.0.1:$NEXT_PORT

  header {
    Strict-Transport-Security "max-age=63072000; includeSubDomains; preload"
    X-Content-Type-Options "nosniff"
    X-Frame-Options "SAMEORIGIN"
    Referrer-Policy "strict-origin-when-cross-origin"
    Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self'"
    Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()"
    -Server
    -X-Powered-By
  }

  encode gzip zstd

  log {
    output file /var/log/caddy/arctos-$TENANT.log {
      roll_size 10mb
      roll_keep 5
    }
    format json
  }
}
CADDYEOF

  systemctl reload caddy
  echo "  Caddy routing enabled"
fi

echo ""
echo "============================================="
echo "  Tenant '$TENANT' created!"
echo "============================================="
echo ""
echo "  URL:       https://$SUBDOMAIN"
# [WP10 · S13-09e] Previously: "Login: admin@arctos.dev / admin123". That
# account only comes from the demo seed and does not exist in a production
# tenant.
# [OP-433] The service is worker-$TENANT, and create-admin.ts needs an
# organization — pass --org "<name>" to this script, or create one first.
if [ -n "$ORG_ID" ]; then ADMIN_ORG=" --org $ORG_ID"; else ADMIN_ORG=" --org <organization-uuid>"; fi
echo "  First admin: cd $TENANT_DIR && docker compose exec -T worker-$TENANT \\"
echo "               sh -c 'cd /app && npx tsx packages/db/src/create-admin.ts --email <address>$ADMIN_ORG --platform-admin'"
echo "  Database:  $DB_NAME (isolated)"
echo "  Port:      $NEXT_PORT (internal)"
echo "  Config:    $TENANT_DIR/env"
echo ""
echo "  Management:"
echo "    Logs:    cd $TENANT_DIR && docker compose logs -f"
echo "    Stop:    cd $TENANT_DIR && docker compose down"
echo "    Start:   cd $TENANT_DIR && docker compose up -d"
echo "    Delete:  sudo bash deploy/delete-tenant.sh $TENANT"
echo ""
