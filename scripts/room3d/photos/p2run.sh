#!/bin/sh
# Solve given ids, merge into pass2/poses.json, render scan (+room) at 0.4 scale and write pairs to the scratchpad dir $S.
# Usage: sh p2run.sh "<srcs>" id ...
cd "$(dirname "$0")/../../.."
O=design-shots/office-photos/2026-12-09/pass2; P=scripts/room3d/photos
SRCS=$1; shift
python3 -I $P/pose.py $O/landmarks.json "$@" > $O/solve-last.log
python3 -I - "$@" <<'PY'
import json, sys
O='design-shots/office-photos/2026-12-09/pass2/'
s=json.load(open(O+'landmarks.solved.json')); p=json.load(open(O+'poses.json'))
for i in sys.argv[1:]: p[i]=s[i]
json.dump(p,open(O+'poses.json','w'),indent=1)
PY
python3 -I $P/p2.py jobs "$@" --src $SRCS --scale 0.4 >/dev/null
nice -n 19 node $P/capture.mjs $O/jobs.json >/dev/null 2>&1
for i in "$@"; do for s in $(echo $SRCS | tr , ' '); do python3 -I $P/pair.py $i $s $S/g/pair-$i-$s.png 200; done; done
grep -E "^==|  (pt|ln) " $O/solve-last.log
