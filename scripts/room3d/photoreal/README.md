# Photoreal mockup (phase D)

Still renders of Room 310 in Blender Cycles (CPU, headless). Mockup only: nothing here ships in the app.

Run from the project root:

```
flock scan/.blender.lock nice -n 19 blender -b --threads 4 --factory-startup \
    --python scripts/room3d/photoreal/render.py -- \
    --out design-shots/overnight/D --views hero,photo-3,photo-4,photo-07,door-north --samples 128 \
    > render.log 2>&1
grep -c "Traceback\|SyntaxError" render.log   # must be 0
python3 -I scripts/room3d/photoreal/compare.py design-shots/overnight/D
```

- `render.py` imports `public/room3d/habbo/room.glb`, rebuilds every `habbo-r-*` material as a procedural PBR
  node tree (no textures on disk), softens the box geometry (vertex-group bevel, tree subdivision + displacement),
  lights it with a Nishita sky, a light portal in the window, a street facade outside, and emissive LED panels in
  the ceiling. Views: `photo-3`, `photo-4`, `photo-07` (poses solved from the owner's photos), `door-north`
  (hand-placed), `hero` / `hero-1..3` (orthographic, azimuth 45 + 90k, elevation 30, cut-away walls like the app).
- `compare.py` builds `compare.html` (photo next to render).
- `--scale 0.4 --samples 24` gives a quick test render in about 20 s.
- Seats are empty. The glb's desk items are all there; person-specific props are not.
