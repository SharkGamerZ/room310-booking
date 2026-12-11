# Assembler, loader and painter (task T3)

Runtime side of [FORMAT.md](FORMAT.md) and [PARTS-SDK.md](PARTS-SDK.md). Files: `src/lib/characters/assemble.ts`,
`loader.ts`, `paint.ts`, the dev page `room3d-character.html` (`src/lib/room3d/character-dev.ts`).

## Use

```ts
import { createPartLibrary, gltfParser } from './loader';
import { assembleCharacter, assemblyKey } from './assemble';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const library = createPartLibrary({ base: '/room3d/habbo/', parse: gltfParser(loader) });
const person = await assembleCharacter(look, 'seated', library);   // pose: seated | stand | mug | point
// person.scene is what gltf.scene is for a loaded glb: a Group holding `person-<look.id>`.
applyThemeMaterials(person.scene, 'habbo');
batchStaticMeshes(person.root, PERSON_BATCH_OPTIONS);               // 6 meshes for the demo look
// cache the template under assemblyKey(look, pose); clone it per seat with cloneSkeleton as today
// person.dispose() frees geometry, materials and the atlas texture of the template
```

- `library.ready()` loads `parts/index.slim.json` and `parts/pack.json` (the roster pack manifest, optional).
  Seated poses read `pack.seated.bin` (one request for every part in the pack; a gzip stream that the loader
  gunzips, manifest `encoding: 'gzip'`), standing poses add `pack.stand.bin`. A part outside the pack is fetched as a single file `parts/<category>/<id>[.stand].glb`.
  `.stand.glb` is only requested for categories that can have standing geometry (top, outer, bottom, shoes,
  wrist, bag, belt) or when the pack manifest lists it. Everything is cached by id and kind; a failure resolves
  to `null`, warns once and never throws, so the room cannot fail because of a look.
- `assembleCharacter` never throws for a bad look: unknown ids go to `person.missing`.
- Tests and tools without a browser: `src/lib/characters/assemble.fixture.ts` (`nodeLibrary()`, `demoLook()`)
  reads `public/room3d/habbo` from disk and parses the real glbs in node.

## What it builds

- Root `person-<look.id>`, children `torso`, `head`, `arm-l`, `arm-r`, `legs` in that order, one `Group` each,
  placed with `rigPlacements(body, seated)`: pivots equal the legacy glbs (tested against `golden.json` for the 12
  people), head scale is `shh / 1.24` (the theme's `headScale` 1.3 is applied later by `scaleHeadNode`, unchanged),
  torso scale by width, length and depth, arm scale by width (standing also by torso length), legs by leg width
  (seated also by thigh length, standing by leg length). These scales are approximations of `person()`; the
  migration gate measures them per person.
- Containers are selected per rig node: the pose variant (`arm-l@desk`, `legs@stand`, `arm-r@mug`, ...) wins
  over the plain node, option variants (`head#length=short`) match the worn item's options (first declared value
  when missing). Mug and point fall back to `@hang` when a part has no such variant (the mug pose also looks for `arm-l@mug`, the
  swept left arm of the legacy short-sleeve mug pose). **The mug itself is not built yet.**
- The head part gets the option `fit` = the look's `id` when it declares that value (`standard` ships `desensi`), so a
  head baked for one real body needs no entry in the look file; any other character wears the first value, `scaled`.
- Hiding: `hides` tags of the other worn parts remove `tag:<name>` sub-meshes (a cap hides `hair-crown`).
  three's GLTFLoader strips `:` from node names (`tag:hair-crown` becomes `taghair-crown`), so the assembler reads
  the original name from `userData.name` (`rawName()`). Any other tool that walks a loaded part must do the same.
- Materials: `ch:<channel>[:d1|:l1]` becomes a flat `MeshBasicMaterial` named by the channel family
  (`hair-<hex>`, `habbo-skin-<hex>`, `detail-glasses-<hex>`, `cloth-<slot>-<hex>`), one per name. Family `skin`
  always takes `body.skin`. `fx:<name>` keeps the glb colour (named `fx-<name>`). `atlas` is one shared material
  named `detail-atlas-<slug>` with the painted `DataTexture` (128 x 384, nearest, no mipmaps, sRGB, flipY false).
- Geometry is cloned per assembly, so pixel-pass flags and batching never touch the library cache.

## Painter

`paint.ts` has no three.js: `paintAtlas(look, index)` returns `{width, height, data}` (RGBA, top row first).
Cells use the bottom-left origin of `ATLAS_LAYOUT`; `PixelCanvas.set(x, y)` counts y from the bottom and flips on
write. `faceGrid` / `paintFace` are `face_grid()` ported exactly for the legacy styles (parity with the embedded
atlas of all 13 legacy glbs is a test, T5). The full vocabulary (eyes, brows, mouths, noses, extras, colours, heads and
body presets) is in [FACE-AND-BODY.md](FACE-AND-BODY.md). `paintPattern`: `plain` and `stripes-h` are real, the other launch patterns
paint plain until their migration task ports the legacy painters. Tattoos and chest prints are not painted yet.

Face inputs the look file cannot express: the painted moustache stripe (taken from a worn `moustache`, or a beard
part tagged `moustache` or `stache`), brows hidden by eyewear `hides: ['brows']`, the nose shade (exact for the four
legacy skins, one soft dark step otherwise), the light lip colour of the `full` mouth (derived from the mouth colour,
Chiara's exact `#d99893` for her `#c06e6c`).

## Dev page

`npx vite`, then `/room3d-character.html?px=3&az=45,135,225,315&poses=seated,stand` (`look=<json>`,
`character=<slug>` once `characters.json` exists, `head=1` to drop the room head scale, `tile=240x420`).
`window.__charReady` and `window.__charInfo` (tris, meshes, missing per pose) are set when the sheet is drawn.
