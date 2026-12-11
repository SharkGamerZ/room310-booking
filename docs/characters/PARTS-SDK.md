# Part SDK, build and pack (task T2)

Status: built in T2. The contract it implements is [FORMAT.md](FORMAT.md) (T1). This file is the author's guide and the
list of things T3 (assembler), T4a (more parts) and C1 (roster build) must know.

## 1. Run it

One Blender at a time, the repo's lock, from the project root:

```
flock scan/.blender.lock nice -n 19 blender -b --threads 2 --factory-startup --python scripts/characters/build_parts.py -- [part-id ...]
node scripts/characters/pack.mjs
python3 -I scripts/characters/check_parts.py --all
```

Blender exits 0 when a script fails, so grep its log for `Traceback|SyntaxError`.

| Step | Writes |
|---|---|
| `build_parts.py` | `public/room3d/habbo/parts/<category>/<id>.glb`, `<id>.stand.glb` (when the part has standing geometry), `parts/index.json` (full), `parts/index.slim.json` and a copy under `public/room3d/habbo/parts/index.slim.json` |
| `pack.mjs` | meshopt pass (idempotent), `pack.seated.bin`, `pack.stand.bin`, `pack.json`, and `public/room3d/habbo/characters.json` once `characters/<set>/` exists. `--check` verifies, `--all` packs every part |
| `check_parts.py` | nothing. Default checks the library, `--formats` compares `lib/formats.py` with `types.ts`, `--body` compares `lib/body.py` with the legacy glbs of the golden dump |
| `lib/gen_reference.py` | `lib/reference-body.json`, `lib/anchors.json`, `lib/atlas-layout.json` (`--check` for CI) |
| `preview_parts.py` | contact sheets of assembled parts, see section 6 |

The build does not use Blender's glTF exporter. `lib/glbwriter.py` writes the files from the `Part` meshes in a canonical
order (vertices sorted, float32 positions quantised with a tie nudge), so **a second build is byte identical**. T2 proved
it: all 16 files under `parts/` and `public/room3d/habbo/parts/` hash the same after a full rebuild plus `pack.mjs`.

## 2. A part file

`parts/<category>/<id>.py`, the file name is the id, ids are unique across the library.

```python
from lib.mesh import rbx

META = dict(id='sneakers-low', name='Low sneakers', category='shoes', tags=['sneakers'],
            author='room310', licence='CC0-1.0',
            channels={'main': dict(label='Upper', default='#e3e3db', family='cloth'),
                      'sole': dict(label='Sole', default='#b0b1a9', family='cloth')})

def build(ctx, **options):
    legs = ctx.part('legs')
    rbx(legs, 'shoe', ctx.M_root, (-7, 10, 2), (-1, 28, 10), ctx.channel('main'), r=2.5, seg=1)
```

`META` keys: `id`, `name`, `category`, `author`, `licence` (`CC0-1.0` only) are required. Optional: `tags`, `source` (`human` or `ai-assisted`, default `human`),
`slot` (default from the category), `occupies`, `layer`, `hides` (tags), `conflicts` (`tag:<name>` or part ids),
`patterns`, `seated` (`show` | `hide` | `floor`), `poses` (default seated and stand), `options`, `legacy`, `deprecated`.
`legacy=True` wraps today's hand-built geometry and gets the 1700 triangle ceiling instead of the category budget.

Licence and origin: the only accepted licence is `CC0-1.0` (LICENSE-ASSETS); `build_parts.py` and `check_parts.py` reject
any other value. `source` says who wrote the part: `human` or `ai-assisted`. A part written with the help of an AI tool
carries `source='ai-assisted'` and a human review (CONTRIBUTING-characters.md). The key is optional: absent means `human`,
so older parts stay valid. Any other value fails `npm run part:check` (it reads the `META` block of every
`parts/<category>/<id>.py` with `ast`, no Blender needed) and the build. The key is not copied into `parts/index.json`.
CI does not run Blender: a contributor without Blender sends the `.py` source and a maintainer runs the build above.

`build(ctx, **options)` runs once per pose (`seated`, `stand`) and per option combination (at most 8). Nothing may depend on
the character's body: parts are authored on the reference body (1.75 m, average) and the assembler scales the rig nodes.

`ctx` offers: `part(node, tag=None)` (the mesh builder of `torso`, `head`, `arm-l`, `arm-r`, `legs`; a `tag` makes the
sub-mesh `tag:<name>` that `hides` can remove), the matrices `M_torso`, `M_head`, `M_root`, `M_arm(sx)` (pass them to
`rbx`, `box` and friends so geometry lands in the node-local frame), `channel(name, tone)` (`tone` is `d1` or `l1`),
`fx(name, colour)` for fixed colours, `atlas` (material of painted cells), `anchor(name)`, `seated`, `pose`, `options`, the
body numbers (`t0`, `t1`, `h0`, `hh`, `td`, `tw`, `armX`, `shoulderZ`, ...), `arm_x(sx)` and `leg_x(sx)`. Helpers:
`lib/sleeves.py: sleeved_arms(ctx, sleeve, hem, bare, skin, short, pad)` builds both box arms of the tee path.

Material names in the glb: `ch:<channel>` (and `:d1`, `:l1`), `fx:<name>`, `atlas`. Any other name fails the check.

## 3. Pivots and frames (T3 must follow this)

Geometry in a node is in that node's local frame, glTF metres, Y up, the person faces `-Z` of the glb. Node pivots in the
person frame, reference body (and scaled by the assembler for other bodies):

| Node | Seated (origin on the cushion, floor at -t0) | Standing (origin on the floor) |
|---|---|---|
| `legs` | 0 | 0 |
| `torso` | 0 (hip plane) | **y = t0 = legl** (hip plane) |
| `head` | y = h0 - t0 | y = h0 |
| `arm-l` / `arm-r` | x = +/-armX, y = shoulderZ - t0 | x = +/-armX, y = shoulderZ |

All numbers come from `bodyFrame()` (`body.ts`), checked against Python by `reference-body.json` (201 cases pass). Two
points that are easy to get wrong:

- The torso node has **no translation in the legacy glbs** (their torso geometry is baked at the right height), but a
  part's torso is authored hip-relative, from 0 up to `th`, once, and shared by seated and standing. So the assembler must
  lift `torso` by `legl` standing. `check_parts.py --body` verifies the head and arm pivots of 24 legacy glbs.
- `.stand.glb` holds only the standing-only nodes (`arm-*@hang`, `legs@stand`, `@mug`, `@point`). Shared nodes (`torso`,
  `head`) and their tags live in `<id>.glb` and are reused for every pose. Triangle counts: `tris.seated` counts the
  seated and shared nodes, `tris.stand` counts the shared nodes plus the standing-only nodes.

Node names: `torso`, `head`, `arm-l@desk`, `arm-r@desk`, `arm-l@hang`, `arm-r@hang`, `arm-l@mug` (short sleeves only), `arm-r@mug`, `arm-r@point`,
`legs@seated`, `legs@stand`, `<node>#<variant>` for an option variant, `tag:<name>` as a child of its rig node.

## 4. Atlas

128 x 384, cells in texels from the bottom left (`lib/atlas.py`, pinned to `ATLAS_LAYOUT` by
`src/lib/characters/atlas-layout.test.ts`). A part samples a cell by building UVs with the SDK (`ctx.part(...).uv_box`,
`decal`) and the `atlas` material; the assembler paints the cell per character. The head part samples `face`; its decal
orientation was checked by rendering the legacy `face_grid` into the cell (`preview_parts.py`).

## 5. Checks

`check_parts.py` fails on: unknown category, slot, licence, channel family or hex colour; missing author; more than 8
option variants; a material that is not `atlas`, `ch:` or `fx:`; a `ch:` channel the part does not declare; invalid node
names or pose suffixes; node sets that differ between the index and the files; files that are not meshopt compressed;
`source_hash` differing from the source (a forgotten rebuild, it hashes the part file and the SDK modules it imports);
triangle budgets per pose; hair over 25 KB; library over 2.5 MB; median part over 8 KB (only once the library has 12
parts); stale glbs; the slim index copy in `public/` differing; two sources with one id.

Layer bands (spec 5.4) are checked coarsely from the index bounding boxes: top, outer, bottom and shoes must stay within
the band above the reference body plus 0.6 cm slack, shoes inside the foot zone, headwear within 16 cm of the head top,
eyewear at the face. Legacy parts skip the lower bound. Anchor proximity per slot (earring near `ear-l`) is not checked yet.

## 6. Looking at parts

```
node scripts/room3d/decompress-glb.mjs public/room3d/habbo/parts design-shots/.scratch/parts-plain
flock scan/.blender.lock nice -n 19 blender -b --threads 2 --factory-startup --python scripts/characters/preview_parts.py -- <out-dir> standard short-crop tee-crew sneakers-low
```

Renders seated and standing views (front-left, side, back) of the listed part ids on the reference body with the face painted
into the atlas. It reads the glbs with its own small reader, so it also proves they are well formed.

## 7. Differences from the plan and FORMAT.md

1. **Roster pack format.** Not one re-encoded glb: `pack.seated.bin` is the part glbs byte for byte one after another with
   offsets in `pack.json`, so each part keeps its own content hash and nothing is re-encoded. The loader slices a part out and
   hands it to `GLTFLoader.parse`. `pack.stand.bin` is the same for the standing files. Until `characters/<set>/` has looks
   the pack holds every part. **Wire size (pack-size fix, 2026-12-10):** each pack file is one gzip stream of that
   concatenation (manifest `encoding: 'gzip'`; `bytes` and the part `offset`s are of the unpacked stream, `gzip` is the file
   size). Cloudflare Workers static assets serve a `.bin` as `application/octet-stream` and do not compress that type, so the
   raw 1.0 MB pack went over the wire as is; the glbs inside are already meshopt coded but their positions (22 mantissa
   bits, 73% of the bytes) still gzip by 43%. The loader gunzips with the browser's `DecompressionStream` (no library, falls
   back to single files where it is missing). Parts of one category are packed next to each other (about 3% smaller).
2. **`characters.json`** is written by `pack.mjs` as soon as `characters/<set>/` exists (FORMAT.md names build-library.mjs, C1,
   for it; one writer is enough, C1 can call `pack.mjs`).
3. **Legacy wrapper parts** (`short-crop`, `tee-crew`, `sneakers-low`) carry `legacy=True`: hair is 724 seated triangles
   against the 700 budget and passes under the legacy ceiling. `head/standard` is the base body part (`category: head`).
4. The `golden.py --compare --strict` hash is not stable on a fresh legacy export because Blender writes vertices in a
   different order each run; `scripts/characters/canon.py` compares order-independent geometry hashes and is the real
   refactor gate (see the T2 report).
