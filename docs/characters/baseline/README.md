# Character baseline (2026-12-10)

Renders and a structural dump of today's hand-built habbo people, taken before the character customization
migration. They are the reference of the pixel-diff gate (spec docs/specs/2026-12-10-character-customization.md,
section 7.3). Do not edit them by hand. They change only on an owner decision to move the reference, never as a
side effect of a migration task.

## What is here

- `seated/<key>/<panel>.png`: 13 seated people (`archive/legacy-people/people/*.glb`).
- `standing/<key>/<panel>.png`: 20 standing variants (`archive/legacy-people/standing/*.glb`, mug and point
  poses included, so keys like `andrea-mug` and `desensi-point` exist).
- 11 panels per glb, idle off, palette snap off, plain `#f2efe6` background, the app's real pixel pass:
  - `face-front`, `face-front-left`, `face-side-left`, `face-back`: head close-ups, 402 x 441, 3 px art pixel;
  - `body-front`, `body-side-left`, `body-back`: whole body, 342 x 600, 3 px art pixel;
  - `room-45`, `room-135`, `room-225`, `room-315`: the room crop at the app's 2 px art pixel and the 1280 x 800
    pixels per metre, with the runtime head scale; 138 x 180 seated, 172 x 264 standing (the day-mockup scale).
- `manifest.json`: SHA-256 of every PNG and of its source glb, panel class (`room` strict, `sheet` looser).
- `golden.json`: structural dump of every habbo glb (node names and transforms, triangle counts, world
  bounds, material names and colours, atlas PNG hashes, vertex data hash). It proves that a refactor of
  `scripts/room3d/habbo/export.py` changed nothing.
- `../migration-waivers.md`: panels that may miss the thresholds, with the owner's tick.
- `../../../archive/legacy-people/`: copies of the 33 legacy glbs.

## Commands

Render the baseline again (writes here, overwrites the PNGs and manifest):

    node scripts/characters/baseline.mjs

Prove the renders are still reproducible (renders into scratch and compares with `manifest.json`; the browser
and GPU stack must be the same as when the baseline was taken, here headless Thorium with SwiftShader):

    node scripts/characters/baseline.mjs --check

Golden dump and the refactor check:

    python3 -I scripts/characters/golden.py              # rewrite golden.json
    python3 -I scripts/characters/golden.py --compare    # must print OK after a refactor
    python3 -I scripts/characters/golden.py --compare --strict   # also gates the vertex data

Compare two folders with the same layout (the migration gate; `--all` = this folder against the freshly
rendered assembled characters in `out/characters/pixel-diff/new`):

    node scripts/characters/pixel-diff.mjs docs/characters/baseline <other-folder> --out <report-folder>
    node scripts/characters/pixel-diff.mjs --all

Thresholds: room panels diff ratio at most 0.8 % and largest cluster at most 12 px; sheet panels diff ratio at
most 2.5 % and silhouette IoU at least 0.985. The diff counts pixels with a channel difference above 16 of 255
inside the union bounding box of both silhouettes.

`baseline-page.ts` (with `baseline.html`) is the render page; it takes `?glb=<url>&variant=<seated|standing>&panel=<name>`
so the same panels can be rendered from an assembled character later.

## T0 close-out (2026-12-10)

- 33 glbs, 11 panels each: 363 PNGs in `manifest.json`, 231 sheet and 132 room panels. All 33 source glb hashes
  in the manifest match the current files in `public/room3d/habbo/`.
- `node scripts/characters/baseline.mjs --check` on headless Thorium with SwiftShader re-rendered all 363 panels:
  every SHA-256 matched the manifest.
- `node scripts/characters/pixel-diff.mjs docs/characters/baseline <fresh-render>` compared the committed baseline
  with that fresh render: 363 panels, 363 pass, worst diff ratio 0.00 %, worst cluster 0 px, lowest IoU 1.000.
- `python3 -I scripts/characters/golden.py --compare --strict`: OK, 39 glbs (vertex data included).
- A synthetic failure demo (two intentionally changed Matteo panels failing the gate with their diff strips) was
  checked once during the migration; it is not kept in the repository.
