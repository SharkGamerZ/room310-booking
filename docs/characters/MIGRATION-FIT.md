# Baked fit for migrated people (M4 learnings)

A migrated person whose body is far from the 1.75 m reference (Chiara: 1.50 m, `curvy`) cannot match the legacy
glb by scaling the reference geometry: `rigPlacements` scales each rig node, but the legacy `person()` code uses
absolute offsets (neck, shoulders, hem, shoe length) that do not scale. M4 measured it and used the escape hatch of
spec open point 8, in a generic form that M5 to M11 can reuse.

## The `fit` option

A part that must fit one real body ships two variants through its options:

    options={'fit': ['scaled', 'chiara']}

- `scaled` (first value, the default): built on the reference body, the assembler scales it like any part.
- `chiara`: built on her own body with `lib/fit.py`: `rebody(ctx, BODY, pose=None)` returns a copy of the part
  context whose frame (`tw`, `th`, `aw`, `t0`, `t1`, `h0`, matrices, `legacy_geo`) is that body's, in that pose.
  The part then calls the same lib builders as for the reference body.

The look picks the variant: `wear.top.options = {"fit": "chiara"}`.

The assembler cancels its own node scale for a `fit` other than `scaled` (`assembleCharacter`: geometry scaled by
`1 / placement.scale`), so the baked geometry reaches the scene at its baked size.

Edit `lib/fit.py`, never `sdk.py`: every part's `source_hash` covers the framework modules.

## The `stance` option

Her torso is 35.0 cm tall seated and 27.9 cm standing, but torso nodes are shared by every pose. A part that bakes
the torso therefore declares `options={'stance': ['seated', 'stand']}` too. The assembler sets `stance` from the
pose (`resolveOptions`: a look never chooses it), and the part builds the torso, and the pose-independent hips of
the trousers, once per stance. Arms and legs are built only in the pose they belong to.

## Other facts for the next migration

- `gltf_triangles` uses `quad_method='FIXED'`, the legacy exporter's triangulation. BEAUTY changes the shading of
  curved hair noticeably. This changed every part's source hash, so all parts were rebuilt.
- `check_parts.py` exempts parts declared `legacy=True` from the upper torso band, the hair byte cap and the part
  total cap: a faithful copy of a legacy mesh is bigger than a designed part.
- Use explicit channel colours for exact legacy colours: the SDK tone ramp is not the legacy ramp.
- Legacy palette group names are not allowed in parts: rename them to `ctx.fx(...)` groups (the grey glasses pad
  and glint) or to channels.
- `pack.mjs` includes the head part named by `body.head`.
- The mug pose has `arm-r@mug` and, since M12, `arm-l@mug`: the legacy short-sleeve mug pose rebuilds the left arm as
  the swept `short_arm` tube too (1.2 cm longer than the hanging box arm). `tee-crew-heather`, `tee-crew-print-marco`
  and `tee-scoop-fitted` ship it, `forearm-ink` ships the tattoo shell over it (`short_arm(..., grow=, tube_only=True,
  ink_cell=)`: the picture is wrapped on the exact tube, then the vertices are pushed out by `grow`).
- The mug itself is baked into `tee-scoop-fitted` (channel `mug`) until the assembler adds the mug item.
- A legacy earring is placed with the seated head height even when standing, so it hides inside the head. The
  migrated `earring/stud` uses the real ear height and shows one extra pixel.
- Hair at the hairline: it looked like coplanar cap fans tying in depth (5 to 24 art pixels per room panel) but was
  the missing `fixed_diagonal` (see M12 learnings below); with it every Chiara panel passes.

## M12 learnings (gate run over every person)

- Every wrapped legacy part calls `fixed_diagonal(ctx)` at the end of `build`, also the baked-fit ones: without it the
  non-planar quads (hair caps, bevelled boxes) get one normal per triangle instead of the quad's, and the pixel pass
  shows other facets. Chiara's hair, trousers, shoes, tee and soft head lacked it: the whole "hairline shading" waiver
  (12 room crops) was this, and her seated pack shrank by 19 KB gzip.
- The gate's camera frames the person's bounding box. A part that sticks out 0.01 to 0.1 cm more than the legacy mesh
  (glasses and ears built with absolute offsets, then scaled) moves the camera by a sub-pixel and flips whole edge
  columns in every panel of that person. Compare `Box3.setFromObject` of the assembled person with the legacy glb
  before chasing single pixels. Fixes: `fit` variants (`dark-saddle`: desensi, `tortoise-round`: taha), the head
  variant `standard#fit=desensi` (picked by the assembler from the look id) and `bald#fit=desensi`.
- Materials draw in creation order and the rig nodes in scene order; reordering either (lazy atlas material, legacy node
  order arm-l, arm-r, head, legs, torso, tagged meshes first) changed no panel, so the remaining depth-tie panels are not
  draw-order problems.
