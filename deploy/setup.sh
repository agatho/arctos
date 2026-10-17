#!/bin/bash
# ============================================================================
# ARCTOS GRC Platform — Hetzner CX42 Setup Script
# Fuer Ubuntu 24.04 LTS auf Hetzner Cloud (16GB RAM, 8 vCPU)
#
# Ausfuehren als root:
#   curl -sSL https://raw.githubusercontent.com/agatho/arctos/main/deploy/setup.sh | bash
# ============================================================================

set -euo pipefail

echo "=== ARCTOS GRC Platform Setup ==="
echo "Server: $(hostname) | $(cat /etc/os-release | grep PRETTY_NAME | cut -d= -f2)"

# ── 1. System-Updates ──────────────────────────────────────
echo "[1/6] System-Updates..."
apt-get update -qq && apt-get upgrade -y -qq

# ── 2. Docker installieren ─────────────────────────────────
echo "[2/6] Docker installieren..."
if ! command -v docker &> /dev/null; then
  curl -fsSL https://get.docker.com | sh
  systemctl enable docker
  systemctl start docker
fi
docker --version

# ── 3. Docker Compose (Plugin) ─────────────────────────────
echo "[3/6] Docker Compose pruefen..."
docker compose version

# ── 4. Caddy (Reverse Proxy + Auto-HTTPS) ──────────────────
echo "[4/6] Caddy installieren..."
if ! command -v caddy &> /dev/null; then
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y caddy
fi
caddy version

# ── 5. Projektverzeichnis ──────────────────────────────────
echo "[5/6] Projektverzeichnis einrichten..."
mkdir -p /opt/arctos
cd /opt/arctos

# Klone Repo (falls nicht vorhanden)
if [ ! -d ".git" ]; then
  echo "Repository klonen..."
  git clone https://github.com/agatho/arctos.git .
else
  echo "Repository aktualisieren..."
  git pull --rebase
fi

# ── 6. Konfiguration ──────────────────────────────────────
echo "[6/6] Konfiguration..."

if [ ! -f ".env" ]; then
  echo "Erstelle .env aus Template..."
  cp deploy/.env.production.example .env
  # Generiere sichere Secrets
  sed -i "s|CHANGE_ME_AUTH_SECRET|$(openssl rand -hex 32)|" .env
  sed -i "s|CHANGE_ME_WB_KEY|$(openssl rand -hex 32)|" .env
  sed -i "s|CHANGE_ME_CRON|$(openssl rand -hex 16)|" .env
  sed -i "s|CHANGE_ME_DB_PW|$(openssl rand -base64 24)|" .env
  echo ""
  echo "========================================="
  echo "WICHTIG: Bearbeiten Sie /opt/arctos/.env"
  echo "Setzen Sie mindestens:"
  echo "  DOMAIN=arctos.ihrefirma.de"
  echo "========================================="
else
  echo ".env existiert bereits, ueberspringe..."
fi

echo ""
echo "=== Setup abgeschlossen ==="
echo ""
echo "Naechste Schritte:"
echo "  1. nano /opt/arctos/.env    (Domain + Secrets pruefen)"
echo "  2. nano /opt/arctos/deploy/Caddyfile  (Domain anpassen)"
echo "  3. cd /opt/arctos && docker compose -f docker-compose.production.yml up -d"
echo "  4. caddy start --config /opt/arctos/deploy/Caddyfile"
echo "  5. docker compose -f docker-compose.production.yml exec web npm run db:migrate-all"
echo ""
echo "  6. Ersten Administrator anlegen (KEIN Demo-Seed in Produktion):"
echo "       docker compose -f docker-compose.production.yml exec web \\"
echo "         npm run db:create-admin -- --email <ihre.adresse@firma.de>"
echo "     Das Skript erzeugt ein Zufallspasswort, gibt es EINMAL aus und"
echo "     erzwingt die Aenderung bei der ersten Anmeldung."
echo ""
echo "  7. Optional: Plattform-Administrator berechtigen (S02-03). Nur ein"
echo "     Plattform-Admin darf mandantenuebergreifende Konfiguration"
echo "     (feature_gate, subscription_plan, plugin, data_region,"
echo "     framework_mapping) aendern. Die Rolle ist bewusst NICHT ueber die"
echo "     API vergebbar:"
echo "       docker compose -f docker-compose.production.yml exec postgres \\"
echo "         psql -U grc -d grc_platform -c \"INSERT INTO platform_admin"
echo "         (user_id, reason) SELECT id, 'initial operator' FROM \\\"user\\\""
echo "         WHERE email='<ihre.adresse@firma.de>';\""
echo ""
# [ARCTOS-FULL-2026-08-31 / WP3 · S02-01]
# Hier stand: `echo "Login: admin@arctos.dev / admin123"` — der dokumentierte
# Produktionspfad legte damit auf JEDER Instanz einen Administrator mit einem
# Passwort an, das im oeffentlichen Repository steht. Zusammen mit
# `RUN_SEEDS=true` im Produktions-Template war das ein direkter
# Authentifizierungs-Bypass ohne jede weitere Voraussetzung. Der Demo-Seed
# laeuft jetzt nur noch ausserhalb von NODE_ENV=production (bzw. mit
# ALLOW_PRODUCTION_SEED=true) und vergibt kein festes Passwort mehr.
echo "WICHTIG: Es gibt keinen vorkonfigurierten Standard-Login mehr."
echo "         Das frueher dokumentierte Konto admin@arctos.dev / admin123 ist"
echo "         entfernt; ein Bestandssystem MUSS es loeschen oder das Passwort"
echo "         aendern:"
echo "           UPDATE \"user\" SET is_active=false WHERE email='admin@arctos.dev';"
