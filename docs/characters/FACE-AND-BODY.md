# Face, head and body (task T5)

Status: built in T5. Contract: [FORMAT.md](FORMAT.md). Painter: `src/lib/characters/paint.ts`. Body maths:
`src/lib/characters/body.ts`. Head parts: `parts/head/`. A sheet of every option is made by
`node scripts/characters/render-options.mjs` (writes `faces.png`, `heads.png`, `bodies.png` into `out/characters/options`).

## 1. The painted face

The face is one 8 x 16 art-pixel grid (`faceGrid()`), four texels per art pixel, painted into `top.face` of the atlas. Row 0
is the bottom of the cell. Glasses, beards and piercings stay modelled, never painted. Every style is symmetric around the
middle, except the beauty mark.

| field | values | notes |
|---|---|---|
| `eyes.style` | `round` (legacy, 3 rows), `narrow` (2 rows), `wide` (4 rows) | iris 2 columns wide, white on the outer column of the upper rows; `eyes.color` is the iris |
| `brows.style` | `straight` (legacy, 2 rows), `thin` (legacy, 1 pixel one row higher), `thick` (3 rows), `none` | brows start one row above the top of the eye, so a wide eye lifts them; hidden when eyewear has `hides: ["brows"]` |
| `mouth.style` | `smile` (legacy), `full` (legacy, pale centre), `flat`, `grin`, `none` | `grin` is a wide smile with a row of teeth; `none` paints no mouth (the legacy guest) |
| `nose` | `none`, `small` (legacy), `wide` | the shade is the skin one step darker (exact for the four legacy skins) |
| `extras` | `blush`, `lashes`, `lashes-long` (legacy), `freckles`, `beauty-mark` | `lashes` is one flick on the outer top corner, `lashes-long` adds a second pixel beyond it; freckles are three dots a cheek; the beauty mark is a mole on the right cheek |

Colours: iris and mouth come from the look; brows from `brows.color`; the pale lip of `full` is derived from the mouth colour
(`lipLightShade`, Chiara's exact rose `#d99893` for her `#c06e6c`); freckles are the skin mixed 38 % into a dark brown
(`freckleShade`); teeth and eye whites `#fbfbf6`; lashes and the mole `#2e211c`; blush `#efa393`. The moustache stripe under the
nose is the colour of the worn beard or moustache (a hair-family channel), not the hair.

## 2. The 12 legacy faces and the guest (for the migration tasks)

`paint.test.ts` proves, texel for texel, that these values reproduce the face cell of every legacy glb (`people/<key>.glb`).
The legacy painter drew the straight brows and the moustache stripe in the **hair** colour, so put the legacy hair colour into
`brows.color`. The legacy skin values are `#e8b592` (default), `#dda882`, `#c08a63` and `#d09e73`; each look file names its own.

| person | brows (style, colour) | eyes | mouth (style, colour) | extras | moustache stripe |
|---|---|---|---|---|---|
| lorenzo | straight `#3a2a23` | `#2c201b` | smile `#9a4b3c` | | |
| matteo | straight `#4d3427` | `#3b2a20` | smile `#9a4b3c` | | |
| chiara | thin `#6b4a36` | `#4e6b3a` | full `#c06e6c` | blush, lashes-long | |
| francesco | straight `#2c2326` | `#211a1c` | smile `#8a4a40` | | |
| vladimiro | straight `#7c5638` | `#3a2a20` | smile `#8f4a3a` | | none (`stache=False`) |
| elia | straight `#2c201b` | `#211814` | smile `#9a4b3c` | | |
| marco | straight `#6b4e33` | `#483323` | smile `#8f4a3a` | | |
| andrea | straight `#241a14` | `#5a4630` | smile `#8f4a3a` | | `#241a14` |
| taha | straight `#221c1e` | `#191416` | smile `#6e3a2e` | | `#221c1e` |
| desensi | straight `#4a392c` | `#3b2d23` | smile `#7c4d39` | | `#4a392c` |
| pontarelli | straight `#87847f` | `#3a2c22` | smile `#8a5444` | | `#87847f` |
| saverio | straight `#30231d` | `#241a16` | smile `#7c4d39` | | `#30231d` |
| guest | thick `#22170f` | `#1a1512` | grin `#6e2a22` | nose `small` | |

The guest row was the legacy grey face (no brows, no mouth, no nose) until round 1211b W8 stage 2 (2026-12-11),
which made the guest the default character, a 1994 Berlusconi caricature (`characters/room310/guest.json`).

The stripe is painted from the worn beard's hair-family colour. The legacy stripe was the hair colour. For Taha (beard
`#463427`), De Sensi (beard `#3b2d23`), Pontarelli (beard `#c2c0b9`) and Saverio (beard `#4a392c`) that differs from the hair; the
stripe is two art pixels, so it is far inside the pixel-diff limits, but the migration task should look at it in the face
close-up.

## 3. Heads

`body.head` picks one of three head parts, all with the same ears, neck and face decal and the same 242 triangles; only the
lower corner rounding (`rb`, the legacy `jaw`) differs:

| id | jaw | who |
|---|---|---|
| `standard` | 8 | everyone today except Chiara |
| `soft` | 11.5 | Chiara |
| `square` | 4 | new |

The head box keeps the legacy bevel (vertical edges 9.5 head units, top 8.5, `seg=2`), so every hair, hat and beard shell that
is concentric with the standard head fits the other two (their lower corners differ by up to 1.5 cm at the chin; beards use
their own jaw shell). `tris` of all three are equal, so `baseTris` stays the standard head's.

## 4. Body

`bodyFrame()` equals `person()` (checked against `reference-body.json`, 192 cases, and the 24 legacy glbs). `BODY_PRESETS`
lists eight named bodies for the editor: `average`, `slim`, `broad`, `curvy`, `tall` (bodies of today's people, exact),
`petite`, `athletic`, `compact` (new combinations of the leg and head options). `applyBodyPreset(body, id)` keeps the skin;
`matchBodyPreset(body)` says which preset a body is, or `undefined` for a custom one.

Fit: the assembler scales the reference geometry (`rigPlacements`). That is exact for the head, and for the torso, arms and
legs of average builds; whether it is close enough for Chiara, De Sensi and Taha is what the migration gate measures.
