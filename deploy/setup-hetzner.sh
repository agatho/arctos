#!/bin/bash
# ============================================================================
# ARCTOS GRC Platform — Hetzner CX42 Setup
# Server: 178.104.186.121 | Domain: arctos.charliehund.de
#
# Ausfuehren als root auf dem Server:
#   bash setup-hetzner.sh
# ============================================================================

set -euo pipefail

REPO="https://github.com/agatho/arctos.git"

# Domain: erster Parameter oder aus .env oder interaktiv abfragen
if [ -n "${1:-}" ]; then
  DOMAIN="$1"
elif [ -f /opt/arctos/.env ] && grep -q "^DOMAIN=" /opt/arctos/.env; then
  DOMAIN=$(grep "^DOMAIN=" /opt/arctos/.env | cut -d= -f2)
else
  read -rp "Domain fuer ARCTOS (z.B. arctos.firma.de): " DOMAIN
  if [ -z "$DOMAIN" ]; then
    echo "FEHLER: Domain ist erforderlich"
    exit 1
  fi
fi

echo "=== ARCTOS GRC Platform Setup ==="
echo "Server: $(hostname) | Domain: $DOMAIN"
echo ""

# ── 1. System-Updates ──────────────────────────────────────
echo "[1/8] System-Updates..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get upgrade -y -qq

# ── 2. Docker installieren ─────────────────────────────────
echo "[2/8] Docker installieren..."
if ! command -v docker &> /dev/null; then
  curl -fsSL https://get.docker.com | sh
  systemctl enable docker
  systemctl start docker
fi
echo "  Docker $(docker --version | cut -d' ' -f3)"

# ── 3. Caddy (Reverse Proxy + Auto-HTTPS) ──────────────────
echo "[3/8] Caddy installieren..."
if ! command -v caddy &> /dev/null; then
  apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg 2>/dev/null
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list > /dev/null
  apt-get update -qq && apt-get install -y -qq caddy
fi
echo "  Caddy $(caddy version | head -1)"

# ── 4. Git + Node (fuer Seeds) ─────────────────────────────
echo "[4/8] Tools installieren..."
apt-get install -y -qq git

# ── 5. Repository klonen ───────────────────────────────────
echo "[5/8] Repository klonen..."
mkdir -p /opt/arctos
cd /opt/arctos
if [ ! -d ".git" ]; then
  git clone "$REPO" .
else
  git pull --rebase origin main
fi

# ── 6. .env generieren ─────────────────────────────────────
echo "[6/8] Konfiguration generieren..."
if [ ! -f ".env" ]; then
  AUTH_SECRET=$(openssl rand -hex 32)
  WB_KEY=$(openssl rand -hex 32)
  CRON_SECRET=$(openssl rand -hex 16)
  DB_PW=$(openssl rand -base64 24 | tr -d '=/+' | head -c 24)
  # #SEC-F01: Passwort fuer die Nicht-Superuser-Runtime-Rolle grc_app.
  GRC_APP_PW=$(openssl rand -hex 24)

  cat > .env << ENVEOF
# ARCTOS GRC Platform — Production
# Generiert am $(date -u +"%Y-%m-%d %H:%M UTC")

DOMAIN=$DOMAIN
AUTH_URL=https://$DOMAIN
AUTH_SECRET=$AUTH_SECRET
AUTH_TRUST_HOST=true

DB_PASSWORD=$DB_PW
DATABASE_URL=postgresql://grc:$DB_PW@postgres:5432/grc_platform
# #SEC-F01: Runtime-Rolle grc_app (Nicht-Superuser, RLS wirkt). Die App
# verbindet zur Laufzeit ueber APP_DATABASE_URL=grc_app (siehe
# docker-compose.production.yml); Migrationen laufen weiter als grc.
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

  echo "  .env generiert mit sicheren Secrets"
else
  echo "  .env existiert bereits"
fi

# ── 7. Caddyfile schreiben ─────────────────────────────────
echo "[7/8] Caddyfile konfigurieren..."
mkdir -p /var/log/caddy

# Generate Caddyfile from template with actual domain
sed "s/__DOMAIN__/$DOMAIN/g" /opt/arctos/deploy/Caddyfile > /etc/caddy/Caddyfile

systemctl enable caddy
systemctl restart caddy
echo "  Caddy konfiguriert fuer $DOMAIN"

# ── 8. Docker Compose starten ──────────────────────────────
echo "[8/8] ARCTOS starten..."
cd /opt/arctos
docker compose -f docker-compose.production.yml up -d --build

# ── 8b. grc_app-Rolle provisionieren (#SEC-F01) ────────────
# Der Web-Entrypoint hat die Migrationen als grc ausgefuehrt (Tabellen
# existieren). Jetzt die Nicht-Superuser-Rolle grc_app anlegen + granten und
# web+worker neu starten, damit sie ueber APP_DATABASE_URL=grc_app verbinden.
echo ""
echo "[8b] grc_app-Rolle provisionieren..."
GRC_APP_PW=$(grep -E '^GRC_APP_PASSWORD=' /opt/arctos/.env | head -1 | cut -d= -f2-)
if [ -n "$GRC_APP_PW" ] && [ -f /opt/arctos/deploy/provision-grc-app.sh ]; then
  # Warten bis Postgres gesund ist (Migrationen des Entrypoints koennen laufen).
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
    echo "  WARNUNG: Provisionierung meldete Fehler — bitte pruefen."
  echo "  web+worker neu starten (verbinden nun als grc_app)..."
  docker compose -f docker-compose.production.yml up -d --force-recreate web worker 2>&1 | tail -3
else
  echo "  WARNUNG: GRC_APP_PASSWORD oder provision-grc-app.sh fehlt — grc_app nicht provisioniert."
fi

echo ""
echo "============================================="
echo "  ARCTOS GRC Platform — Setup abgeschlossen"
echo "============================================="
echo ""
echo "  URL:   https://$DOMAIN"
echo ""
# [ARCTOS-FULL-2026-08-31 / WP10 · S13-09e, Uebergabe aus WP3/S02-01]
# Hier stand "Login: admin@arctos.dev / admin123" und darunter sechs
# Test-Konten mit demselben Passwort. Diese Konten entstehen nur aus dem
# DEMO-Seed, den der Entrypoint in NODE_ENV=production verweigert — die
# Ausgabe war also entweder falsch (kein Login moeglich) oder, wenn der
# Operator sie zum Laufen brachte, ein Admin-Konto mit oeffentlich
# bekanntem Passwort in Produktion.
echo "  ERSTADMINISTRATOR ANLEGEN (einmalig):"
echo ""
echo "    cd /opt/arctos && docker compose -f docker-compose.production.yml \\"
echo "      exec -T worker sh -c 'cd /app && ADMIN_EMAIL=<ihre-adresse> \\"
echo "      tsx packages/db/src/create-admin.ts --email <ihre-adresse>'"
echo ""
echo "  Das Kommando gibt ein zufaelliges Erstpasswort aus und erzwingt die"
echo "  Aenderung bei der ersten Anmeldung. Es gibt KEIN Standardpasswort"
echo "  und keine vorangelegten Test-Konten (#S13-09e / #SEC-F04)."
echo ""
echo "  Logs:  docker compose -f docker-compose.production.yml logs -f web"
echo "  Stop:  docker compose -f docker-compose.production.yml down"
echo ""
