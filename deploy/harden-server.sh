#!/bin/bash
# ============================================================================
# ARCTOS Server Hardening — Hetzner CX42
# Run as root BEFORE the app deployment runs
#
# What this script does:
# 1. Create the system user 'arctos' (no root for the app)
# 2. Harden SSH (no root login, no password login, keys only)
# 3. Firewall (UFW) — only 22, 80, 443
# 4. fail2ban against brute force
# 5. Automatic security updates
# 6. Kernel hardening (sysctl)
# 7. Prepare Docker rootless mode
# ============================================================================

set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "ERROR: this script must be run as root"
  exit 1
fi

echo "============================================="
echo "  ARCTOS Server Hardening"
echo "  $(date -u +"%Y-%m-%d %H:%M UTC")"
echo "============================================="
echo ""

# ── 1. System updates ──────────────────────────────────────
echo "[1/9] System updates..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get upgrade -y -qq
apt-get dist-upgrade -y -qq

# ── 2. System user 'arctos' ────────────────────────────────
echo "[2/9] Creating user 'arctos'..."
if ! id arctos &>/dev/null; then
  adduser --disabled-password --gecos "ARCTOS Service Account" arctos
  usermod -aG sudo arctos
  usermod -aG docker arctos 2>/dev/null || true

  # Take over the SSH key from root
  mkdir -p /home/arctos/.ssh
  if [ -f /root/.ssh/authorized_keys ]; then
    cp /root/.ssh/authorized_keys /home/arctos/.ssh/authorized_keys
  fi
  chown -R arctos:arctos /home/arctos/.ssh
  chmod 700 /home/arctos/.ssh
  chmod 600 /home/arctos/.ssh/authorized_keys 2>/dev/null || true

  echo "  User 'arctos' created"
  echo ""
  echo "  IMPORTANT: before SSH is hardened, make sure"
  echo "  you have stored an SSH key!"
  echo ""
  echo "  From your local machine:"
  echo "    ssh-copy-id arctos@$(hostname -I | awk '{print $1}')"
  echo ""
else
  echo "  User 'arctos' already exists"
fi

# ── 3. Harden SSH ──────────────────────────────────────────
echo "[3/9] Hardening SSH..."
SSHD_CONFIG="/etc/ssh/sshd_config"

# Backup
cp "$SSHD_CONFIG" "${SSHD_CONFIG}.backup.$(date +%s)"

# Change the SSH port (optional, reduces noise in the logs)
# sed -i 's/^#\?Port .*/Port 2222/' "$SSHD_CONFIG"

# Disable root login (only after the arctos user has an SSH key!)
# WARNING: only activated on the second run (after key setup)
if [ -f /home/arctos/.ssh/authorized_keys ] && [ -s /home/arctos/.ssh/authorized_keys ]; then
  sed -i 's/^#\?PermitRootLogin .*/PermitRootLogin no/' "$SSHD_CONFIG"
  echo "  Root login disabled (SSH key for arctos present)"
else
  sed -i 's/^#\?PermitRootLogin .*/PermitRootLogin prohibit-password/' "$SSHD_CONFIG"
  echo "  Root login by SSH key only (password disabled)"
  echo "  WARNING: store an SSH key for 'arctos' and run the script again!"
fi

# Disable password login
sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/' "$SSHD_CONFIG"
sed -i 's/^#\?ChallengeResponseAuthentication .*/ChallengeResponseAuthentication no/' "$SSHD_CONFIG"
sed -i 's/^#\?UsePAM .*/UsePAM no/' "$SSHD_CONFIG"

# Further hardening
cat >> "$SSHD_CONFIG" << 'SSHEOF'

# ARCTOS Hardening
MaxAuthTries 3
LoginGraceTime 30
ClientAliveInterval 300
ClientAliveCountMax 2
AllowUsers arctos
X11Forwarding no
AllowTcpForwarding no
SSHEOF

# Remove duplicates
awk '!seen[$0]++' "$SSHD_CONFIG" > "${SSHD_CONFIG}.tmp" && mv "${SSHD_CONFIG}.tmp" "$SSHD_CONFIG"

systemctl restart ssh 2>/dev/null || systemctl restart sshd
echo "  SSH hardened"

# ── 4. Firewall (UFW) ─────────────────────────────────────
echo "[4/9] Configuring the firewall..."
apt-get install -y -qq ufw

ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp comment 'SSH'
ufw allow 80/tcp comment 'HTTP (Caddy redirect)'
ufw allow 443/tcp comment 'HTTPS (Caddy)'

# Rate limiting on SSH
ufw limit 22/tcp

echo "y" | ufw enable
echo "  UFW active: only 22 (SSH), 80 (HTTP), 443 (HTTPS)"

# ── 5. fail2ban ────────────────────────────────────────────
echo "[5/9] Installing fail2ban..."
apt-get install -y -qq fail2ban

cat > /etc/fail2ban/jail.local << 'F2BEOF'
[DEFAULT]
bantime = 3600
findtime = 600
maxretry = 3
backend = systemd

[sshd]
enabled = true
port = 22
maxretry = 3
bantime = 7200

[caddy-auth]
enabled = true
port = 80,443
filter = caddy-auth
logpath = /var/log/caddy/arctos.log
maxretry = 10
findtime = 300
bantime = 3600

[caddy-login]
enabled = true
port = 80,443
filter = caddy-login
logpath = /var/log/caddy/arctos.log
maxretry = 5
findtime = 120
bantime = 1800
F2BEOF

# Caddy Auth-Failure Filter (API 401/403)
mkdir -p /etc/fail2ban/filter.d
cat > /etc/fail2ban/filter.d/caddy-auth.conf << 'FILTEREOF'
[Definition]
failregex = ^.*"remote_ip":"<HOST>".*"status":(401|403).*$
ignoreregex =
FILTEREOF

# Caddy Login Brute-Force Filter (POST to auth callback)
cat > /etc/fail2ban/filter.d/caddy-login.conf << 'FILTEREOF'
[Definition]
failregex = ^.*"remote_ip":"<HOST>".*"uri":"/api/auth/callback/credentials".*"method":"POST".*$
ignoreregex =
FILTEREOF

systemctl enable fail2ban
systemctl restart fail2ban
echo "  fail2ban active: SSH (3 attempts/7200s ban) + Caddy auth"

# ── 6. Automatic security updates ──────────────────────────
echo "[6/9] Automatic security updates..."
apt-get install -y -qq unattended-upgrades

cat > /etc/apt/apt.conf.d/20auto-upgrades << 'AUTOEOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
AUTOEOF

cat > /etc/apt/apt.conf.d/50unattended-upgrades << 'UUEOF'
Unattended-Upgrade::Allowed-Origins {
  "${distro_id}:${distro_codename}-security";
  "${distro_id}ESMApps:${distro_codename}-apps-security";
};
Unattended-Upgrade::Remove-Unused-Dependencies "true";
Unattended-Upgrade::Automatic-Reboot "false";
UUEOF

echo "  Automatic security updates enabled"

# ── 7. Kernel-Hardening (sysctl) ──────────────────────────
echo "[7/9] Hardening the kernel..."
cat > /etc/sysctl.d/99-arctos-hardening.conf << 'SYSEOF'
# IP Spoofing Protection
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.default.rp_filter = 1

# Ignore ICMP Redirects
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv6.conf.all.accept_redirects = 0

# Ignore Send Redirects
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.default.send_redirects = 0

# SYN Flood Protection
net.ipv4.tcp_syncookies = 1
net.ipv4.tcp_max_syn_backlog = 2048

# Log Martians
net.ipv4.conf.all.log_martians = 1

# Disable Source Routing
net.ipv4.conf.all.accept_source_route = 0
net.ipv6.conf.all.accept_source_route = 0

# Disable ICMP Broadcast
net.ipv4.icmp_echo_ignore_broadcasts = 1

# Memory Protection
kernel.randomize_va_space = 2

# Restrict dmesg
kernel.dmesg_restrict = 1

# Restrict kernel pointer exposure
kernel.kptr_restrict = 2
SYSEOF

sysctl --system > /dev/null 2>&1
echo "  Kernel parameters hardened"

# ── 8. Install + harden Docker ───────────────────────────
echo "[8/9] Installing and hardening Docker..."
if ! command -v docker &> /dev/null; then
  curl -fsSL https://get.docker.com | sh
  systemctl enable docker
fi

# Docker group for arctos
usermod -aG docker arctos

# Hardened daemon config
mkdir -p /etc/docker
cat > /etc/docker/daemon.json << 'DOCKEREOF'
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  },
  "no-new-privileges": true,
  "icc": false,
  "live-restore": true,
  "userland-proxy": false
}
DOCKEREOF

systemctl restart docker
echo "  Docker installed + hardened: no-new-privileges, ICC disabled, log rotation"

# ── 9. Prepare the app directory ──────────────────────────
echo "[9/9] Preparing the app directory..."
mkdir -p /opt/arctos
chown arctos:arctos /opt/arctos
echo "  /opt/arctos now belongs to the arctos user"

echo ""
echo "============================================="
echo "  Server hardening complete"
echo "============================================="
echo ""
echo "  Summary:"
echo "  - User 'arctos' created (sudo + docker)"
echo "  - SSH: key auth only, no password, MaxAuthTries 3"
echo "  - Firewall: only 22/80/443, rate limiting on SSH"
echo "  - fail2ban: SSH + Caddy auth failures"
echo "  - Auto updates: security patches applied automatically"
echo "  - Kernel: SYN flood protection, anti-spoofing, ASLR"
echo "  - Docker: no-new-privileges, ICC disabled"
echo ""
echo "  NEXT STEPS:"
echo "  1. Store an SSH key (from your machine):"
echo "     ssh-copy-id arctos@178.104.186.121"
echo ""
echo "  2. Test that the arctos login works:"
echo "     ssh arctos@178.104.186.121"
echo ""
echo "  3. Deploy the app (as arctos, NOT as root):"
echo "     ssh arctos@178.104.186.121"
echo "     cd /opt/arctos"
echo "     git clone https://github.com/agatho/arctos.git ."
echo "     sudo bash deploy/setup-hetzner.sh"
echo ""
