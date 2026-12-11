# Character parts: the interface contract (format version 1)

Status: the single contract that task T2 (part SDK, build and pack) and task T3 (assembler, painter) both
implement, and that T1's validator reads. Source of truth for words: docs/specs/2026-12-10-character-customization.md
sections 4 to 6. Where this file is more exact than the spec it wins, and section 10 lists every place it differs.

Code contracts in this repo that match this file:

- `src/lib/characters/types.ts`: constants, `Look`, `SlimPart`, `SlimIndex`.
- `src/lib/characters/atlas.ts`: the atlas layout (section 4).
- `src/lib/characters/body.ts`: the body maths (section 6).
- `characters/schema/character-1.schema.json`: the look file (readable contract).

## 1. Vocabulary

| Word | Meaning |
|---|---|
| look | one character file (`characters/<set>/<slug>.json`) or one D1 row |
| part | one wearable thing, built from `parts/<category>/<id>.py` into one glb (plus an optional standing glb) |
| slot | where a part is worn (`hair`, `top`, `ear-l`, ...), 22 of them, one item each |
| channel | a recolourable colour of a part (`main`, `accent`, `sole`, `frame`) |
| rig node | one of the five named nodes `torso`, `head`, `arm-l`, `arm-r`, `legs` |
| reference body | the 1.75 m, average build person every part is authored on |
| pose | `seated`, `stand`, `mug`, `point` |

Part ids are unique across the whole library (not only inside a category). The build refuses a duplicate.

## 2. Units, frames, pivots

- Authoring runs in Blender through `scripts/characters/lib/` (extracted from export.py by T2), in the same
  centimetre person frame `person()` uses today (origin on the cushion under the hips when seated, on the floor
  between the feet when standing; the person faces room +y, which is -Y in Blender).
- The exported glb is metres, glTF Y up, exactly what export.py writes today. Nothing about unit or axis handling
  changes; T2 reuses the existing export path.
- Rig nodes keep today's pivots: `head` at the neck (`h0`), `arm-l` and `arm-r` at the shoulders, `torso` and
  `legs` at the root. The person root node is named `person-<slug>`.
- Parts are authored on the reference body. The assembler scales rig nodes to the character's body (section 6),
  so a part never contains body-size maths.

## 3. Part glb

One glb per part: `public/room3d/habbo/parts/<category>/<id>.glb` (seated and shared nodes) and, when the part has
standing geometry, `<id>.stand.glb`. Both are meshopt compressed by `scripts/room3d/compress-glb.mjs` (extended to the
parts folder by T2). The room view never downloads `.stand.glb`.

### 3.1 Node names

The scene root of a part glb holds only rig-node containers. A container carries geometry in that rig node's local
frame. Names (a `@` selects a pose, `#` selects an option variant, `:tag` names a sub-mesh for hiding rules):

```
torso                       shared
head                        shared
head#length=short           option variant of head (see 3.3)
arm-l@desk   arm-r@desk     seated poses              (in <id>.glb)
legs@seated                 seated legs               (in <id>.glb)
arm-l@hang   arm-r@hang     standing arms             (in <id>.stand.glb)
legs@stand                  standing legs             (in <id>.stand.glb)
arm-r@mug    arm-r@point    mug and point right arm   (in <id>.stand.glb)
arm-l@mug                   mug pose left arm, only for short-sleeve parts (in <id>.stand.glb)
head:hair-crown             a sub-mesh tag inside head (see 3.4)
```

Rules the checker enforces:

- A container name is `<rig>[@pose][#opt=value[,opt=value]]`. `<rig>` is one of the five. A pose suffix is only valid
  for the nodes listed above; `torso` and `head` never have one.
- A rig node with no `@pose` variant is used for every pose. A pose variant wins over the plain node for its pose.
- Mug and point poses reuse standing `legs@stand`, `torso`, `head` and `arm-l@hang`; only `arm-r` is swapped. The
  legacy short-sleeve mug pose also rebuilds the left arm as the swept `short_arm` tube, so a part (and a tattoo) may
  ship `arm-l@mug` too; without one the left arm stays `arm-l@hang`. The mug item itself is not a part: the
  assembler adds it to the right hand when the pose is `mug`.
- Inside a container, every mesh is one primitive set per material. Sub-meshes that a hiding rule may remove are
  separate child meshes named `tag:<name>` (for example `tag:hair-crown`); everything else may be merged.

### 3.2 Materials

Every mesh uses one of three material kinds, named exactly:

- `ch:<channel>`: recolourable. A channel may derive a tone: `ch:main:d1` (one dark step), `ch:main:l1` (one light
  step). The offsets are the habbo theme's HSL lightness steps (`TONE_LIGHTEN` 0.12, `TONE_DARKEN` 0.18 in
  `src/lib/characters/palettes.ts`, equal to `HABBO_LIGHTEN` and `HABBO_DARKEN`; a test pins that).
  `ch:<channel>:s1` is the shadow tone: the channel colour mixed `SHADOW_MIX` (0.12) of the way into `#2e211c`
  (`shadowTone()`). On a skin channel it is a light shadow in the skin's own hue (stubble); `d1` would turn skin orange.
  `ch:<channel>:v1` and `:v2` are the veil tones (W3): the wearer's skin mixed `VEIL_MIX` (0.4 and 0.62) of the way
  toward the item's own `main` colour (hair or beard colour), `veilTone()` in `palettes.ts`. Put them on a skin-family
  channel (usually `shade`) to paint a shaved side, a scalp shadow or stubble that follows both the skin and the chosen
  hair or beard colour. The colour comes from the `main` channel of the same item, so `main` must exist.
- `fx:<name>`: fixed colour stored in the glb (black soles, glint white). Never recoloured.
- `atlas`: samples the painted per-character atlas. UVs point into the named cells of section 4.

At assembly time a `ch:` material becomes a flat-colour material named by the channel's family, so the pixel pass
keeps working unchanged:

| family | material name | pixel-pass effect |
|---|---|---|
| `hair` | `hair-<hex>` | two-tone strands, `aHair` flag |
| `skin` | `habbo-skin-<hex>` | skin tone and outline rules |
| `frame` | `detail-glasses-<hex>` | wins its art pixel over neighbours |
| `cloth` | `cloth-<slot>-<hex>` | plain flat colour |

`<hex>` is lowercase without `#` (`materialName()` in `palettes.ts`). Facial hair is family `hair` unless the legacy
migration needs otherwise (spec 5.1).

### 3.3 Option variants

A part declares `options{name: [values]}` in META. Every combination is baked as its own set of containers, named
with `#name=value` (`head#length=short`, `head#length=long`). At most 8 baked variants per part (the cross product);
the build refuses more. At runtime the assembler picks the container whose options match the worn item's `options`
(missing option = the first declared value). Length is never a runtime scale.

### 3.4 Hiding by tag

META `hides: [tag, ...]` lists tags removed from *other* worn items while this part is worn. A tag names a
`tag:<name>` sub-mesh. Special tags: `brows` hides the painted brows (glasses that cover them); the painter reads it.
META `tags: [...]` labels the part itself (`bun`, `tall-hat`) for `conflicts` and for search.

## 4. Atlas layout

One atlas per assembled character: 128 wide by 384 tall, RGBA 8 bits, nearest filtered, no mipmaps. Cells are
`[x0, y0, x1, y1]` texels with the origin at the **bottom-left** (glTF UV space, v up), the same convention as
`TEX_CELLS` in export.py. T2 writes this table to `scripts/characters/lib/atlas-layout.json` (Python reads it for
UVs, TS reads `ATLAS_LAYOUT` in `atlas.ts`); a test pins band 1 to the legacy `TEX_CELLS`.

```json
{
  "width": 128,
  "height": 384,
  "top": {
    "face": [0, 0, 32, 64],
    "sleeve": [32, 0, 64, 64],
    "side": [64, 0, 96, 64],
    "shoulder": [96, 0, 128, 64],
    "torso-front": [0, 64, 64, 128],
    "torso-back": [64, 64, 128, 128]
  },
  "outer": {
    "face": [0, 128, 32, 192],
    "sleeve": [32, 128, 64, 192],
    "side": [64, 128, 96, 192],
    "shoulder": [96, 128, 128, 192],
    "torso-front": [0, 192, 64, 256],
    "torso-back": [64, 192, 128, 256]
  },
  "extras": {
    "bottom-front": [0, 256, 32, 320],
    "bottom-back": [32, 256, 64, 320],
    "tattoo-l": [64, 256, 96, 320],
    "tattoo-r": [96, 256, 128, 320],
    "chest-print": [0, 320, 64, 384],
    "spare": [64, 320, 128, 384]
  }
}
```

- Band `top` is today's atlas. The painted face lives only in `top.face` (a part never paints the face).
- Band `outer` repeats the six cell shapes for the `outer` item. The `outer.face` cell is unused and reserved.
- `extras` hold painted bottom detail, tattoos, the chest print. `spare` is reserved; nothing may use it yet.
- A part that samples a cell uses the `atlas` material and UVs inside that cell, inset by half a texel.
- Painting is runtime TypeScript (`src/lib/characters/paint.ts`): face, patterns, tattoos, prints. Glasses, beards and
  piercings are modelled, never painted.

## 5. Part metadata and the indexes

A part file has `META` (a dict) and `build(ctx, **options)`. The build copies META into the indexes and fills the
derived fields. Fields (type, who fills):

| field | type | notes |
|---|---|---|
| `id`, `name`, `category` | strings | `category` is one of `CATEGORIES` in `types.ts`; `id` matches `ID_PATTERN`, unique library-wide |
| `tags` | string[] | free labels, lowercase |
| `author`, `licence`, `legacy` | string, SPDX id from `LICENCES` (CC0-1.0 only), bool | `legacy` marks parts wrapped from the old builders |
| `slot` | Slot[] | where the part may be placed. Default: `CATEGORY_DEFAULT_SLOTS[category]` (an earring fits `ear-l` and `ear-r`) |
| `occupies` | Slot[] | **extra** slots taken while worn, on top of the one it is placed in. A dress is placed in `bottom` and `occupies: ['top']`. Default none |
| `layer` | int | layering band, see spec 5.4 |
| `hides` | string[] | tags hidden on other items (3.4) |
| `conflicts` | string[] | part ids, or `tag:<name>` for every part carrying that tag. Symmetric: either side declaring it is enough |
| `channels` | `{name: {label, default, family, derive?}}` | `family` from `CHANNEL_FAMILIES`; `default` lowercase `#rrggbb` |
| `options` | `{name: [values]}` | section 3.3 |
| `patterns` | PatternId[] | cloth only; `plain` should be listed first |
| `seated` | `show` / `hide` / `floor` | bags: `floor` puts the item on the floor beside the chair |
| `deprecated` | bool | hidden in the editor, still renders; parts are never deleted |
| `tris`, `bytes`, `source_hash` | filled by the build | `tris` is `{seated, stand}` |

Two generated files, both under `parts/` and committed:

- `parts/index.json`: the full index (every field above, keyed by id).
- `parts/index.slim.json`: exactly a `SlimIndex` (`types.ts`): `{version: 1, baseTris: {seated, stand}, parts: {id:
  SlimPart}, aliases?}`. This is what the worker, the editor and `validateLook` read. `baseTris` is the triangle count
  of the body that is not in any part (head, neck, hands). `layer`, `bytes`, `source_hash`, `author`, `licence` are not
  in the slim index.
- `parts/aliases.json`: `{ "<old-id>": "<new-id>" }`, merged into `SlimIndex.aliases`. Renames only; ids are never
  reused.

`head` category parts (jaw shapes) and `tattoo` category parts are not wearable: `slots` is empty. A look selects the
head through `body.head` and tattoos through `tattoos[]`.

## 6. Body frame and `reference-body.json`

`src/lib/characters/body.ts` is the TypeScript port of the proportion maths in `person()`. It exposes `bodyFrame(body,
seated)`, all lengths in centimetres in the person frame. Presets:

| input | what it sets |
|---|---|
| `height` (m) | `s = height / 1.75`, head scale `shh = s^0.35 * 1.24`, `T = 130 s`, `sw = s^0.5` |
| `build` | `average` = defaults; `slim` = (`wide` 0.96, `arm_w` 0.96); `broad` = (`arm_w` 1.12, `hand_scale` 1.06); `curvy` = (`wide` 0.98, `deep` 1.10, `arm_w` 0.95, `arm_out` 1.55, `hand_scale` 0.90, `leg_slim` 0.5, `seat_th` 35) |
| `legs` | share of the run below the hip: `short` 0.52, `average` 0.56 (legacy), `long` 0.60 |
| `head` | lower head-corner rounding `jaw`: `standard` 8 (legacy), `soft` 11.5 (Chiara), `square` 4 |
| forearm height | `armZ(height)`: 76.5 at 1.75 m and taller, 75.8 at 1.50 m and shorter, linear between |

`average`, `slim`, `broad`, `curvy` with `legs: average` and `head: standard` or `soft` reproduce the 12 legacy people
exactly. `short`/`long` legs, `square` and the heights outside the legacy set are new behaviour.

`scripts/characters/lib/reference-body.json` (written by T2 from the Python side, read by a vitest test that is skipped
until the file exists):

```json
{
  "cases": [
    {
      "label": "1.75 average",
      "body": { "height": 1.75, "build": "average", "legs": "average", "head": "standard" },
      "frames": {
        "seated":   { "s": 1, "shh": 1.24, "hh": 49.6, "hw": 42.16, "hd": 38.44, "T": 130, "R": 79.4, "legl": 44.464,
                      "th": 34.936, "sw": 1, "tw": 31, "td": 18, "t0": 48, "t1": 82.936, "h0": 85.436, "h1": 135.036,
                      "aw": 7.5, "armX": 19.45, "shoulderZ": 82.436, "legW": 14, "handLen": 7, "armZ": 76.5, "jaw": 8 },
        "standing": { "...": "same keys" }
      }
    }
  ]
}
```

Key names equal the `BodyFrame` fields in `body.ts` (`legW` is half the width of one leg box, `armX` the pivot
distance from the centre line per side). The cases cover the 12 legacy people (height, build, legs, head) and a grid of
heights 1.40 to 2.10. A case holds any subset of the keys; the test compares the keys that are present, to 4 decimals.

`scripts/characters/lib/anchors.json` (T2, spec 5.5) is generated from the same reference body: named points in
centimetres in each rig node's local frame. Not defined further here.

## 7. Poses and files

| pose | glb | nodes used |
|---|---|---|
| `seated` | `<id>.glb` | `torso`, `head`, `arm-l@desk`, `arm-r@desk`, `legs@seated` |
| `stand` | `<id>.stand.glb` | `torso`, `head`, `arm-l@hang`, `arm-r@hang`, `legs@stand` |
| `mug` | `<id>.stand.glb` | as `stand` with `arm-r@mug` and, when the part has it, `arm-l@mug` |
| `point` | `<id>.stand.glb` | as `stand` with `arm-r@point` |

`torso` and `head` live in `<id>.glb` and are shared by the standing poses. A part with no standing geometry has no
`.stand.glb`; the assembler then uses the shared nodes only.

## 8. Roster files (built by `scripts/characters/build-library.mjs`, task C1)

- `characters/active-set.json`: `{ "set": "room310" }`.
- `public/room3d/habbo/characters.json`: a `CharactersFile` (`types.ts`): `{version: 1, set, characters: {slug: Look}}`
  with every default of the active set, `$schema` dropped, aliases kept. The roster (`roster.ts`) is derived from it:
  slug, `name` and `aliases` map a booking name to a slug.
- The roster pack: every part used by a default character in one meshopt glb, plus a manifest of part id to node
  names. Format is T2's; this file only requires that one request loads every default.

## 9. Budgets (hard checks, `check_parts.py`)

Per part, seated and standing counted separately: hair 700 tris, beard 450, top 700 (with arms), outer 600, bottom 300,
shoes 200, eyewear 300, hat 300, small accessory 120, bag 250. Part bytes after meshopt: median at most 8 KB, hair at
most 25 KB. Library at most 2.5 MB, roster pack at most 600 KB on the wire. Per look: 3600 tris, 4096 bytes, 24 worn
items; the shipped roster at most 2900 tris.

## 10. Where this file differs from the spec

1. **Slots versus `occupies`.** The spec's `occupies[]` ("slots this part fills, default the category slot") is split
   in two fields so earrings and necklaces can be placed in either of two slots without a one-piece looking like an
   earring: `slot` says where a part may be placed, `occupies` lists only the extra slots it takes. The slim index
   calls them `slots` and `occupies`.
2. **`conflicts` entries** use `tag:<name>` for tags, so a tag can never be mistaken for a part id.
3. **Build `curvy`** is added to `slim | average | broad` so Chiara's legacy body is expressible exactly.
4. **`lashes-long`** is added to the face extras (legacy `lash=2`); mouth style `full` stands for legacy
   `fuller_lips`; brow styles are `straight`, `thin`, `thick`, `none` (legacy default, `browthin`, `browthick`, glasses).
5. **Required fields.** Everything in `body` and the four face fields are required in a look file (friendlier for AI
   output and for diffs); `face.extras`, `aliases`, `tattoos`, `mug`, `screen` are optional.
6. **Atlas outer.face** is reserved and unused.
7. **Tri budget** in the validator is `baseTris + sum(part tris)` taken per pose, the larger of seated and standing.
