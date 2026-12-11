#!/usr/bin/env bash
# Usage: run-all.sh <label> <out-dir>   (wrangler dev must already serve dist on ROOM_BASE)
# Runs the probe for both themes on the phone and unthrottled profiles.
set -u
LABEL="$1"; OUT="$2"
export ROOM_BASE="${ROOM_BASE:-http://127.0.0.1:8844}"
mkdir -p "$OUT/data"
for THEME in habbo diorama; do
  for PROFILE in phone fast; do
    THEME=$THEME PROFILE=$PROFILE LABEL=$LABEL OUT_JSON="$OUT/data/$LABEL-$THEME-$PROFILE.json" \
      node "$(dirname "$0")/measure.mjs" > /dev/null 2>&1 || echo "FAILED $THEME $PROFILE"
  done
done
echo done
