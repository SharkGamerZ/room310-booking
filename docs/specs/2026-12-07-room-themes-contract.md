# Room themes: asset contract (2026-12-07)

> 2026-12-11: the `diorama` theme was removed from the app and archived in `archive/room3d-diorama/`. Habbo is the
> only 3D look. The sections below that mention the diorama are history.

The 3D room view has two switchable themes: `habbo` (pixel art) and `diorama` (chibi 3D).
Art sources: the Opus mockups in `scripts/mockups-opus/habbo/full_scene.py` and
`scripts/mockups-opus/diorama/full.py`; target look in `design-shots/mockups-opus/{habbo,diorama}/full/`.

## Files per theme (`<t>` = habbo | diorama)
- `public/room3d/<t>/room.glb`: the whole room without people.
- `public/room3d/<t>/people/<key>.glb`: one seated person each.
  Keys: lorenzo, matteo, chiara, francesco, vladimiro, elia, marco, andrea, taha, desensi, saverio, guest.
- `public/room3d/<t>/manifest.json`: `{ "theme": "<t>", "people": { "<key>": { "heightM": 1.75 } }, "tris": { "room": n, "people": n } }`.
- Built by `scripts/room3d/<t>/export.py` (Blender 5.3 headless), checked by `scripts/room3d/<t>/check.py`.

## Frame
- Metres. Blender: X = room x (along the window wall), Y = -room y (towards the door), Z up. Export with
  glTF +Y up, so three.js x = room x, z = room y, y = up.
- Origin: inside corner of the window wall (north) and the left wall (west, the dark red wall).
  Room is 6.0 x 3.8 m. North wall z = 0, south (door) wall z = 3.8, west x = 0, east x = 6.0.
- No 42 cm caption offset (that belongs to the 2D map in layout.ts only).
- Check: view 0 must match `design-shots/room3d/task4/view-0*.png` (red wall back-left, window back-right).

## Node names in room.glb
- Walls with everything fixed to them: `wall-n`, `wall-e`, `wall-s`, `wall-w` (the app hides the two front walls per view).
- Floor `floor`. Desks `desk-A` .. `desk-E` (separate desks, never merged). Chairs `chair-1` .. `chair-10`.
- Monitors (ghosted by the app when they cover a head): `monitor-<seat>`, laptops `laptop-<seat>`.
  habbo since 2026-12-09: `monitor-1` .. `monitor-8` and `monitor-10`; seat 9 has no monitor and no
  room glb has static laptops (laptops follow people, see Person props).
- habbo (2026-12-09 survey): walls are the real 2.90 m; the app frames the room at 2.93 m.
  - `ceiling`: tile grid and LED panels. The app always hides it (camera looks from above).
  - `tree`: the Christmas tree in the passage. The app shows it only in December (`seasonal.ts`).
  - `coat-rack`: floor-stand rack with jackets; ghosted like a monitor when it covers a head.
  - `wall-s-recess`: door recess, glass door and corridor; child of `wall-s`, so it hides with it.
  - Free extra nodes: `plumjuice`, `printer`, `box`, `pedestals`, `drawers`, `pc-grecale`,
    `pc-maestrale`, `desk-kit` (static desk items: keyboards, lamps, books, strips).
- Anything else free.

## Person props (habbo, 2026-12-09)
- `public/room3d/habbo/props/<person>/<name>.glb`, listed in `props/manifest.json`:
  `{ "frames": {...}, "koi": { "material": "detail-koi", "cols": 4, "rows": 2, "fps": 4 },
  "people": { "<key>": [ { "file": "<person>/<name>.glb", "frame": "seat" | "room", "seats"?: [n] } ] },
  "tris": { "<person>/<name>": n } }`. Built by the same `export.py`, checked by `check.py`.
- Root node `prop-<person>-<name>`, under 1500 tris, flat `habbo-`/`detail-` materials.
- `frame: "seat"`: origin on the desk front edge in front of the seat, at desk top (0.75 m);
  +X = the sitter's right, -Z = into the desk (three.js). Anchors per seat in `person-props.ts`
  (seats 1-5 face south, so the app turns the prop by 180 deg; 6-10 face north).
- `frame: "room"`: already in the room frame; placed only when the person sits at one of `seats`
  (Marco's laptop on the empty nightstand: seat 3 only).
- Texture exception: Matteo's laptop screen uses the koi sprite sheet (`detail-koi`, 4 x 2 frames,
  NEAREST); the app steps `map.offset` at 4 fps in the idle tick (not with reduced motion).

## People glb
- Root node `person-<key>`, origin = point on the seat cushion under the hips, facing +Z in three.js
  (-Y in Blender). The app moves it to the chair and turns it toward the desk.
- Child nodes for procedural idle: `torso`, `head`, `arm-l`, `arm-r` (pivots at neck and shoulders).
- Real proportional height: standing height in the model = real / 1.75 x 1.30 m (the height comes from each person's roster record).
- `guest`: a neutral grey-blue person, 1.75 m, no face details beyond eyes.
- One embedded base-colour texture per person is allowed: a PNG of at most 256 x 256 px,
  NEAREST filtered (magFilter and minFilter), no mipmaps, clamped to the edge. It is the
  painted face decal (all people) and, for Matteo, the jacket print. Material name prefix
  `detail-`. No other textures, images or samplers.

## Theme specifics
- habbo: flat unlit base colours plus the one small embedded person texture described above; the
  app's pixel pass shades the flat materials, resolves the texture at art-pixel resolution and
  draws the outlines. The camera snaps to the art-pixel grid. Camera 30 deg elevation.
- diorama: lighting baked into vertex colours or a small texture atlas (max 1024 px), unlit in the app, camera 35 deg.
  Budget: room under 30k tris, people under 3k tris each.
