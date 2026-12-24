# AIMS on Contabo — deployment runbook

One server, two isolated setups, Caddy in front, Docker for the API, the app
served as static files. Neon stays as the database with a **separate staging
branch** so testing never touches real data.

| Environment | Branch | Web | API | App dirs |
|---|---|---|---|---|
| **Staging** | `dev` | https://aims-staging.ardhi.org.ug | https://aims-api-staging.ardhi.org.ug | `/srv/aims/staging` · port 3001 |
| **Production** | `main-production` | https://aims.ardhi.org.ug | https://aims-api.ardhi.org.ug | `/srv/aims/production` · port 3002 |

---

## 1. One-time server setup

On a fresh Contabo Ubuntu box, as **root**:

```bash
apt-get update && apt-get install -y git
git clone https://github.com/Photizo77/AIMS.git /root/AIMS && cd /root/AIMS
git checkout dev
bash deploy/setup-server.sh
```

It creates the non-root `deploy` user (SSH-key only), the firewall (22/80/443
only), automatic security updates, Docker, Caddy, the release directories, and
the daily-notification systemd timer. Re-running is safe.

Then:

1. **Secrets on the server** (never in GitHub) — `chmod 600`, owned by `deploy`:
   - `/srv/aims/staging/api.env` ← from `deploy/env/api.staging.env.example`
   - `/srv/aims/production/api.env` ← from `deploy/env/api.production.env.example`
   Use the **staging branch** of the Neon project for staging, the **production
   branch** for production.
2. **Deploy key** — add `aims_ci_deploy_ci.pub` to `/home/deploy/.ssh/authorized_keys`.
3. **GHCR read login on the server** (the API image is private):

   ```bash
   sudo -u deploy docker login ghcr.io -u <github-user> --password-stdin <<< "<PAT with read:packages>"
   ```
4. **DNS for ardhi.org.ug** → the server IP, for `www`, `@`, `api`, `api-staging`,
   `staging`. Caddy obtains the certificates automatically once DNS resolves.

---

## 2. GitHub configuration

**Secrets** (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `DEPLOY_HOST` | Contabo IP address |
| `DEPLOY_USER` | `deploy` |
| `DEPLOY_SSH_KEY` | the whole of `~/.ssh/aims_ci_deploy_ci` (no passphrase; not `aims_ci_deploy`, which has one) |
| `DEPLOY_KNOWN_HOSTS` | `ssh-keyscan -H <host>` |

**Environments** (Settings → Environments): create `staging` and `production`.
On **production**, add yourself as a *required reviewer* — that is the approval
pause for production releases.

---

## 3. What each push does

```
push / PR ──► Verify: type-check · lint · build            (nothing deploys if this fails)

push to dev ──► staging, automatic
   app    → build with VITE_API_URL=https://aims-api-staging.ardhi.org.ug, tar, scp,
            unpack into /srv/aims/staging/web/releases/<sha>, swap `current`, health-check
   api    → build image, push to ghcr.io/<owner>/aims-backend:dev-<sha>, ssh,
            run migrations, start the new container, check /health, roll back on failure

push to main-production ──► production, same steps behind the approval gate
```

`deploy/release.sh` (run over SSH) does the atomic part: it remembers the
serving web release and API image, swaps in the new ones, runs migrations, waits
up to 100 s for `http://127.0.0.1:<port>/health`, and on failure restores the
previous symlink **and** previous image and re-checks. Only the last 5 web
releases are kept on disk.

---

## 4. Daily reminders (off Vercel)

Vercel ran `daily-notifications` at `30 7 * * 1-5` Africa/Kampala. On Contabo:

- `aims-backend/src/jobs/daily.ts` runs the same job (`runDailyNotifications`)
  with no Vercel dependency.
- `deploy/aims-daily.timer` runs it Mon–Fri 07:30 Africa/Kampala via
  `docker compose exec -T api node dist/jobs/daily.js`.
- `systemctl list-timers aims-daily.timer` shows the next run;
  `journalctl -u aims-daily.service -n 50` shows the last one.

---

## 5. Cutover from Vercel

1. Deploy staging from `dev` and test it end to end.
2. Deploy production from `main-production` (approve the run).
3. Point DNS at the Contabo box; **keep the Vercel project alive for a week** as
   a fallback — if anything is wrong, switch DNS back.
4. After a clean week: remove the Vercel project, and delete `api/*.js` from the
   app repo once the three Vercel functions are served by the API (below).

---

## 6. Still to move off Vercel (functions)

| Vercel function (app repo) | Backend equivalent today | Status |
|---|---|---|
| `api/enrich-grant.ts` — enrich a grant from a link | `POST /ai/grants/extract-call` | exists, but returns the *call* summary (summary / eligibility / deadline) — not the 40-field enrichment |
| `api/chat.js` — 4-provider AI proxy | `POST /ai/chat/start` + `/ai/chat/message` | exists, but is **role-gated to GRANT_WRITER** and starts a conversation; the app's proxy is a generic completion used by the AI engine and Grants Assistant |
| `api/email.js` — SMTP relay | `POST /mail` | exists, requires a signed-in user; the app posts notification mail without a bearer token today |

Until those three are called against `aims-api.ardhi.org.ug`, the app keeps posting to
its own `/api/*` path — which **does not exist on Contabo**. Options:
(a) port them to the API as generic routes (`/ai/complete`, `/mail/relay`) and
repoint the three call sites, or (b) keep a Vercel project purely to serve those
three endpoints during the transition. Recommended: (a), one route at a time,
with staging proving each one first.

---

## 7. Rollback cheat-sheet

```bash
# web: point back at the previous release directory
ln -sfn /srv/aims/production/web/releases/<previous-sha> /srv/aims/production/web/current

# api: pin the previous image tag and recreate the container
echo "API_IMAGE=ghcr.io/photizo77/aims-backend:main-production-<old-sha>" \
  | sudo tee /srv/aims/production/image.env
sudo -u deploy docker compose -f /srv/aims/production/docker-compose.yml up -d api
curl -fsS http://127.0.0.1:3002/health
```

Logs: `journalctl -u caddy -n 100` (edge), `docker compose -f /srv/aims/<env>/docker-compose.yml logs --tail 100 api` (API),
`/var/log/caddy/<env>-web.log` (requests).
