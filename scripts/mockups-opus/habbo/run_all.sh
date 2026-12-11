#!/bin/sh
# Renders every pass one at a time, then composes the deliverables.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
export PASSROOT=${PASSROOT:-$HERE/passes}
for v in 0 1 2 3; do "$HERE/full_render.sh" room $v 640 400 1.5; done
"$HERE/full_render.sh" room 0 390 844 0
"$HERE/full_render.sh" people 0 480 360 1.5
python3 "$HERE/compose.py" "$PASSROOT"
