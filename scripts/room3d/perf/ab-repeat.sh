#!/usr/bin/env bash
# Repeats: ab-repeat.sh <out-dir> <base-url> <new-url> <theme> <profile> <runs>
# Writes <out-dir>/data/{before,after}-<theme>-<profile>-<n>.json, alternating sides.
set -u
OUT="$1"; BASE_URL="$2"; NEW_URL="$3"; THEME="$4"; PROFILE="$5"; RUNS="$6"
mkdir -p "$OUT/data"
DIR="$(dirname "$0")"
for N in $(seq 1 "$RUNS"); do
  for SIDE in before after; do
    URL="$NEW_URL"; [ "$SIDE" = before ] && URL="$BASE_URL"
    ROOM_BASE="$URL" THEME=$THEME PROFILE=$PROFILE LABEL=$SIDE OUT_JSON="$OUT/data/$SIDE-$THEME-$PROFILE-$N.json" \
      node "$DIR/measure.mjs" > /dev/null 2>&1 || echo "FAILED $SIDE $N"
  done
done
echo done
