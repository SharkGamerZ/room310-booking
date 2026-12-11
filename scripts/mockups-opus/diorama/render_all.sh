#!/bin/sh
# Renders every deliverable, one Blender call at a time. Usage: render_all.sh [SAMPLES]
set -e
cd "$(dirname "$0")/../../.."
S=${1:-32}
OUT=design-shots/mockups-opus/diorama/full
RAW=$OUT/raw
mkdir -p "$RAW"
B="nice -n 19 blender -b --threads 2 -P scripts/mockups-opus/diorama/full.py --"
for m in view0 view1 view2 view3 phone zoomL zoomR front back; do
  $B $m $S $RAW/$m.png 2>&1 | grep -E "Error|TRIANGLES|RENDER SECONDS" | sed "s/^/$m: /"
done
P="python3 scripts/mockups-opus/diorama/post.py"
for v in 0 1 2 3; do $P bg $RAW/view$v.png $OUT/room-view$v.png; done
$P bg $RAW/phone.png $OUT/room-phone.png 390 844
$P bg $RAW/zoomL.png $OUT/zoom-left.png
$P bg $RAW/zoomR.png $OUT/zoom-right.png
$P people $RAW/front.png $RAW/back.png $OUT/people.png
$P compare $RAW/front.png $OUT/compare.png
