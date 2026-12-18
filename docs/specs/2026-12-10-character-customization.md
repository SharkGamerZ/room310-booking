# Character customization: design spec (2026-12-10)

> 2026-12-11: the diorama theme was removed (archive/room3d-diorama/); section 12 is history.

Status: draft for the owner. No implementation yet. Companion plan:
docs/plans/2026-12-10-character-customization.md.

Everything here applies to the habbo theme only. The diorama theme is covered in section 12.

## 1. Goal

Everyone can completely change their style: hairstyle and colour, beard and moustache style, length and colour,
many accessories (glasses, piercings, earrings, necklaces, bandanas, hats, bags, watches, lanyards) and many
clothes (t-shirts, shirts, polos, sweaters, hoodies, jackets, trousers, jeans, skirts, shorts, shoes), with
almost endless combinations, and a simple way for each person to "slop" (fast-make) their own character. The
repo becomes public so people can open pull requests.

Decided by the owner (not reopened here):

1. A look lives in two places: a per-person character file in the repo (the default, changed by pull request) and
   an in-app editor ("Edit my character") whose result is saved in D1 and overrides the repo default.
2. Each person edits only their own character. The admin can edit anyone and reset to the repo default.
3. Today's 12 hand-built people plus the guest are rebuilt from the new parts and match today's look almost
   pixel-perfect at room size and sheet size, proven by a pixel-diff gate.
4. Contributor path: one plain character file per person, a guide with a ready AI prompt, one command that renders
   your sheet locally before a PR. A new part is one small file plus preview plus checklist.
5. Habbo theme only. The diorama keeps its baked default people.
6. Launch variety: 25+ hairstyles, 12+ beard and moustache styles with length options, 40+ clothing items, 30+
   accessories, free colour for hair, beard, skin, eyes and every clothing piece. Prints and logos come later.
7. The public repo reflects exactly the deployed code. Real names in the public repo are an open owner decision.

## 2. What exists today (facts the design builds on)

- scripts/room3d/habbo/export.py (6352 lines, runs in Blender with `-P`) builds every person as its own glb from
  hand-written functions: `person()` (body, arms, legs, head, face decal), one `hair_*`, `beard_*`, `torso_*`
  function per person, `glasses_wire_mesh()` (parametric modelled glasses), a `LOOKS` dict and `look_for()`.
- A person glb has root `person-<key>` and children `torso`, `head`, `arm-l`, `arm-r`, `legs`, plus an optional
  `glasses` mesh parented to `head`. Pivots: head at the neck, arms at the shoulders, torso and legs at the root.
  Seated origin is the point on the cushion under the hips; standing origin is on the floor between the feet.
- Variants: `people/<key>.glb` (seated), `standing/<key>.glb`, `standing/<key>-mug.glb` (6 people),
  `standing/desensi-point.glb`. 13 seated + 20 standing files, 30 to 83 KB each, meshopt compressed by
  scripts/room3d/compress-glb.mjs. Standing max is 2682 tris (Lorenzo); the gate is 2900.
- Materials are flat base colours. Names carry meaning for the pixel pass (src/lib/room3d/materials.ts): `hair-*`
  gets the two-tone strand treatment and the `aHair` flag, `habbo-skin*` gets the skin tone and outline rules,
  `detail-*` (the painted atlas, glasses frames) wins its art pixel over neighbours.
- Each person has one 128 x 128 nearest-filtered atlas with named cells (`TEX_CELLS`): the painted face decal
  (8 x 16 art-pixel grid from `face_grid()`), and for some people painted cloth: Matteo's jacket chevron, Lorenzo's
  shirt, Andrea's hoodie print, Marco's tee, Elia's shirt, De Sensi's plaid, Lorenzo's forearm tattoo.
- Runtime (src/lib/room3d/avatar.ts): loads `people/<key>.glb`, `applyThemeMaterials`, `batchStaticMeshes`
  (src/lib/room3d/batch.ts) per rig node, clones per seat, scales the `head` node by theme `headScale` (habbo 1.3),
  runs idle on `torso` (breathing scale.y), `head` (yaw), `arm-l`, `arm-r` (typing jitter) through idle-schedule.ts.
  `avatarKey(name, isGuest)` maps a name to one of 13 hard-coded keys (no aliases: the name is the key).
- Other consumers keyed by the 13 keys: day-mockup.ts (standing people, mug and point poses via `poseFile`),
  person-props.ts (desk items per person, manifest keyed by person), screens.ts (`SCREEN_BY_PERSON`),
  people-colors.ts (UI colour), the dev sheets (sheet.ts, lineup.ts), scripts/room3d/habbo/check.py.
- The habbo pixel pass runs with `snapPalette: false`, so free colours are safe: the palette snap that would
  destroy arbitrary colours is off. Pixel pass draws every person twice per frame (colour and normal pass).
- Perf baseline (design-shots/overnight/A4/perf.md): 673 draw calls and 1955 GL calls per frame in the habbo room,
  batching is what keeps phones alive. check-bundle.mjs: the three.js chunk is 177.9 of 180 KB gzip, so new code
  must not grow that chunk.
- Worker (worker/index.ts, Hono + D1): people table has `id`, `name`, `name_key`; device token cookie identifies a
  person; admin cookie (`isAdmin`) identifies the admin. No accounts. Migrations 0001 to 0003.

## 3. Design overview

One sentence: a character is a small JSON file that picks parts and colours; the browser assembles it from a
library of small pre-built glb parts on a shared rig, using the same flat-colour materials, atlas painting and
batching that the hand-built people use today.

15 pieces:

1. Character file: JSON, one per person, `characters/<set>/<slug>.json`, JSON Schema, version 1.
2. Slots: a flat map slot to item (`hair`, `beard`, `top`, `outer`, `bottom`, `shoes`, `eyewear`, ...). One item
   per slot, so conflicts cannot be written.
3. Part library: one Python file per part under `parts/<category>/<id>.py`, built in Blender (bpy) to one small glb
   per part plus a generated index.
4. Rig: the existing five nodes (`torso`, `head`, `arm-l`, `arm-r`, `legs`) with today's pivots, so idle, batching,
   head scale and every consumer keep working unchanged. Sockets are authoring anchors, not runtime nodes.
5. Colour: parts declare colour channels; the character gives a hex per channel; materials are created at
   assembly. Light and dark tone variants derive from the channel colour.
6. Painting: the face and any cloth pattern, print or tattoo are painted at runtime into one small per-person atlas
   (the existing approach, ported from Python to TypeScript).
7. Body: height, build and a few shape options are runtime scales and pivots computed by a TS port of `person()`
   proportions; skin, eyes, jaw and head shape are options.
8. Assembler: lazy-loaded TS module that turns a character into the same node tree `avatar.ts` loads today.
9. Roster pack: a build step packs every part used by the repo default characters into one meshopt glb so the
   room needs 2 requests, not 13.
10. Worker: table `character_looks`, strict validation shared with the client, `GET /api/looks`, per-person save,
    admin edit and reset.
11. Editor: a phone-first sheet from the account menu, live 3D preview, categories, search, palettes, randomize,
    undo, reset, save, "copy as repo file".
12. Contributor kit: `npm run character -- <slug>` validates and renders your sheet; AI prompt; part checklist; CI.
13. Migration: the 12 people plus guest are re-expressed as character files plus parts wrapped from today's builder
    functions, gated by a pixel diff against baseline sheets of today's glbs.
14. Public-repo discipline: deploy only from a clean main commit, `/api/version` with the git SHA, a footer stamp,
    a verify script, and a never-commit list.
15. Diorama: shows baked repo-default people only.

## 4. Character file format

### 4.1 Rules

- JSON (not YAML: no indentation traps for humans and AIs, native in worker and browser). 2-space indent, keys in
  schema order. `characters/schema/character-1.schema.json` is the JSON Schema; every file starts with
  `"$schema": "../schema/character-1.schema.json"` so editors autocomplete and underline mistakes.
- `version` is an integer. This spec defines 1. The worker accepts every version from `MIN_SUPPORTED` to
  current; `migrateLook()` in src/lib/characters/migrate.ts upgrades older ones in memory.
- Strict: unknown keys are errors. Colours are lowercase `#rrggbb`. Ids match `^[a-z0-9][a-z0-9-]{0,40}$`.
- Hard caps (same in CI, editor and worker): 4096 bytes canonical JSON, at most 24 worn items, tri budget 3600 from
  the part index (the repo default roster must stay at or below 2900).
- Two validators, one source of truth. The JSON Schema is the readable contract. `validateLook()`
  (src/lib/characters/validate.ts, no three.js, no dependencies) does the structural checks by hand plus the
  semantic checks the schema cannot express (ids exist in the slim part index, colour channels exist, options in
  range, `occupies` collisions, tri budget). A vitest suite cross-checks both on a fixture corpus using `ajv` as a
  devDependency only, so the worker never ships ajv.
- Parts are never deleted, only `deprecated: true` (hidden in the editor, still renders), and renames go in
  `parts/aliases.json`. A look that names an unknown or removed part renders without that item and logs a warning;
  the room must never fail because of a look.

### 4.2 Fields

```
$schema        string, path to the schema (repo files only, dropped when saved to D1)
version        1
id             slug, equals the file name; the roster key
name           display name shown on the name chip and in the roster
aliases        other names that map to this character (Franci for francesco)
github         optional handle of the person (CODEOWNERS and PR author check)
body           height (m, 1.40 to 2.10), build (slim | average | broad), legs (short | average | long),
               head (standard | soft | square), skin (#hex)
face           eyes {style, color}, brows {style, color}, mouth {style, color}, nose (none | small | wide),
               extras (list: blush, freckles, lashes, beauty-mark)
wear           map slot -> item (below)
tattoos        list of {id, side?, color}   (painted into the atlas, see 7.4)
mug            {color}, used when the pose holds a mug
screen         optional ScreenKind for the monitor content (code, terminal, slides, paper, plot, browser)
```

An item is `{ "id": "<part id>", "colors": { "<channel>": "#hex" }, "options": { "<name>": "<value>" },
"pattern": { "id": "<pattern id>", "colors": { "a": "#hex", "b": "#hex" } } }`. Only `id` is required; missing
channels use the part's declared defaults. `options` are discrete values the part declares (beard length: short,
medium, long; earring side: left, right, both). `pattern` is allowed only on parts that list patterns.

Slots (one item each): `hair`, `beard`, `moustache`, `hat`, `headband`, `eyewear`, `ear-l`, `ear-r`, `nose`,
`brow-piercing`, `lip-piercing`, `neck-a` (scarf, tie, bow tie), `neck-b` (necklace, chain, pendant, lanyard),
`top`, `outer`, `bottom`, `shoes`, `wrist-l`, `wrist-r`, `back`, `waist`, `chest` (pin, badge).
A part may `occupy` more than one slot (a dress occupies `top` and `bottom`); two items may not occupy the same
slot. `top`, `bottom` are required (directly or through a one-piece). `shoes` empty means bare feet.

### 4.3 Example (Matteo, values illustrative; the migration fills the exact ones from export.py)

```json
{
  "$schema": "../schema/character-1.schema.json",
  "version": 1,
  "id": "matteo",
  "name": "Matteo",
  "aliases": [],
  "body": { "height": 1.75, "build": "average", "legs": "average", "head": "standard", "skin": "#e8b592" },
  "face": {
    "eyes": { "style": "round", "color": "#3b2a20" },
    "brows": { "style": "straight", "color": "#2e201a" },
    "mouth": { "style": "smile", "color": "#9a4b3c" },
    "nose": "small",
    "extras": []
  },
  "wear": {
    "hair": { "id": "curly-mop", "colors": { "main": "#4d3427" } },
    "top": { "id": "tee-crew", "colors": { "main": "#dedfd8" } },
    "outer": { "id": "track-jacket", "colors": { "main": "#dedfd8", "accent": "#7a9395" } },
    "bottom": { "id": "jeans-straight", "colors": { "main": "#3a5a45" } },
    "shoes": { "id": "sneakers-low", "colors": { "main": "#e3e3db", "sole": "#b0b1a9" } }
  },
  "tattoos": [],
  "mug": { "color": "#d9b13b" },
  "screen": "slides"
}
```

Unknown people (a name with no file) get the guest look until they save one in the editor. Guest bookings always
use `characters/<set>/guest.json`.

### 4.4 Sets and the roster (real names later swappable)

`characters/active-set.json` names the set the build ships (`{"set": "room310"}`). Sets are folders:
`characters/room310/*.json` (today's 12 plus guest) and later `characters/demo/*.json` (fictional people). A build
step (`scripts/characters/build-library.mjs`) validates the active set and writes
`public/room3d/habbo/characters.json` (all defaults, with their aliases, about 1.5 KB each) and the roster pack.
Switching to demo people is a one-line change in `active-set.json` plus a rebuild; no code reads a name. The
name-to-slug function (lowercase, accents and punctuation removed, then aliases) moves out of avatar.ts into
src/lib/characters/roster.ts and reads the roster file instead of the hard-coded `AVATAR_KEYS`.

## 5. Parts library and runtime assembly

### 5.1 Part glb contract

One glb per part, built from `parts/<category>/<id>.py`. Output `public/room3d/habbo/parts/<category>/<id>.glb`
(seated and shared nodes) and, when the part has standing geometry, `<id>.stand.glb`. Both meshopt compressed by
compress-glb.mjs (extended to the parts folder).

Node names inside a part glb:

- Rig-node containers: `torso`, `head`, `arm-l`, `arm-r`, `legs`. Geometry is in that rig node's local frame
  with today's pivots, in metres, glTF Y up, same as today, so an assembled person is geometrically identical
  to a hand-built one.
- Pose variants: `arm-l@desk`, `arm-r@desk`, `legs@seated` (seated); `arm-l@hang`, `arm-r@hang`, `legs@stand`
  (standing); `arm-r@mug`, `arm-r@point`. `torso` and `head` have no pose variants. Seated variants live in
  `<id>.glb`, standing, mug and point variants in `<id>.stand.glb`, so the room view never downloads standing
  geometry.
- Option variants: a node name may carry options, `head:hair#length=short`. The part declares the option values in
  its metadata, at most 8 baked variants per part (cross product). Runtime picks the matching node; length is
  never a runtime scale (it distorts bevels).
- Named sub-meshes for hiding rules: a node may carry `tag:<name>` in its name suffix (`hair-crown`,
  `hair-fringe`, `beard-chin`). See 5.4.
- Material slots: every mesh uses a material named `ch:<channel>` (recolourable) or `fx:<name>` (fixed colour,
  value stored in the glb, e.g. black soles, glint white). A channel can derive a tone:
  `ch:main:d1` (one dark step), `ch:main:l1` (one light step), using the HSL offsets already in theme.ts
  (`HABBO_LIGHTEN`, `HABBO_DARKEN`). This replaces the dozens of hand-picked `-d` colours in export.py.
- Atlas use: meshes that sample painted cells use the material `atlas` and carry UVs into the named cells of the
  shared atlas layout (5.3).

Part metadata (a `META` dict at the top of the part file, copied into `parts/index.json`):

```
id, name, category, tags[], author, licence (SPDX: CC0-1.0 only), legacy (bool)
occupies[]        slots this part fills (default: the category slot)
attach            rig nodes it adds geometry to (derived from the glb, recorded in the index)
layer             integer layering band, see 5.4
hides[]           tags hidden on other items while worn (hair-crown for a cap)
conflicts[]       part ids or tags that cannot be worn together (editor warns, schema rejects)
channels{}        name -> {label, default, family: hair | skin | cloth | frame, derive?}
options{}         name -> [values]
patterns[]        allowed pattern ids (cloth only)
seated            show | hide | floor (bags: floor puts the item on the floor beside the chair)
deprecated        bool
tris{seated,stand}, bytes   filled by the build
source_hash       sha256 of the .py (and shared lib files it imports), filled by the build
```

`family` is what keeps the pixel pass identical: channel family `hair` gets material name `hair-<hex>`, `skin` gets
`habbo-skin-<hex>`, `frame` gets `detail-glasses-<hex>`, `cloth` gets `cloth-<slot>-<hex>`. Facial hair is `hair`
family by default; where legacy classified a beard group as cloth (`b-vla` style groups not under `h-`), the
migration sets the family to match so the diff gate stays green.

### 5.2 Assembly

`assembleCharacter(look, pose, library)` in src/lib/characters/assemble.ts (lazy chunk, imports three but adds no
new three symbols, see 5.7). Steps:

1. Resolve the look against the roster and the slim index; drop unknown items.
2. Compute the body frame from `body` (`bodyFrame()` in src/lib/characters/body.ts, a TS port of the proportion
   maths in `person()`: `s = H/1.75`, head `shh = s^0.35 * 1.24`, torso `T = 130s`, `sw = s^0.5`, thigh length with
   the seated minimum, arm width, arm pivot x, shoulder z). A unit test compares it to
   `scripts/characters/lib/reference-body.json` generated from the Python side for all 12 heights and shapes.
3. Fetch the needed part glbs (roster pack first, then single files), parse once, cache by part id.
4. Build the root `person-<slug>` with the five rig nodes at today's pivots, adapted to the body frame:
   head node scale `shh / 1.24` (the theme's `headScale` 1.3 is applied later by `scaleHeadNode`, unchanged);
   torso node scale (x width, y length, z depth) from `tw`, `th`, `td`; arm node position from the arm pivot x and
   shoulder z, arm scale from `arm_w`; legs scale from leg length. Parts are authored on the reference 1.75 m body.
5. For each worn item, clone the matching nodes (pose and option variants) into the rig node of the same name,
   apply hiding rules, create materials.
6. Paint the atlas (5.3) once per character and assign it to every `atlas` material.
7. Return the same structure `avatar.ts` receives today after `loadAsync`: a scene with `person-<slug>` and
   children, ready for `applyThemeMaterials`, `batchStaticMeshes(PERSON_BATCH_OPTIONS)`, `cloneSkeleton`.

Fit risk and the escape hatch: scaling reference geometry is not exact for every shape in today's roster
(Chiara: wide 0.98, deep 1.10, arm_w 0.95, arm_out 1.55, leg_slim 0.5, seat_th 35, jaw 11.5). The migration gate
measures it. If a person misses the threshold, parts used by that person may declare `fit: "baked"` and ship
variants per body class (`short`, `average`, `tall` by height, `slim`/`average`/`broad` by build); this costs bytes
only for those parts. The default is scaled fit.

### 5.3 Atlas and painting

- One atlas per character, nearest filtered, no mipmaps, 128 wide by 384 tall: band 1 is today's six cells for the
  `top` item (face, sleeve, side, shoulder, torso-front, torso-back; same pixel positions as `TEX_CELLS`, so the
  legacy painters port without rescaling), band 2 the same six cell shapes for `outer`, band 3 the extras
  (bottom leg front and back, tattoo left and right, chest print). Layout lives in
  `scripts/characters/lib/atlas-layout.json`, read by Python (UVs) and TS (painting).
- `src/lib/characters/paint.ts` (no three.js, Canvas 2D or plain RGBA arrays so it also runs in node tests):
  `paintFace(face, body, eyewear)`, `paintPattern(patternId, colours, cell)`, `paintTattoo(id, ...)`,
  `paintAtlas(look, index)`. Patterns at launch: `plain`, `stripes-h`, `stripes-v`, `plaid`, `check`, `dots`,
  `colourblock` (the track jacket chevron). Each legacy `paint_*` function becomes one pattern or print painter.
- The face painter is `face_grid()` ported: 8 x 16 art-pixel grid per eye, brow, nose, mouth style; blush,
  freckles, lashes as extras; brows hidden when the eyewear part sets `hides: ["brows"]`. Glasses, beards and
  piercings stay modelled, never painted (existing rule).
- Parity test: for every legacy person, the TS atlas for the migrated character equals the legacy atlas PNG
  (decoded from the legacy glb) cell by cell, byte for byte except where the cell moved bands.
- Texture memory: 128 x 384 x 4 = 192 KB per person, disposed with the person.

### 5.4 Layering, clipping, hiding

- Garments are shells around the reference torso volume. The `top` part owns the torso volume (as `torso_*` does
  today; there is no separate bare torso) and the arms with sleeves (short, three-quarter, long, none) and hands.
  `outer` is a shell at a larger offset over `top`; `bottom` owns thighs and shins; `shoes` own feet and soles.
- Layer bands (radial offset from the reference body surface, cm): skin 0, top 0.4 to 1.0, outer 1.2 to 2.2,
  bottom 0.4 to 1.0, shoes 0.5 to 1.2, strap and bag items outside 2.2. `check_parts.py` measures every part
  against the reference body and fails parts that leave their band, so a jacket never z-fights its shirt and a
  shirt never pokes through a jacket.
- Hiding by tag: a part's `hides` lists tags. A cap hides `hair-crown`; a beanie hides `hair-crown` and
  `hair-fringe`; a high collar hides `beard-chin`; an outer hides `top-skirt` (shirt tails) when it would clip.
  Hair parts therefore split into named sub-meshes (`crown`, `fringe`, `sides`, `back`, `bun`, `tail`) at authoring
  time, which also lets a bandana sit over hair without a separate "bandana hair".
- Conflicts: `conflicts` for the unresolvable (a tall hat and a top bun, a helmet and a bun). The editor offers
  "replace" (drops the older item), the schema rejects the combination so a hand-edited file fails CI with a
  readable message.
- Seated and standing: poses only change arm, leg and shoe nodes (and `seated: hide | floor` for bags), never hair,
  face, hats or glasses. Mug and point poses reuse standing legs and only swap `arm-r`; the mug item is added to
  the hand when the pose is `mug`.
- Idle compatibility: names `torso`, `head`, `arm-l`, `arm-r` are unchanged, so `idlePose`, `captureRig`,
  `scaleHeadNode`, name anchors, ghosting and the day mockup's weight shift need no change. Anything on a rig node
  moves with it (a necklace breathes with the torso, a hat turns with the head).

### 5.5 Anchors (sockets) for authors

`scripts/characters/lib/anchors.json`, generated from the reference body: named points in each rig node's local
frame (cm): `head.top`, `head.front`, `head.back`, `head.ear-l`, `head.ear-r`, `head.eye-l`, `head.eye-r`,
`head.nose`, `head.brow-l`, `head.brow-r`, `head.lip`, `head.chin`; `torso.neck-base`, `torso.chest`, `torso.back`,
`torso.waist`; `arm.shoulder`, `arm.elbow`, `arm.wrist`, `arm.hand`; `legs.hip`, `legs.knee`, `legs.ankle`. The part
SDK exposes them (`ctx.anchor('head.top')`) and `check_parts.py` verifies that a part declared for a slot sits
near the right anchor (an earring near `ear-l`, a hat above `head.top`). They are not runtime nodes.

### 5.6 Performance and budgets

Per-part (hard checks in `check_parts.py`, seated plus standing counted separately): hair 700 tris, beard 450,
top 700 (with arms), outer 600, bottom 300, shoes 200, eyewear 300, hat 300, small accessory 120, bag 250.
Per assembled person: 3600 tris hard cap (schema), 2900 for the default roster (the existing gate). Part bytes
after meshopt: median at most 8 KB, hair at most 25 KB. Whole library at launch at most 2.5 MB; roster pack at most
600 KB on the wire.

Draw calls: the assembler produces flat opaque MeshBasicMaterial meshes, so `batchStaticMeshes` with
`PERSON_BATCH_OPTIONS` merges them per rig node exactly as today. Only atlas-sampling meshes stay separate, and
they share one material per person, at most one per rig node. Target per person: at most 12 meshes after
batching. The room must not get slower: scripts/room3d/perf/measure.mjs with the A4 profiles (phone and fast),
gate: draw calls per frame at most baseline + 2 %, GL calls at most baseline + 3 %, texture memory at most baseline
+ 3 MB, phone click-to-ready at most baseline + 10 % with a cold cache (it should improve because 13 people glbs
become one pack). Rebuilding the same default roster must not change idle scheduling: assembly happens once per
look hash and is cached, clones per seat as today.

Loading: `loadLibrary()` fetches `parts/index.json` (slim index plus pack manifest) and `characters.json`, then the
roster pack in one request; parts outside the pack (new D1 looks, editor browsing) are fetched singly and cached in
memory and by the HTTP cache. Content-hashed file names for the pack and `characters.json` so they can be cached
for a year (the A4 note that glbs revalidate on every visit is also fixed for these files by a `_headers` rule
owned by the version-stamp task). Standing files load only when the day mockup needs them.

### 5.7 Bundle and chunks

- Pure TS in src/lib/characters/ (types, validate, migrate, body, palettes, roster, paint) imports no three.js, so
  the main bundle and the worker can use it.
- assemble.ts and the loader live in one lazy chunk. They may use only three symbols already in the room chunk
  (Group, Object3D, Mesh, BufferGeometry, MeshBasicMaterial, Texture, DataTexture via existing imports). No new
  geometry classes, no extra loaders.
- The editor is a separate lazy chunk imported from Main.svelte on first open. Its preview reuses the room's
  renderer and pixel pass through room3d exports; it creates no second copy of three.
- Gate: `node scripts/room3d/check-bundle.mjs` must still pass (limit 180 KB gzip) and the task report prints the
  delta. If the shared three chunk would exceed 177.9 KB + 1 KB, split code with `manualChunks`, not by trimming
  features.

## 6. Parts authoring (Blender stays, parts stay in code)

- Layout: `parts/<category>/<id>.py`, one part per file. Categories: `hair`, `beard`, `moustache`, `hat`,
  `headband`, `eyewear`, `earring`, `piercing`, `neck`, `top`, `outer`, `bottom`, `shoes`, `wrist`, `bag`, `belt`,
  `pin`, `head` (jaw shapes), `tattoo` (painter data, no geometry).
- A part file has `META` and `build(ctx, **options)`. `ctx` gives the SDK: `ctx.part(node)` (the existing `Part`
  class with `box`, `rbx` (rounded box), `cyl`, `lump`, `decal`, `uv_box`), the body frame as numbers (`hw`, `hd`,
  `hh`, `tw`, `td`, `t0`, `t1`, `h0`, `h1`), the matrix `M` into the node frame, anchors, `ctx.channel('main')`
  returning the material group name, and the shared helpers lifted from export.py (`hair_shell`, `hair_bumps`,
  `fringe_row`, `locks`, `parting`, `hair_dome`, `jaw_shell`, `glasses_wire_mesh`, `short_arm`, `arm()` which builds
  both arms for a pose and sleeve length). Glasses become six-line files that call `glasses_wire_mesh` with a spec.
- `scripts/characters/lib/` is the library extracted from export.py (task T2). export.py then imports it, so
  the room export and the people export share one implementation, proven by a golden check: after the refactor the
  old export produces glbs with identical node names, tri counts, bounds, material names and colours, and atlas
  PNG hashes.
- Build: `blender -b --factory-startup --python scripts/characters/build_parts.py -- [ids]` under the existing
  `flock scan/.blender.lock` (one Blender at a time). It runs `build()` for each option combination and pose,
  exports one glb per part with the node and material naming of 5.1, validates, and writes the part into
  `parts/index.json` (full) and `parts/index.slim.json` (what the worker and validators read). Then
  `node scripts/characters/pack.mjs`: meshopt compression, the roster pack, `characters.json`, content hashes,
  a thumbnail atlas for the editor (rendered by the dev sheet page through headless Chrome, using the same pixel
  pass).
- Checks (`scripts/characters/check_parts.py`, Python standard library, no Blender): tri budgets, bounds inside the
  layer band against the reference body, anchors, only `ch:`/`fx:`/`atlas` materials, option variants complete,
  node names valid, `source_hash` equals the current source (catches a forgotten rebuild), licence in the allowed
  list, author set, file bytes within budget. It runs in CI.
- New part checklist (also in the PR template): one `.py` file with `META`; `npm run part:build -- <id>` ran and
  its glb is committed; preview PNG from `npm run part:preview -- <id>`; `npm run parts:check` is green; licence
  is yours to give (CC0 by default); no real logos or trademarks; tris within budget; works with a hat and a
  beard (the check renders three standard combinations).

## 7. Migration of today's people

### 7.1 Method

Every legacy builder function becomes a part by wrapping, not rewriting: the function body moves into the part file
unchanged, its hard-coded colour group names are replaced by `ctx.channel(...)`, its per-person constants become
channels or options. One-off geometry is kept as a general-purpose part named by shape (not by person), tagged
`legacy`. Result: the geometry is the same, so the pixel diff can be tight. People share a part only where the
legacy code already shared it (Elia and Francesco share `hair_short_midpart`); everything else is a separate part
even when two look alike, and a later consolidation task may merge them.

### 7.2 Per-person inventory

| Person | Hair | Facial hair | Top / outer | Bottom, shoes | Accessories, details |
|---|---|---|---|---|---|
| lorenzo | hair_lorenzo (dark curls) | none | grey tee, painted shirt cells | pants, sneakers | round gold glasses, forearm tattoo (atlas) |
| matteo | hair_matteo (curly mop) | none | track jacket (painted chevron, split sleeves, ribs, zip) | green-grey pants, sneakers | none (his laptop and koi props stay keyed to the roster) |
| chiara | hair_chiara (auburn streaks, one piece) | none | white tee, soft neckline in a rib frame | c-pants with cargo pockets, shoes | grey glasses, two earrings, face extras (lashes, blush), body class `curvy` |
| francesco | hair_francesco (short middle part) | none | white and navy top | khaki-like pants, boots | glasses, piercings, two earrings |
| vladimiro | hair_vladimiro (chestnut curls) | beard_vladimiro (short) | black sweater | khaki, grey shoes | none |
| elia | hair_elia (short middle part) | none | blazer over printed shirt | jeans, sneakers | none |
| marco | hair_marco (long) | none | tee with print | cargo, shoes | black bandana (bandana_marco), silver glasses |
| andrea | hair_andrea (short, near black) | beard_andrea (short full, heavy moustache) | light-blue hoodie with print | jeans, shoes with stripe | earring |
| taha | hair_taha_current (short crop) | beard_taha (boxed) | khaki polo | pants, boots | round tortoiseshell glasses, watch |
| desensi | bald | beard_desensi (dark) | plaid flannel (pattern) | jeans, shoes | dark glasses, height factor, pointing pose |
| pontarelli | hair_pontarelli (ponytail) | beard_pontarelli (plain full) | sweater | pants, shoes | none |
| saverio | hair_saverio (swept back plus bun) | beard_saverio | blue banana tee (print) | pants, sneakers | copper glasses |
| guest | hair_taha shape, grey | none | plain cloth | plain | none |

Details with no general part today become parts: Chiara's hair (`hair/long-layered-streaks`, streak colour as a
second channel `accent`), Pontarelli's ponytail (`hair/ponytail-low`), Saverio's bun (`hair/swept-back-bun`), De
Sensi's shirt (`top/shirt-flannel` plus the `plaid` pattern), Matteo's jacket (`outer/track-jacket` plus the
`colourblock` pattern), Andrea's print (a chest print painter, kept as a `print` painter), Marco's bandana
(`headband/bandana-tied`), the seven glasses styles (`eyewear/<style>` each from its `glasses_mesh` spec).

### 7.3 Pixel-diff gate

Baseline first, before any refactor: `scripts/characters/baseline.mjs` renders today's glbs with the existing sheet
tool (scripts/room3d/habbo/sheet.ts: face close-ups at 3 px art pixel, body, and the 2 px room crop, with idle off)
for all 13 seated people and the 20 standing variants (day-mockup crop). PNGs and a manifest with SHA-256 are
committed under `docs/characters/baseline/` (about 1 to 2 MB), and the legacy glbs are copied to `archive/` before
anything replaces them.

After migration: `node scripts/characters/pixel-diff.mjs --all` renders the same panels from the assembled
characters and compares. Per panel:

- diff ratio: pixels in the union bounding box whose maximum channel difference exceeds 16 of 255;
- largest connected cluster of differing pixels;
- silhouette IoU.

Thresholds: room-size panels (2 px art pixel): diff ratio at most 0.8 %, largest cluster at most 12 pixels. Sheet
panels (close-ups, body): diff ratio at most 2.5 %, silhouette IoU at least 0.985. A panel that cannot meet it needs
a waiver in `docs/characters/migration-waivers.md` with the reason and the owner's tick; the script reads the file
and the gate stays green only for listed panels. The script writes `legacy | new | diff` strips per person to
`design-shots/custom/migration/<slug>/` and an `index.html` contact sheet for the owner. Atlas parity (5.3) and
tri counts (default roster at most 2900, and no person more than 5 % above its legacy count) are part of the same
gate. The gate also covers seated, standing, mug and point.

### 7.4 What the gate does not promise

Animation phase (idle) is off for captures. Palette snap is off in habbo already. Anything the owner changes by
hand in a character file after migration is by definition no longer compared; the baseline files stay as the
historical reference.

## 8. Worker

### 8.1 Data

Migration `migrations/0004_character_looks.sql`:

```sql
CREATE TABLE IF NOT EXISTS character_looks (
  slug TEXT PRIMARY KEY,
  look_json TEXT NOT NULL CHECK (length(look_json) <= 4096),
  schema_version INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  base_hash TEXT,               -- hash of the repo default at save time
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL      -- 'person:<id>' or 'admin'
);
CREATE TABLE IF NOT EXISTS character_look_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  look_json TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  saved_by TEXT NOT NULL
);
```

Keyed by slug, not person id: the slug is the stable key the repo uses and it survives a person re-signing in.
A person maps to a slug through their `name_key` and the roster aliases (the same function client and worker use,
shared from src/lib/characters/roster.ts). The worker keeps the last 10 history rows per slug for admin recovery.

### 8.2 API (new module worker/looks.ts, registered from index.ts with a few lines)

- `GET /api/looks`: all overrides `{ rev, looks: { slug: look } }`. ETag from the max `rev`; `If-None-Match`
  gives 304. The week payload also carries `looksRev` so a client refetches only when something changed.
- `GET /api/me/look`: `{ slug, override | null, default | null, stale: bool }` (stale when the repo default hash
  changed since the override was saved).
- `PUT /api/me/look`: body is a look. Requires the device-token person; the slug is derived server side, never
  taken from the body. Validates, then writes with `If-Match: rev` for optimistic concurrency. Returns the stored
  look and new rev.
- `DELETE /api/me/look`: remove the override (back to the repo default).
- Admin (existing admin cookie): `GET /api/admin/looks`, `PUT /api/admin/looks/:slug`,
  `DELETE /api/admin/looks/:slug` (reset to default), `POST /api/admin/looks/:slug/restore/:historyId`.
- Validation: `validateLook()` against `parts/index.slim.json` imported into the worker bundle at build time
  (about 30 KB for 250 parts, far below worker size limits). Reject over 4096 bytes, unknown keys, unknown part
  ids (deprecated ones are accepted, removed ones are not), channel or option mismatches, slot collisions, tri
  budget, non-hex colours, repo-only fields (`$schema`, `github`). Responses use the existing `fail(c, status,
  code, message)` shape. No look content is ever interpreted as code or a path: part ids resolve only through the
  index.
- Rate limit: at most 30 saves per hour per person, counted in `character_look_history`.
- Events: each save and reset is logged through the existing `eventStatement` as `look_saved` / `look_reset`.
- Tests (vitest, `worker/looks.test.ts` in the style of the existing worker tests): validation fixtures
  (valid, each rejection), save, concurrency conflict, own-slug only, admin edit and reset, 304 handling, rate limit.

### 8.3 Effective look

Client: `effectiveLook(slug) = overrides[slug] ?? defaults[slug] ?? guestLook`. The room refetches `/api/looks`
when `looksRev` changes and rebuilds only the avatars whose look hash changed (the cache key is the look hash).

## 9. Editor UI

Lives in new component files; entry from the account menu item "Edit my character" (AccountMenu already takes an
`items` array).

- Files: `src/components/character/CharacterEditor.svelte` (shell, sheet on phone, side panel from 900 px),
  `CategoryTabs.svelte`, `PartGrid.svelte` (thumbnails from the thumb atlas, search, tag filter),
  `ColorPicker.svelte` (swatches plus native colour input), `CharacterPreview.svelte` (canvas),
  `AdminCharacters.svelte` (list, edit, reset). Logic in `src/lib/characters/{api,store,palettes,randomize}.ts`.
- Preview: the same renderer and pixel pass as the room, one person on a plain floor, turntable (auto-rotate, drag
  to turn, four fixed views from the existing view model), toggle seated and standing, toggle "room size" (2 px art
  pixel) and "zoom" (3 px). Fallback without WebGL: the part grid and colours still work, a note replaces the
  canvas.
- Categories: Body, Face, Hair, Facial hair, Tops, Outerwear, Bottoms, Shoes, Glasses, Hats and bandanas,
  Jewellery (ears, nose, brow, lip, neck, wrists), Bags and extras, Tattoos. Search over names and tags.
- Colour: per channel, curated palettes (natural hair, fantasy hair, 12 skin tones, clothing, metals), recent
  colours, a custom hex via the native input. Hair, beard and moustache have a "link colours" toggle.
- Actions: Randomize (whole look or only unlocked categories; seeded so "again" gives a new one), Undo and Redo
  (in-memory, 50 steps), Reset to default (repo file), Reset category, Revert to saved, Save. Save is disabled
  while the look is invalid and shows the first error in plain words. Unsaved-changes guard on close.
- "Copy as repo file": shows the canonical JSON with a copy button and a download, plus a three-line instruction
  to open a PR. This is the bridge between app and repo.
- Banner states: "Using the repo default", "Your saved look overrides the repo default", "The repo default changed
  since you saved (Keep mine / Use the new default)".
- Phone first: sheet takes the full height, preview on top at about 40 % height, tabs scroll horizontally,
  44 px tap targets, no hover-only actions, reduced-motion respected (no auto-rotate).
- Accessibility: every part button has a text name, state is not colour-only, focus order follows tabs then grid.

Lines needed in existing files (all small, owned by the integration task):

- src/components/Main.svelte: lazy import of CharacterEditor, one account-menu item, one `{#if}` block (about 10).
- src/components/Admin.svelte: one `<AdminCharacters />` section (about 3).
- src/components/RoomView.svelte: pass a `looks` source to `mountRoom` (about 4).
- src/lib/features.ts: `SHOW_CHARACTER_EDITOR` follows `SHOW_ROOM_3D` while the room is a preview.
- worker/index.ts: register `worker/looks.ts` with the helpers it already has (`currentPerson`, `isAdmin`, `fail`)
  passed in (about 3), plus `/api/version`.
- src/lib/room3d/avatar.ts, day-mockup.ts, screens.ts, index.ts, theme.ts: the runtime hand-off, see section 10.

## 10. Runtime integration

- `AvatarKey` and `AVATAR_KEYS` become `string` ids from the roster. `avatarKey()` stays as the name-to-slug
  function but reads the roster; tests keep their cases.
- `createAvatarLayer` takes a `looks` source. `loadTemplate(key)` becomes `loadTemplate(slug, look)`: assemble,
  `applyThemeMaterials`, batch, cache by `slug:lookHash`. `sync()` rebuilds a seat when its look hash changes,
  not only when its key changes.
- day-mockup.ts: `buildDay` assembles standing, mug and point poses from the same looks instead of fetching
  `standing/<file>.glb`; `poseFile` stays for the diorama.
- screens.ts: `SCREEN_BY_PERSON` becomes the character's `screen` field with a hash fallback so new people still
  get a screen.
- person-props.ts: unchanged, keyed by slug through the same roster. A desk kit for new people is out of scope
  (open point).
- dispose: the per-person atlas texture and materials are disposed in `disposeClone`.
- Dev tools: sheet.ts and lineup.ts take `?character=<slug>` (a file or a JSON in the URL) in addition to `?key=`;
  check.py loses its per-person glb checks in the final task and gains the part and roster checks.

## 11. Contributor path

- `CONTRIBUTING-characters.md` (repo root): who this is for, the three ways to get a character (hand edit, AI
  prompt, in-app "Copy as repo file"), the one command, what the PR must contain, what must not be in it (photos,
  real faces, other people's names without consent), licence line.
- `characters/_template.json` and `characters/README.md` (field reference generated from the schema).
- AI prompt: `docs/characters/AI-PROMPT.md`, generated by `npm run characters:prompt` from the live part index so
  ids and channels are never stale, and checked for freshness by CI. It tells the model: output only one JSON
  object that validates against the schema, use only listed ids, colours as hex, say which items were guessed.
  The user pastes a description or attaches a photo to their own AI chat; the photo never enters the repo (the
  guide says so, and `.gitignore` plus CI block image files under `characters/`).
- One command: `npm run character -- <slug>` validates `characters/<set>/<slug>.json`, starts a headless browser
  (system Chrome, Chromium or Thorium found automatically, else `npx playwright install chromium` is printed),
  renders the sheet (close-ups, body, room crop, seated and standing) through vite without wrangler, writes
  `out/characters/<slug>.png` (gitignored) and prints the path. Same renderer as the pixel-diff gate. Without a
  browser it still validates and prints the tri count.
- New parts: `npm run part:new -- <category> <id>` copies a commented template, `part:build`, `part:preview`,
  `parts:check`; the PR template has the checklist of section 6. A contributor without Blender can submit the
  source only and a maintainer builds (open point 3).
- CI (`.github/workflows/ci.yml`): typecheck, vitest, vite build, check-bundle, schema and semantic validation of
  all character files, `parts:check`, `parts` index freshness, AI prompt freshness, diorama and habbo `check.py`
  (stdlib), no image files under `characters/`, secret scan. CODEOWNERS is generated from the `github` fields so a
  PR touching `characters/room310/matteo.json` asks that handle for review.

## 12. Diorama behaviour

The diorama keeps its baked glbs (`public/room3d/diorama/people/<key>.glb`, 13 files) and never reads looks. It
shows the repo-default baked person for a roster slug, the guest otherwise, regardless of overrides. A short
line in the editor says "The 3D theme shows the classic look". Repo-default changes by PR do not reach the
diorama; this drift is documented in `docs/characters/themes.md`. Rationale: customization is a 2D-sprite-style
system (flat colours, painted atlas, pixel pass); retargeting it to the diorama's baked vertex-colour toon style
is a separate project.

## 13. Public repo: live equals repo

### 13.1 Rules

1. Deploy only from a clean commit of `main`. `scripts/deploy.mjs` (replaces `npm run deploy`) refuses unless the
   tree is clean, the branch is `main`, `HEAD` equals `origin/main` (once the repo has a remote), and typecheck,
   vitest, `characters:check`, `parts:check` and check-bundle pass. No deploy of working-tree changes, ever.
2. Build stamp: vite `define` injects `__BUILD_SHA__` and `__BUILD_TIME__` from git at build time; the build writes
   `dist/version.json` with `{ sha, builtAt, assetsHash, partsHash, charactersHash, schemaVersion }` where
   `assetsHash` is the SHA-256 over the sorted list of asset file hashes. Wrangler gets `--var GIT_SHA:<sha>`.
3. `GET /api/version` returns `{ sha, shortSha, builtAt, schemaVersion, partsHash, charactersHash }` from the worker
   vars. A small footer line `v<sha7>` (component `VersionStamp.svelte`, also in the admin page) links to the
   commit on GitHub. Anyone can compare: `/api/version` sha, `/version.json` sha (static assets), and the repo.
4. `scripts/verify-live.mjs <url>`: fetches both, checks they agree with each other and with `git rev-parse
   origin/main`, optionally clones that sha and rebuilds to compare `assetsHash` (best effort, needs the same Node
   and npm lockfile; the glbs are committed so Blender is not needed to verify).
5. Built artefacts (`public/room3d/**`) are committed, as today. `parts:check` compares `source_hash`, so the repo
   cannot contain a part source that disagrees with its glb.

### 13.2 Never committed

Photos of people (`scan/people`, any image of a person), the lidar scan and office photos (`scan/`), office and
admin codes (`.prod-codes`, `.dev.vars`), database backups (`backups/`), design screenshots (`design-shots/`,
which can show faces), the git-excluded handoff `STATE.md`, wrangler login state and tokens, any `.env`. Already
in `.gitignore` except the last two; the task adds `.env*`, `out/`, `*.pem`, and a CI rule that rejects raster images
under `characters/` and `parts/`. Before the repo goes public, a one-off audit task scans the full git history for
those paths and for the code strings, and the owner decides between publishing history as is and squashing.
`wrangler.toml` contains the D1 database id and the project name; neither is a credential, but the owner should
know they become public.

### 13.3 Real names are an open owner decision

The design makes either choice a data change: the roster, names, aliases and looks come only from the active set
folder, the app never hard-codes a name after migration (people-colors.ts is the one place that does today and moves
to the roster file in the integration task). Option A: publish `characters/room310/` (names, GitHub handles, looks;
each file carries `consent: true` set by that person). Option B: publish only `characters/demo/` and keep the real
people as D1 overrides; live code still equals repo code because looks are data, not code. If B is chosen, the
repo defaults for real people disappear and unknown names fall back to the guest look until they edit.

## 14. Decisions taken in this spec (listed so they can be overruled)

1. JSON, not YAML.
2. One item per slot in a flat `wear` map; occupies lists for one-pieces.
3. Parts are one glb each plus a roster pack; no per-category atlas glb (too much dead weight per visit).
4. The `top` part owns the torso and arms; no separate bare body.
5. Scaled fit by default, baked per-body-class variants only where the gate demands.
6. Options are discrete baked variants; colours and body size are runtime.
7. Overrides keyed by slug, not person id.
8. D1 keeps 10 history rows per slug; 30 saves per hour per person.
9. Diorama shows baked classic looks only.
10. Atlas 128 x 384, legacy cells unchanged.
11. New people see the guest look until they save one (no generated default).
12. Contributors need Blender to build a part; CI does not run Blender.

## 15. Open points for the owner

1. Real names in the public repo: Option A (publish roster and looks, per-person consent) or Option B (demo
   people in the repo, real looks only in D1)? Needs a decision before the public flip, not before the work.
2. Licence: recommended MIT for code and CC0 for parts and character files (maximum remix, simplest consent).
   Confirm or choose CC-BY.
3. Blender in CI: either maintainers build parts after a source-only PR (cheap, recommended), or CI installs
   Blender and rebuilds (about 5 minutes per run, more moving parts).
4. Default look for a new name: guest (recommended, predictable) or a generated look from a hash of the name
   (fun, but a surprise on first sign-in).
5. Desk kits (laptop, mat, mouse) stay per roster person. Allow customization of those later?
6. Moderation: in-app looks are trust-based like the rest of the app. When prints and logos arrive, do they need a
   review step before they show to others?
7. GitHub repo owner and name (for the footer link and CODEOWNERS), and whether history is published as is.
8. Fit risk: if scaled fit misses the gate for Chiara or De Sensi, accept the extra bytes of baked body-class
   variants for the parts they wear?
9. Launch scope trade: 25+ hairstyles and 40+ clothes in the first release, or ship the core with the 12 migrated
   people and add variety in waves (the plan supports both; waves N1 to N11 are independent).
10. Diorama: acceptable that it never shows customized looks, or is a later "tinted baked people" pass wanted?
11. Thumbnails and baseline PNGs are binary files in the repo (about 1 to 2 MB each set). Acceptable, or generate
    them in CI only?
12. AI-assisted parts: allowed with `source: ai-assisted` in META and a human review, or not?

### 15.1 Owner answers (2026-12-11)

All recommendations accepted:

1. Option A: the real roster and looks are published, each person sets `consent: true`.
2. MIT for code, CC0 for parts and character files.
3. No Blender in CI: contributors send part sources, a maintainer builds after the PR.
4. New names get the suit default look (`characters/default-new.json`, T20).
5. Desk kits stay per person; editor support is a later small round.
6. No moderation step now; add one only if free-text prints or images arrive.
7. Repo `SharkGamerZ/room310-booking`, published with a clean squashed history.
8. Settled: scaled fit passes the gate (360 pass, 3 owner waivers).
9. Settled: core shipped with the 12 people, variety in waves.
10. Diorama keeps baked people.
11. Thumbnails and baseline PNGs stay in the repo.
12. AI-assisted parts allowed with `source: ai-assisted` in META and a human review.
