# Legacy baked people (archived by T20)

The per-person glbs the habbo room used before people were assembled from parts.

- `people/<key>.glb`: 13 seated people. `standing/<key>.glb` plus `-mug` and `desensi-point`: 20 standing variants.
- `manifest.json`: heights and triangle counts, written by `scripts/room3d/habbo/export.py`.

The app does not load any of this. It is kept because:

- `scripts/characters/baseline.mjs` and `scripts/room3d/habbo/sheet.ts` (`?key=`) render the legacy pictures of
  `docs/characters/baseline` from these files.
- `scripts/characters/golden.py` hashes them (`docs/characters/baseline/golden.json`, keys `people/...`, `standing/...`).
- `src/lib/characters/paint*.test.ts` compare the painted faces with the atlases embedded in them.
- `scripts/room3d/diorama/toy_people.py` builds the diorama's chibi people from them (the diorama theme itself
  runs on `public/room3d/diorama/people`, a separate copy).
- `python3 scripts/room3d/habbo/check.py --legacy` checks them.
