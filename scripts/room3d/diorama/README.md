# Diorama (3D) theme

The diorama is derived from the habbo glbs, so both themes always show the same
photo-matched room, props and people. Run in this order (Blender 5, each under
`flock scan/.blender.lock nice -n 19 blender -b --threads 2 --factory-startup --python <script>`):

1. `toy_room.py`   habbo room.glb -> diorama room.glb (bevel, toy palette, baked light and AO, plinth)
2. `toy_people.py` archive/legacy-people/people/*.glb (the baked habbo people, archived by T20) -> chibi people (modelled face, bigger head, soft shading, baked AO)
3. `toy_props.py`  habbo props/*.glb -> person props (same frames and manifest)

Then `python3 -I scripts/room3d/diorama/check.py`. `TOY_OUT=<dir>` redirects the output,
`TOY_ONLY=taha,lorenzo` limits the people, `TOY_QUICK=1` bakes the room with fewer rays.
`capture.mjs` takes screenshots through the dev pages (`room3d-debug.html`, `room3d-lineup.html`).
The exporters read the habbo glbs with Blender, which cannot open meshopt files: run
`node scripts/room3d/decompress-glb.mjs archive/legacy-people <plain-dir>` once and pass `TOY_SRC=<plain-dir>`.
After every export run `node scripts/room3d/compress-glb.mjs public/room3d/diorama` (colours stay float32).
`legacy/` holds the old standalone diorama exporter (kept for reference, no longer the source of the glbs).

Runtime: `toon.ts` (toon ramp, rim, lights) and `diorama-post.ts` (bloom, tilt-shift) load with a dynamic import
only for the diorama (`toon-registry.ts` is the seam); `quality.ts` (tiers, governor, device guess) is shared and tiny.
