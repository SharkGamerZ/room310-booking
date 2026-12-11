#!/usr/bin/env bash
# Prints the cache headers wrangler dev serves for the big static files and checks that a conditional request
# answers 304. Run inside one ds-sandbox shell (it starts its own server):
#   npx vite build && ds-sandbox build exec -- scripts/room3d/check-cache-headers.sh
set -u
PORT=8852
cd "$(dirname "$0")/../.."
LOG=".wrangler/fit-shots"
mkdir -p "$LOG"
npx wrangler dev --port "$PORT" > "$LOG/headers-wrangler.log" 2>&1 &
WPID=$!
for _ in $(seq 1 90); do
  curl -s -o /dev/null "http://127.0.0.1:$PORT/api/version" && break
  sleep 1
done
FILES=$(cd dist && find assets -name 'main-*.js' | head -1)
for path in "/$FILES" /room3d/habbo/room.glb /room3d/furniture.glb /room3d/habbo/characters.json /room3d/habbo/parts/pack.seated.bin /index.html /sw.js; do
  echo "== $path"
  curl -s -D - -o /dev/null "http://127.0.0.1:$PORT$path" | grep -i '^HTTP\|^cache-control\|^etag\|^content-encoding'
  etag=$(curl -s -D - -o /dev/null "http://127.0.0.1:$PORT$path" | tr -d '\r' | awk 'tolower($1)=="etag:" {print $2}')
  if [ -n "$etag" ]; then
    echo "conditional: $(curl -s -o /dev/null -w '%{http_code}' -H "If-None-Match: $etag" "http://127.0.0.1:$PORT$path")"
  fi
done
kill "$WPID"
