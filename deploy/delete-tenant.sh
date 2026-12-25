#!/bin/bash
# ============================================================================
# ARCTOS — delete a tenant
# Removes containers, database and Caddy config
#
# Usage: sudo bash deploy/delete-tenant.sh <tenant-name>
# ============================================================================

set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: sudo bash deploy/delete-tenant.sh <tenant-name>"
  exit 1
fi

TENANT="$1"
TENANT_DIR="/opt/arctos/tenants/$TENANT"
DB_NAME="grc_${TENANT}"
COMPOSE_FILE="/opt/arctos/docker-compose.production.yml"

if [ ! -d "$TENANT_DIR" ]; then
  echo "ERROR: tenant '$TENANT' not found in $TENANT_DIR"
  exit 1
fi

read -rp "Really delete tenant '$TENANT'? DB + containers + config will be removed. (yes/no): " CONFIRM
if [ "$CONFIRM" != "yes" ]; then
  echo "Aborted."
  exit 0
fi

echo "Deleting tenant: $TENANT"

# 1. Stop the containers
echo "[1/4] Stopping containers..."
cd "$TENANT_DIR" && docker compose down 2>/dev/null || true

# 2. Drop the database
echo "[2/4] Dropping database $DB_NAME..."
docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U grc -d postgres -c "DROP DATABASE IF EXISTS $DB_NAME;" 2>/dev/null || true

# 3. Remove the Caddy config
echo "[3/4] Cleaning up the Caddy config..."
# [OP-432] `grep` finds nothing when the env file has no DOMAIN= line (older
# tenants) or is missing; under `set -euo pipefail` that aborted the script
# here, leaving the directory and the Caddy block behind. The Caddy block is
# keyed by the tenant name, so it is removed either way.
SUBDOMAIN=$(grep "^DOMAIN=" "$TENANT_DIR/env" 2>/dev/null | cut -d= -f2 || true)
if [ -n "$SUBDOMAIN" ] || grep -q "# Tenant: $TENANT$" /etc/caddy/Caddyfile 2>/dev/null; then
  # Remove the tenant block from the Caddyfile
  sed -i "/# Tenant: $TENANT/,/^}/d" /etc/caddy/Caddyfile
  systemctl reload caddy 2>/dev/null || true
fi

# 4. Delete the directory
echo "[4/4] Deleting the tenant directory..."
rm -rf "$TENANT_DIR"

echo ""
echo "Tenant '$TENANT' completely deleted."
