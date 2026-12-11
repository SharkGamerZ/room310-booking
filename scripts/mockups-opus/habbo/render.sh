#!/bin/sh
# Renders one view: ./render.sh <0|2>  (passes go to $PASSDIR, default ./passes-<view>)
set -e
V=$1
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../.." && pwd)
P=${PASSDIR:-$HERE/passes}-$V
nice -n 19 blender -b --threads 2 --factory-startup -P "$HERE/scene.py" -- "$V" "$P" 2>&1 | grep -E "Error|error|Traceback|cm per|parts|^  File" || true
mkdir -p "$ROOT/design-shots/mockups-opus/habbo"
python3 "$HERE/post.py" "$P" "$ROOT/design-shots/mockups-opus/habbo/closeup-view$V.png"
