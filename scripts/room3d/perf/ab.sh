#!/usr/bin/env bash
# Interleaved A/B: ab.sh <out-dir> <base-url> <new-url>
# Runs the probe for both profiles against the baseline app and
# the new app, alternating so machine load drifts the same way for both.
# Both servers must read ONE database: start both `wrangler dev` with the same
# `--persist-to <dir>` and seed it once. Two separately seeded databases get
# different random demo bookings, so the rooms differ and the draw counts mean nothing.
set -u
OUT="$1"; BASE_URL="$2"; NEW_URL="$3"
mkdir -p "$OUT/data"
DIR="$(dirname "$0")"
for THEME in habbo; do
  for PROFILE in phone fast; do
    for SIDE in before after; do
      URL="$NEW_URL"; [ "$SIDE" = before ] && URL="$BASE_URL"
      ROOM_BASE="$URL" THEME=$THEME PROFILE=$PROFILE LABEL=$SIDE OUT_JSON="$OUT/data/$SIDE-$THEME-$PROFILE.json" \
        node "$DIR/measure.mjs" > /dev/null 2>&1 || echo "FAILED $SIDE $THEME $PROFILE"
    done
  done
done
echo done
