#!/usr/bin/env bash
# ============================================================
# AIMS — one-time Contabo server bootstrap
# Run ONCE as root on a fresh Ubuntu 22.04/24.04 box:
#     bash setup-server.sh
#
# What it does
#   · creates a non-root `deploy` user with SSH-key-only access
#   · firewall: only 22 (SSH), 80 and 443 (web) — everything else denied
#   · automatic security updates
#   · installs Docker (with the deploy user in the docker group) + Caddy
#   · creates the staging/production release directories
#   · installs the systemd timer that replaces Vercel's daily-notification cron
#   · installs the Caddyfile and reloads Caddy (automatic HTTPS)
#
# Re-running is safe: every step is idempotent.
# ============================================================
set -euo pipefail

DEPLOY_USER="${DEPLOY_USER:-deploy}"
APP_ROOT="/srv/aims"
CADDYFILE_SRC="${CADDYFILE_SRC:-$(dirname "$0")/Caddyfile}"
COMPOSE_STAGING_SRC="$(dirname "$0")/docker-compose.staging.yml"
COMPOSE_PROD_SRC="$(dirname "$0")/docker-compose.production.yml"
DAILY_SERVICE_SRC="$(dirname "$0")/aims-daily.service"
DAILY_TIMER_SRC="$(dirname "$0")/aims-daily.timer"

log() { printf '\n\033[1;32m▸ %s\033[0m\n' "$*"; }

[[ $EUID -eq 0 ]] || { echo "Run this as root (sudo bash setup-server.sh)"; exit 1; }

log "Installing base packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg rsync ufw unattended-upgrades fail2ban

log "Applying security updates automatically"
dpkg-reconfigure -f noninteractive unattended-upgrades || true

log "Creating the $DEPLOY_USER user (SSH key only)"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" "$DEPLOY_USER"
fi
usermod -aG sudo "$DEPLOY_USER"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
if [[ -f /root/.ssh/authorized_keys && ! -f /home/$DEPLOY_USER/.ssh/authorized_keys ]]; then
  # Carry over the key that got you onto the box so `deploy` can sign in.
  install -m 600 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /root/.ssh/authorized_keys "/home/$DEPLOY_USER/.ssh/authorized_keys"
  echo "  copied /root/.ssh/authorized_keys → /home/$DEPLOY_USER/.ssh/authorized_keys"
else
  echo "  add the CI public key (aims_ci_deploy_ci.pub) to /home/$DEPLOY_USER/.ssh/authorized_keys (paste it when you have it)"
fi
# Hardening: no password logins, no root login
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config
systemctl reload ssh || systemctl reload sshd || true

log "Firewall: SSH + web only"
ufw --force reset >/dev/null
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp  comment 'SSH'
ufw allow 80/tcp  comment 'HTTP (ACME + redirect)'
ufw allow 443/tcp comment 'HTTPS'
ufw --force enable

log "Installing Docker"
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker
usermod -aG docker "$DEPLOY_USER"

log "Installing Caddy (automatic HTTPS)"
if ! command -v caddy >/dev/null 2>&1; then
  curl -fsSL "https://dl.cloudsmith.io/public/caddy/stable/gpg.key" | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL "https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt" > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy
fi
install -d -m 750 -o caddy -g caddy /var/log/caddy
# Caddy runs as the `caddy` user. If the log dir/files belong to root, `caddy run`
# exits with "open /var/log/caddy/…: permission denied" and every reverse proxy
# stays down — so make the whole tree caddy-owned before (re)starting.
chown -R caddy:caddy /var/log/caddy
if [[ -f "$CADDYFILE_SRC" ]]; then
  install -m 644 "$CADDYFILE_SRC" /etc/caddy/Caddyfile
  caddy validate --config /etc/caddy/Caddyfile || { echo "Caddyfile is invalid — fix it before reloading"; exit 1; }
  systemctl enable caddy
  # restart, not reload: a reload fails silently if the running instance was not
  # started by this unit, which leaves the old config serving.
  systemctl restart caddy || { echo "  ⚠ caddy failed to start — journalctl -xeu caddy | tail -40"; exit 1; }
  systemctl is-active --quiet caddy && echo "  ✓ Caddy running"
else
  echo "  ⚠ Caddyfile not found at $CADDYFILE_SRC — copy deploy/Caddyfile to /etc/caddy/Caddyfile"
fi

log "Creating release directories"
for ENV_NAME in staging production; do
  install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_ROOT/$ENV_NAME/web/releases"
  install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_ROOT/$ENV_NAME/api"
  if [[ $ENV_NAME == staging && -f "$COMPOSE_STAGING_SRC" ]]; then
    install -m 644 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$COMPOSE_STAGING_SRC" "$APP_ROOT/$ENV_NAME/docker-compose.yml"
  fi
  if [[ $ENV_NAME == production && -f "$COMPOSE_PROD_SRC" ]]; then
    install -m 644 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$COMPOSE_PROD_SRC" "$APP_ROOT/$ENV_NAME/docker-compose.yml"
  fi
  if [[ ! -f "$APP_ROOT/$ENV_NAME/api.env" ]]; then
    echo "  ⚠ create $APP_ROOT/$ENV_NAME/api.env (chmod 600, owner $DEPLOY_USER) from deploy/env/*.env.example"
  fi
done

log "Installing the daily-notification timer (replaces the Vercel schedule)"
if [[ -f "$DAILY_SERVICE_SRC" && -f "$DAILY_TIMER_SRC" ]]; then
  install -m 644 "$DAILY_SERVICE_SRC" /etc/systemd/system/aims-daily.service
  install -m 644 "$DAILY_TIMER_SRC"   /etc/systemd/system/aims-daily.timer
  systemctl daemon-reload
  systemctl enable --now aims-daily.timer
  systemctl list-timers aims-daily.timer --no-pager || true
else
  echo "  ⚠ aims-daily.service/.timer not found next to this script — copy deploy/aims-daily.* first"
fi

log "Done"
cat <<EOF

Next steps
  1. DNS (ardhi.org.ug):  www → $(hostname -I | awk '{print $1}')
                         ardhi.org.ug → same
                         api / api-staging / staging → same
  2. Fill $APP_ROOT/staging/api.env and $APP_ROOT/production/api.env  (chmod 600)
  3. Add the CI deploy key (aims_ci_deploy_ci.pub) to /home/$DEPLOY_USER/.ssh/authorized_keys
  4. Push to dev (staging) / main-production (production) — the pipeline takes over.
EOF
