#!/usr/bin/env bash
# invite-users.sh — provision AIMS accounts and email each person their
# activation code.
#
#   AIMS_ADMIN_EMAIL=admin@aims.org AIMS_ADMIN_PASSWORD='...' \
#     bash deploy/invite-users.sh deploy/invite-grant-writers.tsv
#
# The list file holds one "Name<TAB>email" record per line. Every account is
# created through POST /api/admin/users, which:
#   · stores a random password nobody (the admin included) ever sees,
#   · emails a 6-digit activation code valid for 72 hours,
#   · after the code is confirmed, emails a 30-minute "set your password" link.
# So the person sets their own password; no credential is ever transmitted.
#
# Re-runnable: an address that already exists answers 409 and is reported as
# skipped, never re-created (and never re-invited).
#
# Env: AIMS_API (default https://aims.aims-co.org/api), ROLE (GRANT_WRITER),
#      DEPARTMENT (Grants), DRY_RUN=1 to print without calling the API.
set -uo pipefail

API="${AIMS_API:-https://aims.aims-co.org/api}"
LIST="${1:?usage: invite-users.sh <name-email.tsv>}"
ROLE="${ROLE:-GRANT_WRITER}"
DEPARTMENT="${DEPARTMENT:-Grants}"
ADMIN_EMAIL="${AIMS_ADMIN_EMAIL:?export AIMS_ADMIN_EMAIL=admin@aims.org}"
ADMIN_PASSWORD="${AIMS_ADMIN_PASSWORD:?export AIMS_ADMIN_PASSWORD=<admin password>}"
DRY_RUN="${DRY_RUN:-0}"

echo "── API $API · list $LIST · role $ROLE · department $DEPARTMENT"
if [ ! -f "$LIST" ]; then echo "❌ $LIST not found"; exit 1; fi

if [ "$DRY_RUN" = "1" ]; then
  while IFS=$'\t' read -r name email || [ -n "${email:-}" ]; do
    email=$(printf '%s' "${email:-}" | tr -d '\r')
    [ -z "$email" ] && continue
    printf '  would invite  %s <%s>\n' "$(printf '%s' "$name" | tr -d '\r')" "$email"
  done < "$LIST"
  exit 0
fi

login=$(curl -sS -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"${ADMIN_EMAIL}\",\"password\":\"${ADMIN_PASSWORD}\"}")
TOKEN=$(printf '%s' "$login" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
if [ -z "$TOKEN" ]; then
  echo "❌ could not sign in as ${ADMIN_EMAIL}. Response:"
  echo "$login"
  exit 1
fi
echo "✓ signed in as ${ADMIN_EMAIL}"

created=0; skipped=0; problems=0
while IFS=$'\t' read -r name email || [ -n "${email:-}" ]; do
  name=$(printf '%s' "${name:-}" | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
  email=$(printf '%s' "${email:-}" | tr -d '\r' \
    | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^\*//' \
    | tr '[:upper:]' '[:lower:]')
  [ -z "$email" ] && continue

  payload=$(printf '{"email":"%s","name":"%s","role":"%s","department":"%s","mfaMethod":"email"}' \
    "$email" "$name" "$ROLE" "$DEPARTMENT")

  response=$(curl -sS -w '\n%{http_code}' -X POST "$API/admin/users" \
    -H "Authorization: Bearer ${TOKEN}" -H 'Content-Type: application/json' -d "$payload")
  code=$(printf '%s' "$response" | tail -n1)
  body=$(printf '%s' "$response" | sed '$d')

  case "$code" in
    201)
      if printf '%s' "$body" | grep -q '"emailSent":true'; then
        printf '  ✓ %-26s %s — invite emailed\n' "$name" "$email"
        created=$((created + 1))
      else
        printf '  ⚠ %-26s %s — account created but the EMAIL was not sent\n' "$name" "$email"
        problems=$((problems + 1))
      fi
      ;;
    409)
      printf '  · %-26s %s — already exists, skipped\n' "$name" "$email"
      skipped=$((skipped + 1))
      ;;
    *)
      printf '  ✗ %-26s %s — HTTP %s %s\n' "$name" "$email" "$code" "$(printf '%s' "$body" | head -c 200)"
      problems=$((problems + 1))
      ;;
  esac
  sleep 2
done < "$LIST"

echo "── created ${created} · already existed ${skipped} · problems ${problems}"
[ "$problems" -eq 0 ]
