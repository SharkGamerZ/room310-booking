# Archived: the diorama room theme (removed 2026-12-11)

The chibi "diorama" look was one of two switchable 3D themes. The owner chose the Habbo pixel look as the only
one, so the diorama was taken out of the app. Nothing here is built, tested or served any more.

What is here, with the path it had in the repo:

| here | was |
|---|---|
| `public/room3d/diorama/` | `public/room3d/diorama/` (room.glb, 13 people, props) |
| `scripts/room3d-diorama/` | `scripts/room3d/diorama/` (Blender exporters, `check.py` gate, `capture.mjs`) |
| `scripts/mockups-opus-diorama/` | `scripts/mockups-opus/diorama/` |
| `src/toon.ts`, `toon.test.ts`, `toon-registry.ts` | `src/lib/room3d/` (soft toon materials and light rig) |
| `src/diorama-post.ts` | `src/lib/room3d/` (bloom, tilt-shift, MSAA post chain) |
| `src/quality.ts`, `quality.test.ts` | `src/lib/room3d/` (quality tiers and auto-degrade) |
| `src/lineup-dev.ts`, `room3d-lineup.html` | dev lineup page of the diorama people |

The `scripts/room3d/diorama/check.py` gate is gone from the gate list: the only room gate is
`python3 -I scripts/room3d/habbo/check.py`.

To bring it back, move the files to their old paths and restore the theme switch (`git log -- archive/room3d-diorama`
and the commit before this one show the last working code).
