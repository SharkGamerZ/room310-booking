#!/usr/bin/env bash
# Usage: scripts/room3d/run-fit-shots.sh <probe script> [probe args...]
# Starts `wrangler dev` on a throw-away local database and runs one probe against it, in ONE shell (a ds-sandbox
# shell cannot reach another shell's ports, and it does not pass environment variables in, so use arguments):
#   npx vite build
#   ds-sandbox build exec -- scripts/room3d/run-fit-shots.sh scripts/room3d/capture-phone-fit.mjs design-shots/round-1211b/W10/after
#   ds-sandbox build exec -- scripts/room3d/run-fit-shots.sh scripts/room3d/measure-preload.mjs 5
# The probe finds the server in ROOM_BASE (set here, port 8851).
set -u
PROBE="${1:?probe script}"
shift
PORT=8851
cd "$(dirname "$0")/../.."
STATE=".wrangler/fit-shots-state"
LOG=".wrangler/fit-shots"
mkdir -p "$STATE" "$LOG"
npx wrangler d1 migrations apply room310 --local --persist-to "$STATE" > "$LOG/migrate.log" 2>&1
npx wrangler dev --port "$PORT" --persist-to "$STATE" > "$LOG/wrangler.log" 2>&1 &
WPID=$!
for _ in $(seq 1 90); do
  curl -s -o /dev/null "http://127.0.0.1:$PORT/api/version" && break
  sleep 1
done
ROOM_BASE="http://127.0.0.1:$PORT" node "$PROBE" "$@"
kill "$WPID"
