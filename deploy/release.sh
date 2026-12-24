#!/usr/bin/env bash
# ============================================================
# AIMS — release / rollback helper, executed over SSH by CI.
#
#   release.sh <staging|production> <release-id> <api-image> <web-tarball|-->
#
# Steps (all atomic-ish, with automatic rollback):
#   1. record the currently serving web release + API image
#   2. unpack the web build into web/releases/<release-id> and swap the
#      `current` symlink
#   3. point image.env at the new API image, pull, recreate the container
#   4. run database migrations (one-shot container)
#   5. health-check the API through its local port
#   6. on any failure: restore the previous symlink + previous image and re-check
# ============================================================
set -euo pipefail

ENV_NAME="${1:?usage: release.sh <staging|production> <release-id> <api-image> <web-tarball|->}"
RELEASE_ID="${2:?release id required}"
API_IMAGE="${3:?api image required}"
WEB_TARBALL="${4:---}"

APP_ROOT="/srv/aims/$ENV_NAME"
WEB_DIR="$APP_ROOT/web"
COMPOSE="$APP_ROOT/docker-compose.yml"
IMAGE_ENV="$APP_ROOT/image.env"
case "$ENV_NAME" in
  staging)    API_PORT=3001 ;;
  production) API_PORT=3002 ;;
  *) echo "unknown environment: $ENV_NAME"; exit 1 ;;
esac
HEALTH_URL="http://127.0.0.1:${API_PORT}/health"

say() { printf '\n\033[1;34m[%s] %s\033[0m\n' "$ENV_NAME" "$*"; }

# Compose resolves ${API_IMAGE} from --env-file; without it the compose file's
# :? guard aborts the deploy ("required variable API_IMAGE is missing a value").
dc() { docker compose --env-file "$IMAGE_ENV" -f "$COMPOSE" "$@"; }

# ── 1. remember what is live right now ───────────────────────────────────────
PREV_RELEASE=""
[[ -L "$WEB_DIR/current" ]] && PREV_RELEASE="$(readlink -f "$WEB_DIR/current")"
PREV_IMAGE=""
[[ -f "$IMAGE_ENV" ]] && PREV_IMAGE="$(sed -n 's/^API_IMAGE=//p' "$IMAGE_ENV" | head -1)"
say "current release: ${PREV_RELEASE:-none} · image: ${PREV_IMAGE:-none}"

rollback() {
  say "⚠ health check failed — rolling back"
  if [[ -n "$PREV_RELEASE" && -d "$PREV_RELEASE" ]]; then
    ln -sfn "$PREV_RELEASE" "$WEB_DIR/current"
    echo "  web → $PREV_RELEASE"
  fi
  if [[ -n "$PREV_IMAGE" ]]; then
    echo "API_IMAGE=$PREV_IMAGE" > "$IMAGE_ENV"
    dc up -d --remove-orphans || true
    for _ in $(seq 1 12); do
      if curl -fsS --max-time 5 "$HEALTH_URL" >/dev/null 2>&1; then
        say "✅ rolled back to ${PREV_IMAGE} — API healthy again"
        exit 1
      fi
      sleep 5
    done
    say "❌ rollback finished but the API is still unhealthy — check: docker compose --env-file $IMAGE_ENV -f $COMPOSE logs --tail 200 api"
  fi
  exit 1
}

# ── 2. web app: unpack + atomic symlink swap ────────────────────────────────
if [[ "$WEB_TARBALL" != "--" && -f "$WEB_TARBALL" ]]; then
  say "unpacking web build into releases/$RELEASE_ID"
  NEW_DIR="$WEB_DIR/releases/$RELEASE_ID"
  rm -rf "$NEW_DIR" && mkdir -p "$NEW_DIR"
  tar -xzf "$WEB_TARBALL" -C "$NEW_DIR"
  [[ -f "$NEW_DIR/index.html" ]] || { echo "web tarball has no index.html"; rollback; }
  ln -sfn "$NEW_DIR" "$WEB_DIR/current"
  # keep the last 5 releases on disk
  ls -1dt "$WEB_DIR"/releases/* 2>/dev/null | tail -n +6 | xargs -r rm -rf
  echo "  web → $NEW_DIR"
fi

# ── 3. API container (skipped when the caller only ships the web build) ─────
if [[ "$API_IMAGE" != "-" ]]; then
  say "deploying API image $API_IMAGE"
  echo "API_IMAGE=$API_IMAGE" > "$IMAGE_ENV"
  dc pull api
  dc up -d --remove-orphans api

  # ── 4. database migrations (one-shot, same image + env) ───────────────────
  say "running migrations"
  if ! dc run --rm --no-deps api node dist/db/migrate.js; then
    say "❌ migration failed"
    rollback
  fi
else
  say "keeping the currently deployed API image (web-only release)"

  # A web-only release must not fail because the API has not been deployed yet
  # (the backend pipeline owns that). Verify the artifact we just swapped in and
  # report the API state for information.
  if [[ -s "$WEB_DIR/current/index.html" && -d "$WEB_DIR/current/assets" ]]; then
    say "✅ web artifact verified — $(find -L "$WEB_DIR/current" -type f | wc -l) files in $WEB_DIR/current"
    if curl -fsS --max-time 5 "$HEALTH_URL" >/dev/null 2>&1; then
      say "✅ API health OK at $HEALTH_URL"
    else
      say "⚠ no API answering at $HEALTH_URL yet — run the aims-backend pipeline to bring the API up"
    fi
    say "release $RELEASE_ID is live"
    exit 0
  fi
  say "❌ web artifact incomplete at $WEB_DIR/current"
  rollback
fi

# ── 5. health gate (API releases) ───────────────────────────────────────────
say "waiting for $HEALTH_URL"
for i in $(seq 1 20); do
  if curl -fsS --max-time 5 "$HEALTH_URL" >/dev/null 2>&1; then
    say "✅ healthy after $((i * 5))s"
    curl -fsS --max-time 5 "$HEALTH_URL" | head -c 400 || true
    echo
    say "release $RELEASE_ID is live"
    exit 0
  fi
  sleep 5
done

say "❌ API did not become healthy in 100s"
dc logs --tail 80 api || true
rollback
