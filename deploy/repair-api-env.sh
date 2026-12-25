#!/usr/bin/env bash
# repair-api-env.sh — repair and verify /srv/aims/<env>/api.env on Contabo.
#
#   usage: bash repair-api-env.sh [staging|production]     (default: production)
#
# What it does:
#   1. backs up api.env
#   2. regenerates JWT_SECRET when it is missing, empty, or shorter than 32
#      chars (keeping exactly one definition)
#   3. reports duplicate keys and refuses to continue when DATABASE_URL still
#      looks like a placeholder (the `…neon…` value that broke bootstrap)
#   4. recreates the api container with --force-recreate (the environment is
#      baked in at container creation, so a restart keeps the stale value)
#   5. polls http://127.0.0.1/api/health through Caddy until it answers 200
#
# Safe to re-run: it never rewrites a JWT_SECRET that is already long enough,
# so re-running does not sign everybody out.
set -uo pipefail

ENVIRONMENT="${1:-production}"
DIR="/srv/aims/${ENVIRONMENT}"
ENVFILE="${DIR}/api.env"
IMAGEFILE="${DIR}/image.env"
COMPOSE="${DIR}/docker-compose.yml"
HOST_IP="13.140.183.18"

for f in "$ENVFILE" "$IMAGEFILE" "$COMPOSE"; do
	[ -f "$f" ] || { echo "❌ missing $f"; exit 1; }
done

echo "── repairing ${ENVFILE}"
cp -a "$ENVFILE" "${ENVFILE}.bak.$(date +%F-%H%M%S)"

# ── 1. JWT_SECRET ───────────────────────────────────────────────────────────
jwt_len=$(awk -F= '/^JWT_SECRET=/{ n=length($2) } END { print n+0 }' "$ENVFILE")
echo "   JWT_SECRET length: ${jwt_len}"
if [ "${jwt_len}" -lt 32 ]; then
	new=$(openssl rand -hex 32)
	grep -v '^JWT_SECRET=' "$ENVFILE" > "${ENVFILE}.tmp"
	printf 'JWT_SECRET=%s\n' "$new" >> "${ENVFILE}.tmp"
	mv "${ENVFILE}.tmp" "$ENVFILE"
	chmod 600 "$ENVFILE"
	unset new
	echo "   → regenerated JWT_SECRET (64 hex chars)"
else
	echo "   → JWT_SECRET is fine, left untouched"
fi

# ── 2. duplicate keys ───────────────────────────────────────────────────────
dups=$(grep -oE '^[A-Z0-9_]+=' "$ENVFILE" | tr -d '=' | sort | uniq -d | tr '\n' ' ')
if [ -n "${dups// /}" ]; then
	echo "   ⚠️ duplicate keys: ${dups}"
else
	echo "   → no duplicate keys"
fi

# ── 3. DATABASE_URL sanity ──────────────────────────────────────────────────
if grep -qE '^DATABASE_URL=.*(…|\.\.\.)' "$ENVFILE"; then
	echo "❌ DATABASE_URL still looks like a placeholder — fix it before continuing"
	exit 1
fi
echo "   → DATABASE_URL: $(grep -m1 '^DATABASE_URL=' "$ENVFILE" | sed -E 's#(://[^:]+:)[^@]*@#\1***@#')"

# ── 4. recreate the container ───────────────────────────────────────────────
echo "── recreating the api container"
docker compose --env-file "$IMAGEFILE" -f "$COMPOSE" up -d --force-recreate api

# ── 5. wait for health through Caddy ────────────────────────────────────────
echo "── waiting for /api/health"
code="000"
for _ in $(seq 1 15); do
	sleep 4
	code=$(curl -sS -o /tmp/aims-health.json -w '%{http_code}' \
		http://127.0.0.1/api/health -H "Host: ${HOST_IP}" 2>/dev/null || echo 000)
	echo "   ${code}  $(tr -d '\n' < /tmp/aims-health.json 2>/dev/null)"
	[ "$code" = "200" ] && break
done

if [ "$code" = "200" ]; then
	echo "✅ API healthy"
else
	echo "❌ API not healthy (last status ${code}) — last log lines:"
	docker compose --env-file "$IMAGEFILE" -f "$COMPOSE" logs --tail 25 api
fi

if [ -f /tmp/aims-health.json ] && grep -q '"minio":"down"' /tmp/aims-health.json 2>/dev/null; then
	echo
	echo "⚠️ R2 bucket is not reachable. Current value:"
	grep -m1 '^R2_BUCKET_NAME=' "$ENVFILE"
	echo "   If the bucket is actually 'aims', run:"
	echo "   sed -i 's/^R2_BUCKET_NAME=.*/R2_BUCKET_NAME=aims/' ${ENVFILE} && bash $0 ${ENVIRONMENT}"
fi
