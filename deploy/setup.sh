#!/bin/bash
# ============================================================================
# ARCTOS GRC Platform — Hetzner CX42 Setup Script
# For Ubuntu 24.04 LTS on Hetzner Cloud (16GB RAM, 8 vCPU)
#
# Run as root:
#   curl -sSL https://raw.githubusercontent.com/agatho/arctos/main/deploy/setup.sh | bash
# ============================================================================

set -euo pipefail

echo "=== ARCTOS GRC Platform Setup ==="
echo "Server: $(hostname) | $(cat /etc/os-release | grep PRETTY_NAME | cut -d= -f2)"

# ── 1. System updates ──────────────────────────────────────
echo "[1/6] System updates..."
apt-get update -qq && apt-get upgrade -y -qq

# ── 2. Install Docker ──────────────────────────────────────
echo "[2/6] Installing Docker..."
if ! command -v docker &> /dev/null; then
  curl -fsSL https://get.docker.com | sh
  systemctl enable docker
  systemctl start docker
fi
docker --version

# ── 3. Docker Compose (Plugin) ─────────────────────────────
echo "[3/6] Checking Docker Compose..."
docker compose version

# ── 4. Caddy (Reverse Proxy + Auto-HTTPS) ──────────────────
echo "[4/6] Installing Caddy..."
if ! command -v caddy &> /dev/null; then
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y caddy
fi
caddy version

# ── 5. Project directory ───────────────────────────────────
echo "[5/6] Setting up the project directory..."
mkdir -p /opt/arctos
cd /opt/arctos

# Clone the repo (if not present)
if [ ! -d ".git" ]; then
  echo "Cloning the repository..."
  git clone https://github.com/agatho/arctos.git .
else
  echo "Updating the repository..."
  git pull --rebase
fi

# ── 6. Configuration ──────────────────────────────────────
echo "[6/6] Configuration..."

if [ ! -f ".env" ]; then
  echo "Creating .env from the template..."
  cp deploy/.env.production.example .env
  # Generate secure secrets
  sed -i "s|CHANGE_ME_AUTH_SECRET|$(openssl rand -hex 32)|" .env
  sed -i "s|CHANGE_ME_WB_KEY|$(openssl rand -hex 32)|" .env
  sed -i "s|CHANGE_ME_CRON|$(openssl rand -hex 16)|" .env
  sed -i "s|CHANGE_ME_DB_PW|$(openssl rand -base64 24)|" .env
  echo ""
  echo "========================================="
  echo "IMPORTANT: edit /opt/arctos/.env"
  echo "Set at least:"
  echo "  DOMAIN=arctos.example.com"
  echo "========================================="
else
  echo ".env already exists, skipping..."
fi

echo ""
echo "=== Setup complete ==="
echo ""
echo "Next steps:"
echo "  1. nano /opt/arctos/.env    (check domain + secrets)"
echo "  2. nano /opt/arctos/deploy/Caddyfile  (adjust the domain)"
echo "  3. cd /opt/arctos && docker compose -f docker-compose.production.yml up -d"
echo "  4. caddy start --config /opt/arctos/deploy/Caddyfile"
echo "  5. docker compose -f docker-compose.production.yml exec web npm run db:migrate-all"
echo ""
echo "  6. Create the first administrator (NO demo seed in production):"
echo "       docker compose -f docker-compose.production.yml exec web \\"
echo "         npm run db:create-admin -- --email <your.address@example.com>"
echo "     The script generates a random password, prints it ONCE and"
echo "     forces a change at the first login."
echo ""
echo "  7. Optional: authorise a platform administrator (S02-03). Only a"
echo "     platform admin may change cross-tenant configuration"
echo "     (feature_gate, subscription_plan, plugin, data_region,"
echo "     framework_mapping). The role can deliberately NOT be granted"
echo "     through the API:"
echo "       docker compose -f docker-compose.production.yml exec postgres \\"
echo "         psql -U grc -d grc_platform -c \"INSERT INTO platform_admin"
echo "         (user_id, reason) SELECT id, 'initial operator' FROM \\\"user\\\""
echo "         WHERE email='<your.address@example.com>';\""
echo ""
# [ARCTOS-FULL-2026-08-31 / WP3 · S02-01]
# This used to read: `echo "Login: admin@arctos.dev / admin123"` — the
# documented production path thereby created, on EVERY instance, an
# administrator with a password that is in the public repository. Together
# with `RUN_SEEDS=true` in the production template that was a direct
# authentication bypass without any further precondition. The demo seed now
# runs only outside NODE_ENV=production (or with
# ALLOW_PRODUCTION_SEED=true) and no longer assigns a fixed password.
echo "IMPORTANT: there is no preconfigured default login any more."
echo "           The formerly documented account admin@arctos.dev / admin123 has"
echo "           been removed; an existing system MUST delete it or change the"
echo "           password:"
echo "             UPDATE \"user\" SET is_active=false WHERE email='admin@arctos.dev';"
