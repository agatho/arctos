#!/bin/bash
# ============================================================================
# ARCTOS GRC Platform — Hetzner CX42 Setup
# Server: 178.104.186.121 | Domain: arctos.charliehund.de
#
# Run as root on the server:
#   bash setup-hetzner.sh
# ============================================================================

set -euo pipefail

REPO="https://github.com/agatho/arctos.git"

# Domain: first parameter, or from .env, or asked interactively
if [ -n "${1:-}" ]; then
  DOMAIN="$1"
elif [ -f /opt/arctos/.env ] && grep -q "^DOMAIN=" /opt/arctos/.env; then
  DOMAIN=$(grep "^DOMAIN=" /opt/arctos/.env | cut -d= -f2)
else
  read -rp "Domain for ARCTOS (e.g. arctos.example.com): " DOMAIN
  if [ -z "$DOMAIN" ]; then
    echo "ERROR: a domain is required"
    exit 1
  fi
fi

echo "=== ARCTOS GRC Platform Setup ==="
echo "Server: $(hostname) | Domain: $DOMAIN"
echo ""

# ── 1. System updates ──────────────────────────────────────
echo "[1/8] System updates..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get upgrade -y -qq

# ── 2. Install Docker ──────────────────────────────────────
echo "[2/8] Installing Docker..."
if ! command -v docker &> /dev/null; then
  curl -fsSL https://get.docker.com | sh
  systemctl enable docker
  systemctl start docker
fi
echo "  Docker $(docker --version | cut -d' ' -f3)"

# ── 3. Caddy (Reverse Proxy + Auto-HTTPS) ──────────────────
echo "[3/8] Installing Caddy..."
if ! command -v caddy &> /dev/null; then
  apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg 2>/dev/null
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list > /dev/null
  apt-get update -qq && apt-get install -y -qq caddy
fi
echo "  Caddy $(caddy version | head -1)"

# ── 4. Git + Node (for seeds) ──────────────────────────────
echo "[4/8] Installing tools..."
apt-get install -y -qq git

# ── 5. Clone the repository ────────────────────────────────
echo "[5/8] Cloning the repository..."
mkdir -p /opt/arctos
cd /opt/arctos
if [ ! -d ".git" ]; then
  git clone "$REPO" .
else
  git pull --rebase origin main
fi

# ── 6. Generate .env ───────────────────────────────────────
echo "[6/8] Generating the configuration..."
if [ ! -f ".env" ]; then
  AUTH_SECRET=$(openssl rand -hex 32)
  WB_KEY=$(openssl rand -hex 32)
  CRON_SECRET=$(openssl rand -hex 16)
  DB_PW=$(openssl rand -base64 24 | tr -d '=/+' | head -c 24)
  # #SEC-F01: password for the non-superuser runtime role grc_app.
  GRC_APP_PW=$(openssl rand -hex 24)

  cat > .env << ENVEOF
# ARCTOS GRC Platform — Production
# Generated on $(date -u +"%Y-%m-%d %H:%M UTC")

DOMAIN=$DOMAIN
AUTH_URL=https://$DOMAIN
AUTH_SECRET=$AUTH_SECRET
AUTH_TRUST_HOST=true

DB_PASSWORD=$DB_PW
DATABASE_URL=postgresql://grc:$DB_PW@postgres:5432/grc_platform
# #SEC-F01: runtime role grc_app (non-superuser, RLS applies). At runtime
# the app connects via APP_DATABASE_URL=grc_app (see
# docker-compose.production.yml); migrations still run as grc.
GRC_APP_PASSWORD=$GRC_APP_PW

WB_ENCRYPTION_KEY=$WB_KEY
CRON_SECRET=$CRON_SECRET

NODE_ENV=production
PORT=3000
REDIS_URL=redis://redis:6379

RUN_SEEDS=true
EMAIL_ENABLED=false

# Optional:
# RESEND_API_KEY=re_xxxxxxxxxxxxx
# ANTHROPIC_API_KEY=sk-ant-xxxxxxxxxxxxx
ENVEOF

  echo "  .env generated with secure secrets"
else
  echo "  .env already exists"
fi

# ── 7. Write the Caddyfile ─────────────────────────────────
echo "[7/8] Configuring the Caddyfile..."
mkdir -p /var/log/caddy

# Generate Caddyfile from template with actual domain
sed "s/__DOMAIN__/$DOMAIN/g" /opt/arctos/deploy/Caddyfile > /etc/caddy/Caddyfile

systemctl enable caddy
systemctl restart caddy
echo "  Caddy configured for $DOMAIN"

# ── 8. Start Docker Compose ────────────────────────────────
echo "[8/8] Starting ARCTOS..."
cd /opt/arctos
docker compose -f docker-compose.production.yml up -d --build

# ── 8b. Provision the grc_app role (#SEC-F01) ──────────────
# The web entrypoint has run the migrations as grc (the tables exist). Now
# create the non-superuser role grc_app + grant it, and restart web+worker
# so that they connect via APP_DATABASE_URL=grc_app.
echo ""
echo "[8b] Provisioning the grc_app role..."
GRC_APP_PW=$(grep -E '^GRC_APP_PASSWORD=' /opt/arctos/.env | head -1 | cut -d= -f2-)
if [ -n "$GRC_APP_PW" ] && [ -f /opt/arctos/deploy/provision-grc-app.sh ]; then
  # Wait until Postgres is healthy (the entrypoint's migrations may be running).
  for i in $(seq 1 30); do
    if docker compose -f docker-compose.production.yml exec -T postgres \
         pg_isready -U grc -d grc_platform >/dev/null 2>&1; then
      break
    fi
    sleep 2
  done
  GRC_APP_PASSWORD="$GRC_APP_PW" \
  COMPOSE_FILE=/opt/arctos/docker-compose.production.yml \
    bash /opt/arctos/deploy/provision-grc-app.sh grc_platform 2>&1 | sed 's/^/  /' || \
    echo "  WARNING: provisioning reported errors — please check."
  echo "  Restarting web+worker (they now connect as grc_app)..."
  docker compose -f docker-compose.production.yml up -d --force-recreate web worker 2>&1 | tail -3
else
  echo "  WARNING: GRC_APP_PASSWORD or provision-grc-app.sh is missing — grc_app not provisioned."
fi

echo ""
echo "============================================="
echo "  ARCTOS GRC Platform — setup complete"
echo "============================================="
echo ""
echo "  URL:   https://$DOMAIN"
echo ""
# [ARCTOS-FULL-2026-08-31 / WP10 · S13-09e, handover from WP3/S02-01]
# This used to read "Login: admin@arctos.dev / admin123", followed by six
# test accounts with the same password. Those accounts only come from the
# DEMO seed, which the entrypoint refuses under NODE_ENV=production — so the
# output was either wrong (no login possible) or, if the operator got it
# working, an admin account with a publicly known password in production.
echo "  CREATE THE FIRST ADMINISTRATOR (once):"
echo ""
echo "    cd /opt/arctos && docker compose -f docker-compose.production.yml \\"
echo "      exec -T worker sh -c 'cd /app && ADMIN_EMAIL=<your-address> \\"
echo "      tsx packages/db/src/create-admin.ts --email <your-address>'"
echo ""
echo "  The command prints a random initial password and forces a change"
echo "  at the first login. There is NO default password and there are"
echo "  no pre-created test accounts (#S13-09e / #SEC-F04)."
echo ""
echo "  Logs:  docker compose -f docker-compose.production.yml logs -f web"
echo "  Stop:  docker compose -f docker-compose.production.yml down"
echo ""
