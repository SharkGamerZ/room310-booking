#!/usr/bin/env bash
# Fills (or clears) demo bookings through the admin API of a running dev server.
#
#   scripts/seed-demo.sh seed              fill the current week and every week up to 23 Dec
#   scripts/seed-demo.sh clear             delete only the rows the demo created
#   scripts/seed-demo.sh seed http://localhost:8788
#
# The demo never books, frees or creates De Sensi or Pontarelli: they are visitors, not members
# (people.visitor). `clear` removes every demo row, including any such rows from older seeds.
#
# Defaults to the local `wrangler dev` server (http://localhost:8787) and reads
# ADMIN_CODE from the environment, else from .dev.vars. It refuses a non-local
# URL unless ALLOW_REMOTE=1 is set, so a typo cannot touch the live site.
set -euo pipefail
cd "$(dirname "$0")/.."

action="${1:-seed}"
base="${2:-http://localhost:8787}"

case "$action" in
  seed|clear) ;;
  *) echo "usage: $0 seed|clear [base-url]" >&2; exit 2 ;;
esac

case "$base" in
  http://localhost:*|http://127.0.0.1:*|http://\[::1\]:*) ;;
  *)
    if [ "${ALLOW_REMOTE:-}" != "1" ]; then
      echo "refusing $base: only localhost is allowed (set ALLOW_REMOTE=1 to override)" >&2
      exit 2
    fi ;;
esac

code="${ADMIN_CODE:-}"
if [ -z "$code" ] && [ -f .dev.vars ]; then
  code="$(grep -E '^ADMIN_CODE=' .dev.vars | head -n1 | cut -d= -f2- | tr -d '"' || true)"
fi
if [ -z "$code" ]; then
  echo "ADMIN_CODE not set and not found in .dev.vars" >&2
  exit 2
fi

jar="$(mktemp)"
trap 'rm -f "$jar"' EXIT

curl -fsS -c "$jar" -H 'Content-Type: application/json' \
  -d "{\"code\":\"$code\"}" "$base/api/admin/login" >/dev/null
curl -fsS -b "$jar" -X POST -H 'Content-Type: application/json' -d '{}' \
  "$base/api/admin/demo/$action"
echo
