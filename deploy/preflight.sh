#!/usr/bin/env bash
# ============================================================
# deploy/preflight.sh <staging|production> [host|keyfmt|hostkey|net|auth|layout|all]
#
# Validates the SSH path to the Contabo box before anything is uploaded, so a
# failing deploy names its cause instead of dying inside `scp`. The workflow
# runs each group as its own step — the failing step name identifies the issue.
#
#   host     DEPLOY_HOST is set
#   keyfmt   the private key is a key and parses (prints its fingerprint)
#   hostkey  known_hosts usable (scanned automatically when empty)
#   net      DNS (informational) + TCP port 22 reachable
#   auth     ssh login as DEPLOY_USER
#   layout   /srv/aims/<env> writable · compose + api.env present · docker usable
#
# Env: DEPLOY_HOST · DEPLOY_USER (default: deploy) · KEY_PATH (~/.ssh/id_deploy)
# ============================================================
set -uo pipefail

ENV_NAME="${1:?usage: preflight.sh <staging|production> [host|keyfmt|hostkey|net|auth|layout|all]}"
GROUP="${2:-all}"
HOST="${DEPLOY_HOST:-}"
SSH_USER="${DEPLOY_USER:-deploy}"
KEY="${KEY_PATH:-$HOME/.ssh/id_deploy}"
KNOWN="$HOME/.ssh/known_hosts"
APP_DIR="/srv/aims/${ENV_NAME}"
FAILED=0

ok()   { printf '\033[1;32m  ✓\033[0m %s\n' "$*"; }
bad()  { printf '\033[1;31m  ✗\033[0m %s\n' "$*"; FAILED=1; }
note() { printf '    %s\n' "$*"; }
hdr()  { printf '\033[1;34m▸ %s\n\033[0m' "$1"; }
want() { [[ "$GROUP" == "all" || "$GROUP" == "$1" ]]; }

ssh_() { ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=yes "${SSH_USER}@${HOST}" "$@"; }

finish() {
  if [[ $FAILED -ne 0 ]]; then printf '\033[1;31m✗ preflight "%s" failed\033[0m\n' "$GROUP"; exit 1; fi
  printf '\033[1;32m✓ preflight "%s" passed\033[0m\n' "$GROUP"; exit 0
}

# ── host ─────────────────────────────────────────────────────────────────────
if want host; then
  hdr "host"
  if [[ -n "$HOST" ]]; then
    ok "DEPLOY_HOST=$HOST  (ssh user: $SSH_USER · environment: $ENV_NAME)"
  else
    bad "DEPLOY_HOST secret is empty — Settings → Secrets and variables → Actions"
  fi
  [[ "$GROUP" == "host" ]] && finish
fi

# ── keyfmt ───────────────────────────────────────────────────────────────────
if want keyfmt; then
  hdr "private key format"
  if [[ ! -f "$KEY" ]]; then
    bad "no key file at $KEY"
  else
    chmod 600 "$KEY"
    note "first line: $(head -1 "$KEY" | cut -c1-38) … ($(wc -c < "$KEY") bytes)"
    if grep -q "PRIVATE KEY" "$KEY"; then
      ok "contains a PKCS/OpenSSH private key block"
    else
      bad "secret does not look like a private key — it must be the whole private key file (not the .pub, not a PuTTY .ppk)"
    fi
    if ssh-keygen -y -f "$KEY" >/dev/null 2>&1; then
      ok "key parses — $(ssh-keygen -lf "$KEY" 2>/dev/null | awk '{print $2" "$3}')"
      note "public half (must appear in authorized_keys on the server):"
      ssh-keygen -y -f "$KEY" 2>/dev/null | cut -c1-80 | sed 's/^/      /'
    else
      bad "ssh-keygen cannot read the key — passphrase-protected or truncated"
      note "create a dedicated key with no passphrase, then store it as the secret:"
      note "    ssh-keygen -t ed25519 -N \"\" -C aims-deploy -f ~/.ssh/aims_deploy"
      note "    ssh-copy-id -i ~/.ssh/aims_deploy.pub ${SSH_USER}@${HOST}"
      note "    gh secret set DEPLOY_SSH_KEY --body-file ~/.ssh/aims_deploy"
    fi
  fi
  [[ "$GROUP" == "keyfmt" ]] && finish
fi

# ── hostkey ──────────────────────────────────────────────────────────────────
if want hostkey; then
  hdr "host key (known_hosts)"
  if [[ -s "$KNOWN" ]]; then
    COUNT=$(grep -c . "$KNOWN")
    ok "known_hosts has $COUNT entr$([[ $COUNT -eq 1 ]] && echo y || echo ies)"
  else
    note "DEPLOY_KNOWN_HOSTS is empty — scanning the host key now"
    if ssh-keyscan -T 10 -H "$HOST" > "$KNOWN" 2>/dev/null && [[ -s "$KNOWN" ]]; then
      ok "host key scanned"
    else
      bad "could not scan the host key — port 22 unreachable or DEPLOY_HOST is wrong"
    fi
  fi
  [[ "$GROUP" == "hostkey" ]] && finish
fi

# ── net ──────────────────────────────────────────────────────────────────────
if want net; then
  hdr "network"
  if getent hosts "$HOST" >/dev/null 2>&1; then
    ok "$HOST → $(getent hosts "$HOST" | awk '{print $1}' | tr '\n' ' ')"
  else
    note "$HOST is not a resolvable name (fine for a bare IP)"
  fi
  if timeout 10 bash -c "exec 3<>/dev/tcp/${HOST}/22" 2>/dev/null; then
    ok "TCP 22 open on $HOST"
  else
    bad "cannot open TCP ${HOST}:22 — check the firewall (ufw allow 22), the IP, and sshd"
  fi
  [[ "$GROUP" == "net" ]] && finish
fi

# ── auth ─────────────────────────────────────────────────────────────────────
if want auth; then
  hdr "ssh authentication"
  AUTH_OUT=$(ssh_ 'echo "connected as $(whoami) on $(hostname)"' 2>&1)
  if [[ $? -eq 0 ]]; then
    ok "$AUTH_OUT"
  else
    bad "ssh login failed"
    note "$(printf '%s' "$AUTH_OUT" | tail -2 | tr '\n' ' ')"
    note "→ the public half of the key must be in /home/${SSH_USER}/.ssh/authorized_keys"
    note "→ DEPLOY_USER must be the ssh user (deploy), not root"
  fi
  [[ "$GROUP" == "auth" ]] && finish
fi

# ── layout ───────────────────────────────────────────────────────────────────
if want layout; then
  hdr "remote layout"
  WRITABLE=$(ssh_ "test -d '$APP_DIR' && test -w '$APP_DIR' && echo yes || echo no" 2>/dev/null)
  if [[ "$WRITABLE" == "yes" ]]; then
    ok "$APP_DIR exists and is writable"
    if ssh_ "test -f '$APP_DIR/docker-compose.yml' && test -f '$APP_DIR/api.env'" 2>/dev/null; then
      ok "docker-compose.yml + api.env present"
    else
      bad "$APP_DIR/docker-compose.yml or api.env is missing"
    fi
    if ssh_ "docker info >/dev/null 2>&1" 2>/dev/null; then
      ok "docker usable by $SSH_USER"
    else
      bad "$SSH_USER cannot run docker — usermod -aG docker $SSH_USER (then re-login)"
    fi
    if ssh_ "grep -q ghcr.io ~/.docker/config.json 2>/dev/null" 2>/dev/null; then
      ok "server is logged in to ghcr.io"
    else
      note "⚠ no ghcr.io login on the server — needed for the private API image:"
      note "    sudo -u $SSH_USER docker login ghcr.io -u <github-user> --password-stdin <<< <PAT read:packages>"
    fi
  else
    bad "$APP_DIR missing or not writable — run deploy/setup-server.sh on the server"
  fi
  [[ "$GROUP" == "layout" ]] && finish
fi

finish
