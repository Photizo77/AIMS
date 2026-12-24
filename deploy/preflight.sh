#!/usr/bin/env bash
# ============================================================
# deploy/preflight.sh <staging|production> [key|net|auth|layout|all]
#
# Checks the whole SSH path to the Contabo box before anything is uploaded, so
# a failing deploy says exactly what is wrong instead of dying inside `scp`.
# The workflow runs each group as its own step, which means the name of the
# failing step alone identifies the problem.
#
#   key     DEPLOY_HOST set · private key parses · known_hosts usable
#   net     DNS (informational) · TCP port 22 reachable
#   auth    ssh login as $DEPLOY_USER
#   layout  /srv/aims/<env> writable · compose + api.env present · docker usable
#
# Env: DEPLOY_HOST, DEPLOY_USER (default deploy), KEY_PATH (~/.ssh/id_deploy)
# ============================================================
set -uo pipefail

ENV_NAME="${1:?usage: preflight.sh <staging|production> [key|net|auth|layout|all]}"
GROUP="${2:-all}"
HOST="${DEPLOY_HOST:-}"
USER_="${DEPLOY_USER:-deploy}"
KEY="${KEY_PATH:-$HOME/.ssh/id_deploy}"
KNOWN="$HOME/.ssh/known_hosts"
APP_DIR="/srv/aims/${ENV_NAME}"
FAILED=0

ok()   { printf '\033[1;32m  ✓\033[0m %s\n' "$*"; }
bad()  { printf '\033[1;31m  ✗\033[0m %s\n' "$*"; FAILED=1; }
note() { printf '    %s\n' "$*"; }

ssh_() { ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=yes "${USER_}@${HOST}" "$@"; }

want() { [[ "$GROUP" == "all" || "$GROUP" == "$1" ]]; }

finish() {
  if [[ $FAILED -ne 0 ]]; then printf '\033[1;31m✗ preflight "%s" failed\033[0m\n' "$GROUP"; exit 1; fi
  printf '\033[1;32m✓ preflight "%s" passed\033[0m\n' "$GROUP"
  exit 0
}

# ── key ──────────────────────────────────────────────────────────────────────
if want key; then
  printf '\033[1;34m▸ key\n\033[0m'
  if [[ -n "$HOST" ]]; then ok "DEPLOY_HOST=$HOST ($USER_ @ $ENV_NAME)"; else bad "DEPLOY_HOST secret is empty — add it in Settings → Secrets and variables → Actions"; fi

  if [[ -f "$KEY" ]]; then
    chmod 600 "$KEY"
    if ssh-keygen -y -f "$KEY" >/dev/null 2>&1; then
      ok "private key parses — $(ssh-keygen -lf "$KEY" 2>/dev/null | awk '{print $2" "$3}')"
      note "public half (must be in /home/${USER_}/.ssh/authorized_keys):"
      ssh-keygen -y -f "$KEY" 2>/dev/null | cut -c1-80 | sed 's/^/      /'
    else
      bad "DEPLOY_SSH_KEY is not a valid private key — paste the whole '-----BEGIN OPENSSH PRIVATE KEY-----' block (a passphrase-protected key cannot be used)"
    fi
  else
    bad "no key file at $KEY"
  fi

  if [[ -s "$KNOWN" ]]; then
    ok "known_hosts: $(grep -c . "$KNOWN") entr$([[ $(grep -c . "$KNOWN") -eq 1 ]] && echo y || echo ies)"
  else
    note "DEPLOY_KNOWN_HOSTS is empty — scanning the host key now"
    if ssh-keyscan -T 10 -H "$HOST" > "$KNOWN" 2>/dev/null && [[ -s "$KNOWN" ]]; then
      ok "host key scanned into known_hosts"
    else
      bad "could not scan the host key (port 22 unreachable?)"
    fi
  fi

  [[ "$GROUP" == "key" ]] && finish
fi

# ── net ──────────────────────────────────────────────────────────────────────
if want net; then
  printf '\033[1;34m▸ network\n\033[0m'
  if getent hosts "$HOST" >/dev/null 2>&1; then
    ok "$HOST → $(getent hosts "$HOST" | awk '{print $1}' | tr '\n' ' ')"
  else
    note "$HOST is not a resolvable name (fine for a bare IP)"
  fi
  if timeout 10 bash -c "exec 3<>/dev/tcp/${HOST}/22" 2>/dev/null; then
    ok "TCP 22 open on $HOST"
  else
    bad "cannot open TCP ${HOST}:22 — check the Contabo firewall (ufw allow 22), the IP, and that sshd is running"
  fi
  [[ "$GROUP" == "net" ]] && finish
fi

# ── auth ─────────────────────────────────────────────────────────────────────
if want auth; then
  printf '\033[1;34m▸ ssh authentication\n\033[0m'
  AUTH_OUT=$(ssh_ 'echo "connected as $(whoami) on $(hostname)"' 2>&1)
  if [[ $? -eq 0 ]]; then
    ok "$AUTH_OUT"
  else
    bad "ssh login failed"
    note "$(printf '%s' "$AUTH_OUT" | tail -2 | tr '\n' ' ')"
    note "→ add the public key above to /home/${USER_}/.ssh/authorized_keys on the server"
    note "→ check DEPLOY_USER (it must be the SSH user, e.g. deploy — not root)"
  fi
  [[ "$GROUP" == "auth" ]] && finish
fi

# ── layout ───────────────────────────────────────────────────────────────────
if want layout; then
  printf '\033[1;34m▸ remote layout\n\033[0m'
  WRITABLE=$(ssh_ "test -d '$APP_DIR' && test -w '$APP_DIR' && echo yes || echo no" 2>/dev/null)
  if [[ "$WRITABLE" == "yes" ]]; then
    ok "$APP_DIR exists and is writable"
  else
    bad "$APP_DIR missing or not writable — run deploy/setup-server.sh on the server"
  fi
  if [[ "$WRITABLE" == "yes" ]]; then
    if ssh_ "test -f '$APP_DIR/docker-compose.yml' && test -f '$APP_DIR/api.env'" 2>/dev/null; then
      ok "docker-compose.yml + api.env present"
    else
      bad "$APP_DIR/docker-compose.yml or api.env is missing (copy the compose file, create api.env chmod 600)"
    fi
    if ssh_ "docker info >/dev/null 2>&1" 2>/dev/null; then
      ok "docker usable by $USER_"
    else
      bad "$USER_ cannot run docker — usermod -aG docker $USER_ && re-login"
    fi
    if ssh_ "grep -q ghcr.io ~/.docker/config.json 2>/dev/null" 2>/dev/null; then
      ok "server is logged in to ghcr.io"
    else
      note "⚠ no ghcr.io login on the server — needed for the private API image:"
      note "    sudo -u $USER_ docker login ghcr.io -u <github-user> --password-stdin <<< <PAT read:packages>"
    fi
  fi
  [[ "$GROUP" == "layout" ]] && finish
fi

finish
