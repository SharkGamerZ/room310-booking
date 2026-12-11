#!/bin/sh
# One Blender render + post: ./full_render.sh <room|people> <view> <W> <H> <cmpx|0>
# Passes go to $PASSROOT/<mode>-<view>-<W>x<H> (default ./passes). Low priority, 2 threads.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
P=${PASSROOT:-$HERE/passes}/$1-$2-$3x$4
START=$(date +%s)
nice -n 19 blender -b --threads 2 --factory-startup -P "$HERE/full_scene.py" -- "$1" "$2" "$P" "$3" "$4" "$5" 2>&1 \
  | grep -E "Error|error|Traceback|cm per|parts|^  File|^    " || true
python3 "$HERE/full_post.py" "$P"
echo "render $1 view $2: $(( $(date +%s) - START )) s"
